import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { toastManager } from "@/components/ui/toast";

/**
 * Shared multiplayer plumbing for the card-table games: URL search params,
 * room listing, the room WebSocket with heartbeat + auto reconnect, and the
 * creator/player tokens that let a refresh reclaim the same seat.
 */

export type SetupStep = "name" | "room" | "game";
export type RoomMode = "create" | "join";
export type BotDifficulty = "easy" | "medium" | "hard";

export type RoomSearch = {
  step: SetupStep;
  mode: RoomMode;
  name: string;
  room: string;
  password: string;
  autoJoin: boolean;
};

export type ListedRoom = {
  name: string;
  players: number;
  maxPlayers: number;
  botCount: number;
  botDifficulty: BotDifficulty;
  hasPassword: boolean;
  status: "waiting" | "playing";
  createdAt: number;
  targetScore?: number;
};

/** The part of a room snapshot the connection layer needs to read. */
export type BaseRoomState = {
  roomName: string;
  you: {
    name: string;
    isCreator: boolean;
    creatorToken: string | null;
    playerToken: string;
  } | null;
};

type ServerMessage<TState> =
  | { type: "state"; state: TState }
  | { type: "info"; message: string }
  | { type: "error"; message: string }
  | { type: "pong" };

function readString(value: unknown) {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "";
}

export function parseRoomSearch(search: Record<string, unknown>): RoomSearch {
  const step = readString(search.step);
  const autoJoin = readString(search.autoJoin);
  return {
    step: step === "room" || step === "game" ? step : "name",
    mode: readString(search.mode) === "create" ? "create" : "join",
    name: readString(search.name),
    room: readString(search.room),
    password: readString(search.password),
    autoJoin: autoJoin === "1" || autoJoin.toLowerCase() === "true",
  };
}

const HEARTBEAT_INTERVAL_MS = 15_000;
const RECONNECT_WINDOW_MS = 5 * 60 * 1000;

function getServerHttpOrigin() {
  const configured = import.meta.env.VITE_SERVER_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  if (typeof window === "undefined") {
    return "http://localhost:8787";
  }
  const { protocol, hostname, host } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `${protocol}//${hostname}:8787`;
  }
  return `${protocol}//${host}`;
}

function toWebSocketOrigin(httpOrigin: string) {
  if (httpOrigin.startsWith("https://")) {
    return `wss://${httpOrigin.slice("https://".length)}`;
  }
  if (httpOrigin.startsWith("http://")) {
    return `ws://${httpOrigin.slice("http://".length)}`;
  }
  return httpOrigin;
}

function readJsonRecord(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeJsonRecord(key: string, value: Record<string, string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage failures; reconnect falls back to name matching.
  }
}

function playerTokenKey(room: string, name: string) {
  return `${room.toLowerCase()}::${name.toLowerCase()}`;
}

export type GameRoomConfig = {
  /** Storage/toast namespace, e.g. "euchre". */
  game: string;
  /** Path prefix on the server for this game's rooms, e.g. "" or "/spades". */
  serverPath: string;
  /** Client route, used for invite links. */
  routePath: string;
  /** Human name used in invite text, e.g. "Euchre". */
  label: string;
  search: RoomSearch;
};

export function useGameRoom<TState extends BaseRoomState>({
  game,
  serverPath,
  routePath,
  label,
  search,
}: GameRoomConfig) {
  const creatorStorageKey = `${game}-creator-room-tokens`;
  const playerStorageKey = `${game}-player-tokens`;
  const disconnectToastId = `${game}-disconnected`;

  const wsRef = useRef<WebSocket | null>(null);
  const disconnectToastOpenRef = useRef(false);
  const [rooms, setRooms] = useState<ListedRoom[]>([]);
  const [roomListError, setRoomListError] = useState("");
  const [statusText, setStatusText] = useState(
    `Complete setup to connect to multiplayer ${label}.`
  );
  const [state, setState] = useState<TState | null>(null);
  const [connectVersion, setConnectVersion] = useState(0);
  // Read synchronously so the very first connect already carries the token.
  const [creatorRoomTokens, setCreatorRoomTokens] = useState<
    Record<string, string>
  >(() => readJsonRecord(creatorStorageKey));
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectStartedAtRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);

  const serverHttpOrigin = useMemo(
    () => `${getServerHttpOrigin()}${serverPath}`,
    [serverPath]
  );
  const serverWsOrigin = useMemo(
    () => toWebSocketOrigin(serverHttpOrigin),
    [serverHttpOrigin]
  );

  const refreshRooms = useCallback(async () => {
    try {
      const response = await fetch(`${serverHttpOrigin}/rooms`);
      if (response.ok) {
        const data = (await response.json()) as { rooms: ListedRoom[] };
        setRooms(data.rooms);
        setRoomListError("");
      } else {
        setRoomListError(`Failed to load rooms (${response.status}).`);
      }
    } catch {
      setRoomListError("Unable to load room list.");
    }
  }, [serverHttpOrigin]);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const resetReconnectState = useCallback(() => {
    clearReconnectTimer();
    reconnectStartedAtRef.current = null;
    reconnectAttemptRef.current = 0;
  }, [clearReconnectTimer]);

  const scheduleAutoReconnect = useCallback(() => {
    if (search.step !== "game") {
      return;
    }
    const now = Date.now();
    if (reconnectStartedAtRef.current === null) {
      reconnectStartedAtRef.current = now;
      reconnectAttemptRef.current = 0;
    }
    const elapsed = now - reconnectStartedAtRef.current;
    reconnectAttemptRef.current += 1;
    // Fast first retry (most drops are blips), then exponential backoff capped at 15s.
    const delayMs = Math.min(15_000, 500 * 2 ** (reconnectAttemptRef.current - 1));
    if (elapsed + delayMs > RECONNECT_WINDOW_MS) {
      setStatusText(
        "Disconnected. Auto reconnect stopped after 5 minutes. Press Reconnect."
      );
      clearReconnectTimer();
      return;
    }
    const delaySeconds = Math.max(1, Math.round(delayMs / 1000));
    setStatusText(
      `Disconnected. Reconnecting in ${delaySeconds}s (attempt ${reconnectAttemptRef.current}).`
    );
    clearReconnectTimer();
    reconnectTimerRef.current = window.setTimeout(() => {
      setConnectVersion((value) => value + 1);
    }, delayMs);
  }, [clearReconnectTimer, search.step]);

  const deleteRoom = useCallback(
    async (roomName: string) => {
      const creatorToken = creatorRoomTokens[roomName];
      if (!creatorToken) {
        setRoomListError("Missing creator token for this room.");
        return;
      }
      try {
        const response = await fetch(
          `${serverHttpOrigin}/rooms/${encodeURIComponent(roomName)}?creatorToken=${encodeURIComponent(creatorToken)}`,
          { method: "DELETE" }
        );
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          setRoomListError(
            payload?.error ?? `Failed to delete room (${response.status}).`
          );
          return;
        }
        const next = { ...creatorRoomTokens };
        delete next[roomName];
        setCreatorRoomTokens(next);
        writeJsonRecord(creatorStorageKey, next);
        setRoomListError("");
        refreshRooms();
      } catch {
        setRoomListError("Unable to delete room.");
      }
    },
    [creatorRoomTokens, creatorStorageKey, refreshRooms, serverHttpOrigin]
  );

  const disconnect = useCallback(() => {
    toastManager.close(disconnectToastId);
    clearReconnectTimer();
    const ws = wsRef.current;
    if (ws) {
      wsRef.current = null;
      ws.close(1000, "Client disconnected");
    }
  }, [clearReconnectTimer, disconnectToastId]);

  const manualReconnect = useCallback(() => {
    resetReconnectState();
    setStatusText("Reconnecting...");
    setConnectVersion((value) => value + 1);
  }, [resetReconnectState]);

  const showDisconnectToast = useCallback(() => {
    // base-ui stacks a new toast on every add(), even with the same id.
    if (disconnectToastOpenRef.current) return;
    disconnectToastOpenRef.current = true;
    toastManager.add({
      id: disconnectToastId,
      onRemove: () => {
        disconnectToastOpenRef.current = false;
      },
      type: "warning",
      title: "Disconnected from room",
      description: "Reconnect now or wait for auto reconnect.",
      timeout: 0,
      actionProps: {
        children: "Reconnect",
        onClick: () => manualReconnect(),
      },
    });
  }, [disconnectToastId, manualReconnect]);

  useEffect(() => {
    refreshRooms();
    const interval = window.setInterval(() => {
      refreshRooms();
    }, 4000);
    return () => window.clearInterval(interval);
  }, [refreshRooms]);

  const trimmedName = search.name.trim();
  const trimmedRoom = search.room.trim();
  const trimmedPassword = search.password.trim();
  const creatorTokenForCurrentRoom = creatorRoomTokens[trimmedRoom] ?? "";
  // Read at connect time only: learning the token mid-session must not tear down the socket.
  const creatorTokenRef = useRef({ room: trimmedRoom, token: creatorTokenForCurrentRoom });
  if (creatorTokenRef.current.room !== trimmedRoom || creatorTokenForCurrentRoom) {
    creatorTokenRef.current = { room: trimmedRoom, token: creatorTokenForCurrentRoom };
  }

  const createRoomNameTaken = useMemo(() => {
    if (search.mode !== "create" || trimmedRoom === "") {
      return false;
    }
    return rooms.some(
      (room) => room.name.toLowerCase() === trimmedRoom.toLowerCase()
    );
  }, [rooms, search.mode, trimmedRoom]);

  const shareRoomLink = useCallback(async () => {
    if (typeof window === "undefined" || trimmedRoom === "") {
      return;
    }
    const shareUrl = new URL(`${window.location.origin}${routePath}`);
    shareUrl.searchParams.set("step", "name");
    shareUrl.searchParams.set("mode", "join");
    shareUrl.searchParams.set("room", trimmedRoom);
    shareUrl.searchParams.set("autoJoin", "1");
    if (trimmedPassword !== "") {
      shareUrl.searchParams.set("password", trimmedPassword);
    }
    const urlString = shareUrl.toString();
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${label} Room Invite`,
          text: `Join my ${label} room: ${trimmedRoom}`,
          url: urlString,
        });
      } else {
        await navigator.clipboard.writeText(urlString);
      }
      setStatusText("Share link ready.");
    } catch {
      setStatusText("Unable to share room link.");
    }
  }, [label, routePath, trimmedPassword, trimmedRoom]);

  useEffect(() => {
    if (search.step !== "game") {
      disconnect();
      resetReconnectState();
      setState(null);
      return;
    }
    if (trimmedName === "" || trimmedRoom === "") {
      setStatusText("Name and room are required before entering game.");
      return;
    }

    disconnect();
    setState(null);

    const params = new URLSearchParams({ room: trimmedRoom, name: trimmedName });
    if (trimmedPassword !== "") {
      params.set("password", trimmedPassword);
    }
    // Mint the creator token up front so a retried create (dropped first
    // socket, StrictMode remount) proves ownership instead of getting a 409.
    if (!creatorTokenRef.current.token && search.mode === "create") {
      creatorTokenRef.current.token = crypto.randomUUID();
    }
    if (creatorTokenRef.current.token) {
      params.set("creatorToken", creatorTokenRef.current.token);
    }
    const storedPlayerToken =
      readJsonRecord(playerStorageKey)[playerTokenKey(trimmedRoom, trimmedName)];
    if (storedPlayerToken) {
      params.set("playerToken", storedPlayerToken);
    }
    if (search.mode === "create") {
      params.set("create", "1");
    }

    const ws = new WebSocket(`${serverWsOrigin}/websocket?${params.toString()}`);
    wsRef.current = ws;
    let heartbeat: number | null = null;
    const stopHeartbeat = () => {
      if (heartbeat !== null) {
        window.clearInterval(heartbeat);
        heartbeat = null;
      }
    };

    ws.addEventListener("open", () => {
      // Raw "ping" is answered by the server runtime without waking the room.
      heartbeat = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send("ping");
        }
      }, HEARTBEAT_INTERVAL_MS);
      if (wsRef.current !== ws) {
        return;
      }
      toastManager.close(disconnectToastId);
      resetReconnectState();
      setStatusText("Connected to room.");
      refreshRooms();
    });

    ws.addEventListener("close", () => {
      stopHeartbeat();
      if (wsRef.current !== ws) {
        return;
      }
      wsRef.current = null;
      showDisconnectToast();
      scheduleAutoReconnect();
      refreshRooms();
    });

    ws.addEventListener("error", () => {
      if (wsRef.current === ws) {
        setStatusText("Connection error.");
      }
    });

    ws.addEventListener("message", (event) => {
      if (wsRef.current !== ws || event.data === "pong") {
        return;
      }
      let payload: ServerMessage<TState>;
      try {
        payload = JSON.parse(event.data as string) as ServerMessage<TState>;
      } catch {
        setStatusText("Received an unexpected server message.");
        return;
      }
      if (payload.type === "info" || payload.type === "error") {
        setStatusText(payload.message);
        return;
      }
      if (payload.type !== "state") {
        return;
      }
      const next = payload.state;
      setState(next);
      if (next.you?.playerToken) {
        const tokens = readJsonRecord(playerStorageKey);
        const key = playerTokenKey(next.roomName, next.you.name);
        if (tokens[key] !== next.you.playerToken) {
          tokens[key] = next.you.playerToken;
          writeJsonRecord(playerStorageKey, tokens);
        }
      }
      const creatorToken = next.you?.isCreator ? next.you.creatorToken : null;
      if (creatorToken && next.roomName) {
        setCreatorRoomTokens((previous) => {
          if (previous[next.roomName] === creatorToken) {
            return previous;
          }
          const updated = { ...previous, [next.roomName]: creatorToken };
          writeJsonRecord(creatorStorageKey, updated);
          return updated;
        });
      }
    });

    return () => {
      stopHeartbeat();
      ws.close(1000, "Leaving game screen");
    };
  }, [
    connectVersion,
    creatorStorageKey,
    disconnect,
    disconnectToastId,
    playerStorageKey,
    refreshRooms,
    resetReconnectState,
    scheduleAutoReconnect,
    search.mode,
    search.step,
    serverWsOrigin,
    showDisconnectToast,
    trimmedName,
    trimmedPassword,
    trimmedRoom,
  ]);

  useEffect(
    () => () => {
      disconnect();
      resetReconnectState();
    },
    [disconnect, resetReconnectState]
  );

  const send = useCallback((message: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setStatusText("Not connected.");
      return;
    }
    ws.send(JSON.stringify({ type: "action", ...message }));
  }, []);

  return {
    state,
    rooms,
    roomListError,
    statusText,
    creatorRoomTokens,
    createRoomNameTaken,
    refreshRooms,
    deleteRoom,
    manualReconnect,
    shareRoomLink,
    send,
  };
}

export type GameRoom = ReturnType<typeof useGameRoom>;
