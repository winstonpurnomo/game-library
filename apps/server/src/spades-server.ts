// oxlint-disable require-await
// oxlint-disable class-methods-use-this
import { DurableObject } from "cloudflare:workers";
import {
  type Bid,
  type BotDifficulty,
  type Seat,
  type SpadesGame,
  type SpadesRules,
  DEFAULT_RULES,
  SEATS,
  canBidBlindNil,
  chooseBid,
  choosePlay,
  createGame,
  legalPlays,
  placeBid,
  playCard,
  revealCards,
  startNextHand,
} from "@game/spades-core";

type SpadesPlayer = {
  id: string;
  name: string;
  seatIndex: Seat;
  connected: boolean;
  disconnectedAt: number | null;
  /** Private reconnect secret, only ever sent to the player who owns the seat. */
  token: string;
  isBot: boolean;
};

type SpadesRoom = {
  name: string;
  password: string | null;
  creatorToken: string;
  creatorPlayerId: string | null;
  createdAt: number;
  updatedAt: number;
  status: "waiting" | "playing";
  botDifficulty: BotDifficulty;
  rules: SpadesRules;
  players: SpadesPlayer[];
  game: SpadesGame | null;
  /** When the last trick closed; bots wait for the client's sweep animation. */
  lastTrickAt: number | null;
  handEndedAt: number | null;
  /** When the server should next act on its own (bot move, idle-player auto-play, next hand). */
  autoActionAt: number | null;
};

type SessionAttachment = {
  sessionId: string;
  roomName: string;
  playerId: string;
  connectedAt: number;
};

type ClientMessage =
  | { type: "ping" }
  | { type: "action"; action: "bid"; tricks: number; blind?: boolean }
  | { type: "action"; action: "reveal-cards" }
  | { type: "action"; action: "play-card"; cardId: string }
  | { type: "action"; action: "start-next-hand" | "restart-match" | "add-bot" | "remove-bot" | "start-room" }
  | { type: "action"; action: "set-seat"; targetPlayerId: string; seatIndex: number }
  | { type: "action"; action: "set-bot-difficulty"; botDifficulty: BotDifficulty }
  | { type: "action"; action: "set-rules"; rules: Partial<SpadesRules> };

const STORAGE_KEY = "spades-rooms";
const ROOM_SIZE = 4;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const HEARTBEAT_STALE_MS = 45 * 1000;
const HEARTBEAT_SWEEP_MS = 20 * 1000;
const DISCONNECT_GRACE_MS = 30 * 1000;
/** Matches the client's trick-sweep animation so bots don't lead over it. */
const TRICK_PAUSE_MS = 2300;
/** How long the hand summary stays up before the next deal if nobody clicks. */
const HAND_SUMMARY_MS = 15 * 1000;
const BOT_THINK_MS: Record<BotDifficulty, number> = { easy: 1100, medium: 900, hard: 800 };
const TARGET_SCORES = [200, 300, 500];
const BOT_NAMES = ["Atlas", "Rook", "Vega", "Nova", "Kite", "Echo", "Orion", "Mira"];

class ActionError extends Error {}

function jsonResponse(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
}

function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

const sanitizeRoomName = (value: string | null) => (value ?? "").trim().slice(0, 40);
const sanitizePlayerName = (value: string | null) => (value ?? "").trim().slice(0, 24);

function parseDifficulty(value: unknown): BotDifficulty | null {
  return value === "easy" || value === "medium" || value === "hard" ? value : null;
}

function parseSeat(value: unknown): Seat | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < ROOM_SIZE
    ? (value as Seat)
    : null;
}

/** Validates the untrusted message shape before any game code sees it. */
function parseMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message.type === "ping") return { type: "ping" };
  if (message.type !== "action" || typeof message.action !== "string") return null;

  switch (message.action) {
    case "bid":
      return typeof message.tricks === "number"
        ? { type: "action", action: "bid", tricks: message.tricks, blind: message.blind === true }
        : null;
    case "reveal-cards":
      return { type: "action", action: "reveal-cards" };
    case "play-card":
      return typeof message.cardId === "string" ? { type: "action", action: "play-card", cardId: message.cardId } : null;
    case "start-next-hand":
    case "restart-match":
    case "add-bot":
    case "remove-bot":
    case "start-room":
      return { type: "action", action: message.action };
    case "set-seat": {
      const seatIndex = parseSeat(message.seatIndex);
      return typeof message.targetPlayerId === "string" && seatIndex !== null
        ? { type: "action", action: "set-seat", targetPlayerId: message.targetPlayerId, seatIndex }
        : null;
    }
    case "set-bot-difficulty": {
      const botDifficulty = parseDifficulty(message.botDifficulty);
      return botDifficulty ? { type: "action", action: "set-bot-difficulty", botDifficulty } : null;
    }
    case "set-rules":
      return typeof message.rules === "object" && message.rules !== null
        ? { type: "action", action: "set-rules", rules: message.rules as Partial<SpadesRules> }
        : null;
    default:
      return null;
  }
}

export class SpadesServer extends DurableObject {
  sessions = new Map<WebSocket, SessionAttachment>();
  rooms = new Map<string, SpadesRoom>();
  ready: Promise<void>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as SessionAttachment | null;
      if (attachment) this.sessions.set(ws, attachment);
    }
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.ready = this.restoreState();
  }

  async restoreState() {
    const stored = await this.ctx.storage.get<Record<string, SpadesRoom>>(STORAGE_KEY);
    this.rooms = new Map(Object.entries(stored ?? {}));
    const live = new Set([...this.sessions.values()].map((session) => `${session.roomName}:${session.playerId}`));
    for (const room of this.rooms.values()) {
      for (const player of room.players) {
        const connected = player.isBot || live.has(`${room.name}:${player.id}`);
        if (!connected && player.connected) player.disconnectedAt = Date.now();
        player.connected = connected;
      }
      this.scheduleAutoAction(room);
    }
    await this.syncAlarm();
  }

  async persist() {
    await this.ctx.storage.put(STORAGE_KEY, Object.fromEntries(this.rooms));
  }

  // ---------------------------------------------------------------- state out

  buildClientState(room: SpadesRoom, viewerId: string) {
    const me = room.players.find((player) => player.id === viewerId) ?? null;
    const game = room.game;
    const isCreator = room.creatorPlayerId === viewerId;
    const seeCards = me && game ? game.cardsSeen[me.seatIndex] : false;

    return {
      roomName: room.name,
      status: room.status,
      botDifficulty: room.botDifficulty,
      rules: room.rules,
      players: [...room.players]
        .sort((a, b) => a.seatIndex - b.seatIndex)
        .map((player) => ({
          id: player.id,
          name: player.name,
          seatIndex: player.seatIndex,
          connected: player.connected,
          isBot: player.isBot,
          handCount: game ? game.hands[player.seatIndex].length : 0,
        })),
      you: me
        ? {
            id: me.id,
            name: me.name,
            seatIndex: me.seatIndex,
            isCreator,
            creatorToken: isCreator ? room.creatorToken : null,
            playerToken: me.token,
            hand: game && seeCards ? game.hands[me.seatIndex] : [],
            cardsSeen: Boolean(seeCards),
            canBlindNil: Boolean(game && game.phase === "bidding" && !seeCards && canBidBlindNil(game, me.seatIndex)),
          }
        : null,
      game: game
        ? {
            phase: game.phase,
            handNumber: game.handNumber,
            dealer: game.dealer,
            turn: game.turn,
            bids: game.bids,
            currentTrick: game.currentTrick,
            tricks: game.tricks,
            lastTrick: game.tricks.at(-1) ?? null,
            tricksPlayed: game.tricks.length,
            tricksBySeat: game.tricksBySeat,
            spadesBroken: game.spadesBroken,
            score: game.score,
            bags: game.bags,
            winner: game.winner,
            // Completed hands are fully public: every dealt card has been played.
            history: game.history,
          }
        : null,
      legalPlays: me && game && seeCards ? legalPlays(game, me.seatIndex).map((card) => card.id) : [],
    };
  }

  send(ws: WebSocket, payload: unknown) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Closing socket; its close handler cleans up.
    }
  }

  broadcast(roomName: string) {
    const room = this.rooms.get(roomName);
    if (!room) return;
    for (const [ws, session] of this.sessions) {
      if (session.roomName === roomName) {
        this.send(ws, { type: "state", state: this.buildClientState(room, session.playerId) });
      }
    }
  }

  info(roomName: string, message: string) {
    for (const [ws, session] of this.sessions) {
      if (session.roomName === roomName) this.send(ws, { type: "info", message });
    }
  }

  // ---------------------------------------------------------------- actions

  seatOf(room: SpadesRoom, playerId: string) {
    const player = room.players.find((item) => item.id === playerId);
    if (!player) throw new ActionError("You're not seated at this table.");
    return player.seatIndex;
  }

  assertHost(room: SpadesRoom, playerId: string) {
    if (room.creatorPlayerId !== playerId) throw new ActionError("Only the host can do that.");
  }

  assertLobby(room: SpadesRoom) {
    if (room.status !== "waiting" || room.game) throw new ActionError("That can only be changed in the lobby.");
  }

  noteTrickBoundary(room: SpadesRoom, tricksBefore: number) {
    const game = room.game;
    if (!game) return;
    if (game.tricks.length !== tricksBefore || game.phase === "hand-over" || game.phase === "game-over") {
      room.lastTrickAt = Date.now();
    }
    if (game.phase === "hand-over" || game.phase === "game-over") {
      room.handEndedAt = Date.now();
    }
  }

  applyAction(room: SpadesRoom, playerId: string, message: Extract<ClientMessage, { type: "action" }>) {
    switch (message.action) {
      case "bid": {
        if (!room.game) throw new ActionError("The game hasn't started.");
        placeBid(room.game, this.seatOf(room, playerId), { tricks: message.tricks, blind: Boolean(message.blind) });
        return;
      }
      case "reveal-cards": {
        if (!room.game) throw new ActionError("The game hasn't started.");
        revealCards(room.game, this.seatOf(room, playerId));
        return;
      }
      case "play-card": {
        if (!room.game) throw new ActionError("The game hasn't started.");
        const before = room.game.tricks.length;
        playCard(room.game, this.seatOf(room, playerId), message.cardId);
        this.noteTrickBoundary(room, before);
        return;
      }
      case "start-next-hand": {
        if (!room.game || room.game.phase !== "hand-over") throw new ActionError("The hand isn't over.");
        this.seatOf(room, playerId);
        startNextHand(room.game, Math.random);
        room.handEndedAt = null;
        return;
      }
      case "restart-match": {
        this.assertHost(room, playerId);
        if (!room.game || room.game.phase !== "game-over") throw new ActionError("The match isn't over.");
        room.game = createGame(room.rules, room.game.dealer, Math.random);
        room.handEndedAt = null;
        room.lastTrickAt = null;
        this.info(room.name, "New match. Shuffle up!");
        return;
      }
      case "add-bot": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        const taken = new Set(room.players.map((player) => player.seatIndex));
        const seat = SEATS.find((item) => !taken.has(item));
        if (seat === undefined) throw new ActionError("The table is full.");
        const names = new Set(room.players.map((player) => player.name));
        const name = BOT_NAMES.map((base) => `${base} Bot`).find((item) => !names.has(item)) ?? `Bot ${seat + 1}`;
        room.players.push({
          id: crypto.randomUUID(),
          name,
          seatIndex: seat,
          connected: true,
          disconnectedAt: null,
          token: crypto.randomUUID(),
          isBot: true,
        });
        return;
      }
      case "remove-bot": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        const bot = [...room.players].filter((player) => player.isBot).sort((a, b) => b.seatIndex - a.seatIndex)[0];
        if (!bot) throw new ActionError("There are no bots to remove.");
        room.players = room.players.filter((player) => player.id !== bot.id);
        return;
      }
      case "set-seat": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        const target = room.players.find((player) => player.id === message.targetPlayerId);
        if (!target) throw new ActionError("That player isn't here.");
        const occupant = room.players.find((player) => player.seatIndex === message.seatIndex);
        if (occupant && occupant.id !== target.id) occupant.seatIndex = target.seatIndex;
        target.seatIndex = message.seatIndex as Seat;
        return;
      }
      case "set-bot-difficulty": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        room.botDifficulty = message.botDifficulty;
        return;
      }
      case "set-rules": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        const next = { ...room.rules };
        if (typeof message.rules.targetScore === "number" && TARGET_SCORES.includes(message.rules.targetScore)) {
          next.targetScore = message.rules.targetScore;
        }
        if (typeof message.rules.nilEnabled === "boolean") next.nilEnabled = message.rules.nilEnabled;
        if (typeof message.rules.blindNilEnabled === "boolean") next.blindNilEnabled = message.rules.blindNilEnabled;
        if (!next.nilEnabled) next.blindNilEnabled = false;
        room.rules = next;
        return;
      }
      case "start-room": {
        this.assertHost(room, playerId);
        this.assertLobby(room);
        if (room.players.length !== ROOM_SIZE) throw new ActionError("Fill all four chairs first.");
        room.status = "playing";
        room.game = createGame(room.rules, Math.floor(Math.random() * 4) as Seat, Math.random);
        this.info(room.name, "Cards are out. Hand 1.");
        return;
      }
    }
  }

  // ---------------------------------------------------------------- automation

  computeAutoActionAt(room: SpadesRoom): number | null {
    const game = room.game;
    if (!game || game.phase === "game-over") return null;
    const now = Date.now();

    if (game.phase === "hand-over") {
      return (room.handEndedAt ?? now) + HAND_SUMMARY_MS;
    }

    const player = room.players.find((item) => item.seatIndex === game.turn);
    if (!player) return null;
    if (!player.isBot && player.connected) return null;

    let earliest = now + (player.isBot ? BOT_THINK_MS[room.botDifficulty] : 600);
    if (game.currentTrick.length === 0 && room.lastTrickAt) {
      earliest = Math.max(earliest, room.lastTrickAt + TRICK_PAUSE_MS);
    }
    if (player.isBot) return earliest;
    return Math.max(earliest, (player.disconnectedAt ?? now) + DISCONNECT_GRACE_MS);
  }

  scheduleAutoAction(room: SpadesRoom) {
    room.autoActionAt = this.computeAutoActionAt(room);
  }

  /** Takes exactly one step on behalf of a bot or an absent player. */
  autoAdvance(room: SpadesRoom) {
    const game = room.game;
    if (!game) return false;
    if (game.phase === "hand-over") {
      startNextHand(game, Math.random);
      room.handEndedAt = null;
      return true;
    }
    if (game.phase !== "bidding" && game.phase !== "playing") return false;
    const player = room.players.find((item) => item.seatIndex === game.turn);
    if (!player || (!player.isBot && player.connected)) return false;

    // Absent humans are played as medium bots so their partner isn't punished too hard.
    const level = player.isBot ? room.botDifficulty : "medium";
    if (game.phase === "bidding") {
      placeBid(game, game.turn, chooseBid(game, game.turn, level, Math.random));
      return true;
    }
    const before = game.tricks.length;
    playCard(game, game.turn, choosePlay(game, game.turn, level, Math.random).id);
    this.noteTrickBoundary(room, before);
    return true;
  }

  async syncAlarm() {
    const now = Date.now();
    const deadlines: number[] = [];
    for (const room of this.rooms.values()) {
      if (room.autoActionAt !== null) deadlines.push(room.autoActionAt);
      deadlines.push(room.updatedAt + ROOM_IDLE_TTL_MS);
    }
    if (this.sessions.size > 0) deadlines.push(now + HEARTBEAT_SWEEP_MS);
    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.max(Math.min(...deadlines), now + 50));
  }

  markDisconnectedIfOrphaned(roomName: string, playerId: string) {
    const room = this.rooms.get(roomName);
    const player = room?.players.find((item) => item.id === playerId);
    if (!room || !player || player.isBot || !player.connected) return false;
    const stillHere = [...this.sessions.values()].some(
      (session) => session.roomName === roomName && session.playerId === playerId
    );
    if (stillHere) return false;
    player.connected = false;
    player.disconnectedAt = Date.now();
    this.scheduleAutoAction(room);
    return true;
  }

  async alarm() {
    await this.ready;
    const now = Date.now();
    const changed = new Set<string>();

    for (const [ws, session] of [...this.sessions]) {
      const lastPing = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(lastPing, session.connectedAt) < HEARTBEAT_STALE_MS) continue;
      this.sessions.delete(ws);
      try {
        ws.close(4001, "Heartbeat timeout");
      } catch {
        // Already closed.
      }
      if (this.markDisconnectedIfOrphaned(session.roomName, session.playerId)) changed.add(session.roomName);
    }

    for (const [name, room] of this.rooms) {
      if (now - room.updatedAt >= ROOM_IDLE_TTL_MS) {
        this.rooms.delete(name);
        this.closeRoom(name, "Room expired");
        changed.add(name);
        continue;
      }
      if (room.autoActionAt === null || room.autoActionAt > now) continue;
      try {
        if (this.autoAdvance(room)) {
          room.updatedAt = now;
          changed.add(name);
        }
      } catch (error) {
        console.error(`Spades auto action failed in ${name}`, error);
      }
      this.scheduleAutoAction(room);
    }

    if (changed.size > 0) {
      await this.persist();
      changed.forEach((name) => this.broadcast(name));
    }
    await this.syncAlarm();
  }

  closeRoom(roomName: string, reason: string) {
    for (const [ws, session] of [...this.sessions]) {
      if (session.roomName !== roomName) continue;
      this.sessions.delete(ws);
      try {
        ws.close(1001, reason);
      } catch {
        // Already closed.
      }
    }
  }

  // ---------------------------------------------------------------- transport

  listRooms() {
    return [...this.rooms.values()]
      .map((room) => ({
        name: room.name,
        players: room.players.length,
        maxPlayers: ROOM_SIZE,
        botCount: room.players.filter((player) => player.isBot).length,
        botDifficulty: room.botDifficulty,
        hasPassword: Boolean(room.password),
        status: room.status,
        targetScore: room.rules.targetScore,
        createdAt: room.createdAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async connect(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomName = sanitizeRoomName(url.searchParams.get("room"));
    const playerName = sanitizePlayerName(url.searchParams.get("name"));
    const password = (url.searchParams.get("password") ?? "").trim();
    const create = url.searchParams.get("create") === "1";
    const creatorToken = (url.searchParams.get("creatorToken") ?? "").trim();
    const playerToken = (url.searchParams.get("playerToken") ?? "").trim();

    if (!roomName) return jsonResponse({ error: "Table name is required." }, { status: 400 });
    if (!playerName) return jsonResponse({ error: "Player name is required." }, { status: 400 });

    const existing = this.rooms.get(roomName);
    const holdsSeat = Boolean(existing && playerToken && existing.players.some((player) => player.token === playerToken));
    if (create && existing && !holdsSeat && (!creatorToken || creatorToken !== existing.creatorToken)) {
      return jsonResponse({ error: "That table already exists. Join it instead." }, { status: 409 });
    }
    if (!existing && !create) return jsonResponse({ error: "Table not found." }, { status: 404 });

    const room: SpadesRoom = existing ?? {
      name: roomName,
      password: password || null,
      creatorToken: creatorToken || crypto.randomUUID(),
      creatorPlayerId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: "waiting",
      botDifficulty: parseDifficulty(url.searchParams.get("botDifficulty")) ?? "medium",
      rules: { ...DEFAULT_RULES },
      players: [],
      game: null,
      lastTrickAt: null,
      handEndedAt: null,
      autoActionAt: null,
    };

    if (room.password && room.password !== password && !holdsSeat) {
      return jsonResponse({ error: "Wrong table password." }, { status: 403 });
    }

    // Prefer the seat token; fall back to name for players without one.
    let player =
      (playerToken ? room.players.find((item) => item.token === playerToken) : undefined) ??
      room.players.find((item) => item.name.toLowerCase() === playerName.toLowerCase());

    if (player) {
      if (player.isBot) return jsonResponse({ error: "That name belongs to a bot." }, { status: 409 });
      const ownsSeat = playerToken !== "" && playerToken === player.token;
      if (player.connected && !ownsSeat) {
        return jsonResponse({ error: "Someone with that name is already at the table." }, { status: 409 });
      }
      if (ownsSeat) {
        for (const [ws, session] of [...this.sessions]) {
          if (session.roomName === roomName && session.playerId === player.id) {
            this.sessions.delete(ws);
            try {
              ws.close(4000, "Replaced by a newer connection");
            } catch {
              // Already closed.
            }
          }
        }
      } else {
        player.token = crypto.randomUUID();
      }
      player.connected = true;
      player.disconnectedAt = null;
    } else {
      const taken = new Set(room.players.map((item) => item.seatIndex));
      const seat = SEATS.find((item) => !taken.has(item));
      if (seat === undefined) return jsonResponse({ error: "The table is full." }, { status: 409 });
      player = {
        id: crypto.randomUUID(),
        name: playerName,
        seatIndex: seat,
        connected: true,
        disconnectedAt: null,
        token: crypto.randomUUID(),
        isBot: false,
      };
      room.players.push(player);
    }

    if (!existing || (creatorToken && creatorToken === room.creatorToken)) {
      room.creatorPlayerId = player.id;
    }
    room.updatedAt = Date.now();
    this.rooms.set(roomName, room);

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const attachment: SessionAttachment = {
      sessionId: crypto.randomUUID(),
      roomName,
      playerId: player.id,
      connectedAt: Date.now(),
    };
    server.serializeAttachment(attachment);
    this.sessions.set(server, attachment);

    this.scheduleAutoAction(room);
    await this.persist();
    this.broadcast(roomName);
    await this.syncAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    const url = new URL(request.url);
    const cors = corsHeaders(request.headers.get("Origin"));
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/rooms" && request.method === "GET") {
      return jsonResponse({ rooms: this.listRooms() }, { headers: cors });
    }

    if (url.pathname.startsWith("/rooms/") && request.method === "DELETE") {
      const name = sanitizeRoomName(decodeURIComponent(url.pathname.slice("/rooms/".length)));
      const room = this.rooms.get(name);
      if (!room) return jsonResponse({ error: "Table not found." }, { status: 404, headers: cors });
      if (url.searchParams.get("creatorToken") !== room.creatorToken) {
        return jsonResponse({ error: "Only the host can close this table." }, { status: 403, headers: cors });
      }
      this.rooms.delete(name);
      this.closeRoom(name, "Table closed by host");
      await this.persist();
      await this.syncAlarm();
      return jsonResponse({ ok: true }, { headers: cors });
    }

    if (url.pathname === "/websocket") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected a websocket upgrade", { status: 426, headers: cors });
      }
      return this.connect(request);
    }

    return new Response("Not found", { status: 404, headers: cors });
  }

  async webSocketMessage(ws: WebSocket, raw: ArrayBuffer | string) {
    await this.ready;
    const session = this.sessions.get(ws);
    const room = session ? this.rooms.get(session.roomName) : undefined;
    if (!session || !room) {
      ws.close(1008, "Unknown session");
      return;
    }
    const message = parseMessage(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    if (!message) {
      this.send(ws, { type: "error", message: "Unrecognized message." });
      return;
    }
    if (message.type === "ping") {
      this.send(ws, { type: "pong" });
      return;
    }

    const snapshot = structuredClone(room);
    try {
      this.applyAction(room, session.playerId, message);
      room.updatedAt = Date.now();
      this.scheduleAutoAction(room);
      await this.persist();
      this.broadcast(room.name);
      await this.syncAlarm();
    } catch (error) {
      this.rooms.set(room.name, snapshot);
      this.send(ws, { type: "error", message: error instanceof Error ? error.message : "That didn't work." });
    }
  }

  async webSocketClose(ws: WebSocket) {
    await this.socketGone(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.socketGone(ws);
  }

  async socketGone(ws: WebSocket) {
    await this.ready;
    const session = this.sessions.get(ws);
    this.sessions.delete(ws);
    if (!session || !this.markDisconnectedIfOrphaned(session.roomName, session.playerId)) return;
    await this.persist();
    this.broadcast(session.roomName);
    await this.syncAlarm();
  }
}
