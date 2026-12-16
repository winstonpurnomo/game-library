import {
  BAG_LIMIT,
  buildMatchReport,
  sortHand,
  type Bid,
  type Card,
  type HandRecord,
  type Phase,
  type Play,
  type SpadesRules,
  type TeamHandResult,
  type TeamId,
  type TrickRecord,
} from "@game/spades-core";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BarChart3Icon, HistoryIcon, MenuIcon, RefreshCwIcon, Share2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  CasinoChip,
  ChipTray,
  DealerChip,
  FeltPrint,
  SuitMark,
  TRICK_SWEEP_TOTAL_MS,
  TableCard,
  TrickSlotCard,
  TrickSweep,
  TurnPill,
  getAbsoluteSeat,
  seatPositionClass,
  useTapToPlay,
  type SweptTrick,
} from "@/components/card-table";
import {
  BotControls,
  ConnectingScreen,
  LobbySeats,
  NameStep,
  RoomStep,
  teamLetter,
} from "@/components/room-setup";
import { InfoTip } from "@/components/info-tip";
import { SpadesReport } from "@/components/spades-report";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CardBack, SUIT_GLYPH, isRedSuit } from "@/components/ui/playing-card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  parseRoomSearch,
  useGameRoom,
  type BotDifficulty,
  type RoomSearch,
  type SetupStep,
} from "@/lib/game-room";
import { useTableAttention } from "@/lib/table-attention";

type PlayerSnapshot = {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isBot: boolean;
  handCount: number;
};

type GameSnapshot = {
  phase: Phase;
  handNumber: number;
  dealer: number;
  turn: number;
  bids: (Bid | null)[];
  currentTrick: Play[];
  tricks?: TrickRecord[];
  lastTrick: TrickRecord | null;
  tricksPlayed: number;
  tricksBySeat: number[];
  spadesBroken: boolean;
  score: [number, number];
  bags: [number, number];
  winner: TeamId | null;
  history: HandRecord[];
};

type RoomState = {
  roomName: string;
  status: "waiting" | "playing";
  botDifficulty: BotDifficulty;
  rules: SpadesRules;
  players: PlayerSnapshot[];
  you: {
    id: string;
    name: string;
    seatIndex: number;
    isCreator: boolean;
    creatorToken: string | null;
    playerToken: string;
    hand: Card[];
    cardsSeen: boolean;
    canBlindNil: boolean;
  } | null;
  game: GameSnapshot | null;
  legalPlays: string[];
};

type SpadesAction =
  | { action: "bid"; tricks: number; blind?: boolean }
  | { action: "reveal-cards" }
  | { action: "play-card"; cardId: string }
  | { action: "start-next-hand" | "restart-match" | "add-bot" | "remove-bot" | "start-room" }
  | { action: "set-seat"; targetPlayerId: string; seatIndex: number }
  | { action: "set-bot-difficulty"; botDifficulty: BotDifficulty }
  | { action: "set-rules"; rules: Partial<SpadesRules> };

const TARGET_SCORES = [200, 300, 500] as const;
const TEAM_COLOR = ["#d9483b", "#3f7fd0"] as const;

function bidLabel(bid: Bid | null | undefined) {
  if (!bid) return null;
  if (bid.tricks === 0) return bid.blind ? "Blind nil" : "Nil";
  return String(bid.tricks);
}

function SeatPlate({
  player,
  relativeSeat,
  isTurn,
  isDealer,
  bid,
  tricks,
  showTricks,
}: {
  player: PlayerSnapshot | undefined;
  relativeSeat: number;
  isTurn: boolean;
  isDealer: boolean;
  bid: Bid | null;
  tricks: number;
  showTricks: boolean;
}) {
  const backs = relativeSeat !== 0 && player ? Math.min(player.handCount, 7) : 0;
  const nil = bid?.tricks === 0;
  const nilBroken = nil && tricks > 0;
  // Side seats shrink to slim tiles on phones so the trick fits between them.
  const side = relativeSeat === 1 || relativeSeat === 3;

  return (
    <div
      className={[
        "z-10 flex items-center gap-2 max-sm:gap-1",
        relativeSeat === 0
          ? "relative shrink-0 flex-col-reverse"
          : `absolute max-w-[42%] flex-col ${seatPositionClass(relativeSeat)} ${relativeSeat === 2 ? "" : "side-seat"}`,
      ].join(" ")}
    >
      {backs > 0 ? (
        <div
          className={`relative flex justify-center text-[5px] sm:text-[9px] ${relativeSeat === 2 ? "" : "max-sm:hidden"}`}
          style={{ width: `${5 + (backs - 1) * 1.1}em`, height: "7em" }}
        >
          {Array.from({ length: backs }, (_, index) => {
            const offset = index - (backs - 1) / 2;
            return (
              <CardBack
                key={index}
                size="fluid"
                className="absolute top-0 origin-bottom"
                style={{
                  left: `${index * 1.1}em`,
                  transform: `rotate(${offset * 6}deg) translateY(${Math.abs(offset) * 0.2}em)`,
                }}
              />
            );
          })}
        </div>
      ) : null}

      <div
        data-seat-plate={relativeSeat}
        className={[
          "relative flex max-w-full items-center gap-1 rounded-md px-1.5 py-1 sm:min-w-36 sm:gap-2 sm:px-2.5 sm:py-1.5",
          side ? "max-sm:w-[5.75rem] max-sm:flex-col max-sm:items-stretch max-sm:gap-0.5" : relativeSeat === 0 ? "min-w-[8.75rem] shrink-0" : "min-w-28",
          isTurn
            ? "brass turn-glow"
            : "bg-[#2b1a0e]/85 text-[#f4dcae] shadow-[inset_0_1px_0_rgb(255_220_170/0.2),0_4px_10px_rgb(0_0_0/0.5)] ring-1 ring-black/40",
          player && !player.connected && !player.isBot ? "opacity-60 grayscale" : "",
        ].join(" ")}
      >
        {isDealer ? (
          <span
            className={
              side
                ? `max-sm:absolute max-sm:-top-3 max-sm:z-10 max-sm:scale-75 ${relativeSeat === 3 ? "max-sm:-left-3" : "max-sm:-right-3"}`
                : ""
            }
          >
            <DealerChip />
          </span>
        ) : null}
        <div className="min-w-0 flex-1 leading-tight">
          {player ? (
            <>
              <p className="flex items-center gap-1.5 truncate text-sm font-extrabold max-sm:text-[13px]">
                <span
                  aria-hidden
                  className="inline-block size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: TEAM_COLOR[player.seatIndex % 2] }}
                />
                <span className="truncate" title={player.name}>{player.name}</span>
              </p>
              <p
                className={`truncate text-[11px] font-bold tracking-wider uppercase opacity-75 ${side ? "max-sm:hidden" : ""}`}
              >
                Team {teamLetter(player.seatIndex)}
                {player.isBot ? " · Bot" : ""}
                {!player.connected && !player.isBot ? " · Away" : ""}
              </p>
            </>
          ) : (
            <p className="text-sm italic opacity-70">Empty chair</p>
          )}
        </div>
        {bid ? (
          <span
            title={nil ? (nilBroken ? "Nil broken" : "Going nil") : `Bid ${bid.tricks}, took ${tricks}`}
            className={[
              "grid min-w-9 shrink-0 justify-items-center rounded-sm px-1.5 py-0.5 shadow-[0_1px_0_#a98d5d]",
              side ? "max-sm:flex max-sm:items-baseline max-sm:justify-center max-sm:gap-1" : "",
              nil
                ? nilBroken
                  ? "bg-[#a3261c] text-[#fbf3e1]"
                  : "bg-[#2a1d12] text-[#f6dc8e] ring-1 ring-[#f6dc8e]/60"
                : "bg-[#fbf3e1] text-[#2a1d12]",
            ].join(" ")}
          >
            <span className="font-[Fraunces] text-base leading-none font-black tabular-nums">
              {nil ? (showTricks ? tricks : "0") : showTricks ? `${tricks}/${bid.tricks}` : bid.tricks}
            </span>
            <span className="text-[8px] font-black tracking-wider uppercase">
              {nil ? (bid.blind ? "Blind nil" : "Nil") : showTricks ? "Took/bid" : "Bid"}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function BagPips({ bags }: { bags: number }) {
  const inCycle = bags % BAG_LIMIT;
  return (
    <span className="flex gap-0.5" aria-label={`${inCycle} of ${BAG_LIMIT} bags`}>
      {Array.from({ length: BAG_LIMIT }, (_, index) => (
        <span
          key={index}
          className={[
            "size-1.5 rounded-full sm:size-2",
            index < inCycle
              ? index >= 7
                ? "bg-[#e0715f] shadow-[0_0_4px_#e0715f]"
                : "bg-[#f4dcae]"
              : "bg-[#1d0f06] shadow-[inset_0_1px_1px_rgb(0_0_0/0.8)]",
          ].join(" ")}
        />
      ))}
    </span>
  );
}

function Scoreboard({
  labels,
  game,
  target,
}: {
  labels: [string, string];
  game: GameSnapshot;
  target: number;
}) {
  return (
    <div className="wood-plank grid grid-cols-2 gap-x-3 rounded-lg px-2.5 py-1.5 sm:gap-x-6 sm:px-4 sm:py-2.5">
      {([0, 1] as const).map((team) => {
        const seats = team === 0 ? [0, 2] : [1, 3];
        const contract = seats.reduce((sum, seat) => sum + (game.bids[seat]?.tricks ?? 0), 0);
        const allBid = seats.every((seat) => game.bids[seat]);
        const took = seats.reduce((sum, seat) => sum + game.tricksBySeat[seat], 0);
        const showTook = game.phase === "playing" || (game.phase === "bidding" && allBid);
        return (
          <div key={team} className="grid min-w-0 gap-0.5 sm:gap-1">
            <span className="carved flex min-w-0 items-center gap-1.5 text-[10px] font-extrabold tracking-wider uppercase sm:text-xs">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: TEAM_COLOR[team] }} />
              <span className="truncate">{labels[team]}</span>
            </span>
            <div className="flex items-baseline justify-between gap-2">
              <span className="carved font-[Fraunces] text-xl leading-none font-black tabular-nums sm:text-2xl">
                {game.score[team]}
                <span className="ml-0.5 text-[10px] opacity-60 sm:text-xs">/{target}</span>
              </span>
              {showTook ? (
                <span className="carved text-[11px] font-bold tabular-nums" title={`Took ${took} of ${contract}`}>
                  {took}/{contract}
                  <span className="ml-0.5 opacity-70">tricks</span>
                </span>
              ) : null}
            </div>
            <span className="carved flex items-center gap-1.5 text-[10px] font-bold sm:text-[11px]">
              <span className="max-sm:sr-only">Bags</span>
              <BagPips bags={game.bags[team]} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function resultLines(result: TeamHandResult, names: string[]) {
  const lines: { label: string; points: number }[] = [];
  if (result.made !== null) {
    lines.push({
      label: result.made
        ? `Made ${result.contract} (took ${result.tricksTowardContract})`
        : `Set! Bid ${result.contract}, took ${result.tricksTowardContract}`,
      points: result.contractPoints,
    });
  }
  for (const nil of result.nils) {
    lines.push({
      label: `${names[nil.seat]} ${nil.blind ? "blind nil" : "nil"} ${nil.made ? "made" : `broke (${nil.tricks})`}`,
      points: nil.points,
    });
  }
  if (result.bagPoints) lines.push({ label: `${result.bagsTaken} bag${result.bagsTaken === 1 ? "" : "s"}`, points: result.bagPoints });
  if (result.bagPenaltyPoints) lines.push({ label: "10 bags penalty", points: result.bagPenaltyPoints });
  return lines;
}

function HandSummary({
  hand,
  labels,
  names,
  onNext,
  onStats,
}: {
  hand: HandRecord;
  labels: [string, string];
  names: string[];
  onNext: () => void;
  onStats: () => void;
}) {
  return (
    <div className="paper deal-in relative z-30 grid max-h-full w-full max-w-[26rem] gap-3 overflow-y-auto rounded-sm px-3 py-4 sm:px-5">
      <p className="text-center text-xs font-extrabold tracking-[0.25em] text-[#7a6248] uppercase">
        Hand {hand.handNumber}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {hand.teams.map((result) => (
          <div key={result.team} className="grid content-start gap-1">
            <p className="flex items-center gap-1.5 truncate font-[Fraunces] font-black">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: TEAM_COLOR[result.team] }} />
              <span className="truncate">{labels[result.team]}</span>
            </p>
            {resultLines(result, names).map((line) => (
              <p key={line.label} className="flex justify-between gap-2 text-xs">
                <span className="text-[#5a4632]">{line.label}</span>
                <span className={["font-bold tabular-nums", line.points < 0 ? "text-[#a3261c]" : ""].join(" ")}>
                  {line.points > 0 ? "+" : ""}
                  {line.points}
                </span>
              </p>
            ))}
            <p className="mt-1 flex justify-between border-t border-dashed border-[#b9a072] pt-1 text-sm">
              <span className="font-bold">
                {result.total > 0 ? "+" : ""}
                {result.total}
              </span>
              <span className="font-[Fraunces] text-lg leading-none font-black tabular-nums">{result.scoreAfter}</span>
            </p>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="outline" onClick={onStats}>
          <BarChart3Icon />
          Stats
        </Button>
        <Button size="sm" onClick={onNext}>
          Deal next hand
        </Button>
      </div>
    </div>
  );
}

function BidTray({
  rules,
  others,
  tableTotal,
  onBid,
}: {
  rules: SpadesRules;
  /** Left opponent, partner, right opponent: in table order. */
  others: { seat: number; name: string; bid: Bid | null; partner: boolean }[];
  tableTotal: number;
  onBid: (tricks: number) => void;
}) {
  const [pending, setPending] = useState<number | null>(null);
  const options = Array.from({ length: 14 }, (_, tricks) => tricks).filter(
    (tricks) => tricks > 0 || rules.nilEnabled
  );
  const left = 13 - tableTotal;

  return (
    <ChipTray
      title="Your bid"
      aside={left >= 0 ? `${left} left of 13` : `${-left} over 13`}
    >
      <ul className="grid grid-cols-3 gap-1.5" aria-label="Bids so far">
        {others.map((other) => (
          <li
            key={other.seat}
            className="flex min-w-0 items-center justify-between gap-1 rounded-md bg-black/30 py-1 pr-1 pl-2 shadow-[inset_0_1px_2px_rgb(0_0_0/0.5)]"
          >
            <span className="min-w-0 leading-tight">
              <span className="flex items-center gap-1 text-xs font-bold text-[#f4dcae]">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: TEAM_COLOR[other.seat % 2] }}
                />
                <span className="truncate">{other.name}</span>
              </span>
              <span className="block text-[9px] font-extrabold tracking-wider text-[#f4dcae]/60 uppercase">
                {other.partner ? "Partner" : "Opponent"}
              </span>
            </span>
            <span
              className={[
                "grid h-6 min-w-6 shrink-0 place-items-center rounded-sm px-1 font-[Fraunces] text-sm font-black tabular-nums",
                other.bid
                  ? other.bid.tricks === 0
                    ? "bg-[#2a1d12] text-[11px] text-[#f6dc8e] ring-1 ring-[#f6dc8e]/60"
                    : "bg-[#fbf3e1] text-[#2a1d12] shadow-[0_1px_0_#a98d5d]"
                  : "text-[#f4dcae]/45",
              ].join(" ")}
            >
              {other.bid ? (other.bid.tricks === 0 ? (other.bid.blind ? "BN" : "Nil") : other.bid.tricks) : "…"}
            </span>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-7 gap-1 px-0.5 pt-1 sm:gap-2">
        {options.map((tricks) => (
          <CasinoChip
            key={tricks}
            tone={tricks === 0 ? "black" : "ivory"}
            selected={pending === tricks}
            aria-label={tricks === 0 ? "Nil" : `Bid ${tricks}`}
            aria-pressed={pending === tricks}
            className={tricks === 0 ? "text-[11px] sm:text-xs" : "text-base sm:text-lg"}
            // Tapping the lifted chip again places the bid.
            onClick={() => (pending === tricks ? onBid(tricks) : setPending(tricks))}
          >
            {tricks === 0 ? "NIL" : tricks}
          </CasinoChip>
        ))}
      </div>
      <Button
        variant="brass"
        className="w-full"
        disabled={pending === null}
        onClick={() => {
          if (pending !== null) onBid(pending);
        }}
      >
        {pending === null ? "Tap a chip" : pending === 0 ? "Bid nil" : `Bid ${pending}`}
      </Button>
    </ChipTray>
  );
}

function Toggle({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={[
        "carved inline-flex items-center gap-2 text-sm font-bold select-none",
        disabled ? "opacity-50" : "cursor-pointer",
      ].join(" ")}
    >
      <span
        className={[
          "relative inline-block h-5 w-9 rounded-full shadow-[inset_0_2px_4px_rgb(0_0_0/0.6)] transition-colors",
          checked ? "bg-[#4f8a4b]" : "bg-[#1d0f06]",
        ].join(" ")}
      >
        <span
          className={[
            "brass absolute top-0.5 size-4 rounded-full transition-[left]",
            checked ? "left-[18px]" : "left-0.5",
          ].join(" ")}
        />
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}

function SpadesRouteComponent() {
  const navigate = useNavigate({ from: "/games/spades" });
  const search = Route.useSearch();
  const room = useGameRoom<RoomState>({
    game: "spades",
    serverPath: "/spades",
    routePath: "/games/spades",
    label: "Spades",
    search,
  });
  const { state, statusText, shareRoomLink, manualReconnect } = room;
  const send = useCallback((message: SpadesAction) => room.send(message), [room.send]);

  const [sweptTrick, setSweptTrick] = useState<SweptTrick | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyHand, setHistoryHand] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const sweptKeyRef = useRef<string | null>(null);
  const sweepTimerRef = useRef<number | null>(null);

  const finishSweep = useCallback(() => {
    if (sweepTimerRef.current !== null) {
      window.clearTimeout(sweepTimerRef.current);
      sweepTimerRef.current = null;
    }
    setSweptTrick(null);
  }, []);
  useEffect(() => finishSweep, [finishSweep]);

  const game = state?.game ?? null;
  const names = useMemo(() => {
    const bySeat = ["Seat 1", "Seat 2", "Seat 3", "Seat 4"];
    state?.players.forEach((player) => {
      bySeat[player.seatIndex] = player.name;
    });
    return bySeat;
  }, [state?.players]);
  const namesKey = names.join("|");

  // Sweep each finished trick to its winner. The first snapshot after
  // (re)connecting only records the key, so old tricks don't replay.
  useEffect(() => {
    const trick = game?.lastTrick;
    if (!game || !trick) {
      sweptKeyRef.current = game ? "" : null;
      return;
    }
    const key = `${game.handNumber}-${trick.index}`;
    const firstSnapshot = sweptKeyRef.current === null;
    if (sweptKeyRef.current === key) return;
    sweptKeyRef.current = key;
    if (firstSnapshot) return;

    finishSweep();
    setSweptTrick({
      handNumber: game.handNumber,
      trickIndex: trick.index,
      winnerSeat: trick.winner,
      winnerName: names[trick.winner],
      cards: trick.plays.map((play) => ({ seatIndex: play.seat, card: play.card })),
    });
    // Safety net: TrickSweep clears this itself when its sequence ends.
    sweepTimerRef.current = window.setTimeout(() => setSweptTrick(null), TRICK_SWEEP_TOTAL_MS + 700);
  }, [finishSweep, game, names]);

  const historyLength = game?.history.length ?? 0;
  const report = useMemo(
    () => (game && historyLength > 0 ? buildMatchReport(game.history, names) : null),
    // history only grows, so its length plus the names identify it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyLength, namesKey, game?.handNumber]
  );

  const isGameOver = game?.phase === "game-over";
  useEffect(() => {
    if (isGameOver) setShowStats(true);
  }, [isGameOver]);

  const openStats = () => setShowStats(true);

  const myTurnNow = Boolean(
    state?.you &&
      game &&
      game.turn === state.you.seatIndex &&
      (game.phase === "bidding" || game.phase === "playing")
  );
  useTableAttention({ seated: Boolean(game && state?.you), myTurn: myTurnNow, game: "Spades" });
  const { armedId, tap } = useTapToPlay(
    game ? `${game.handNumber}-${game.tricksPlayed}-${game.currentTrick.length}-${game.turn}` : ""
  );

  const goToStep = (step: SetupStep) =>
    navigate({ search: (previous: RoomSearch) => ({ ...previous, step }) });
  const updateSearch = (patch: Partial<RoomSearch>) =>
    navigate({ search: (previous: RoomSearch) => ({ ...previous, ...patch }), replace: true });

  const title = <SpadesTitle />;
  if (search.step === "name") {
    return <NameStep title={title} search={search} updateSearch={updateSearch} goToStep={goToStep} />;
  }
  if (search.step === "room") {
    return (
      <RoomStep title={title} search={search} updateSearch={updateSearch} goToStep={goToStep} room={room} />
    );
  }
  if (!state) {
    return (
      <ConnectingScreen
        title={title}
        statusText={statusText}
        onOtherTables={() => goToStep("room")}
        onRetry={manualReconnect}
      />
    );
  }

  const isCreator = Boolean(state.you?.isCreator);
  const labels: [string, string] = [
    `${names[0]} & ${names[2]}`,
    `${names[1]} & ${names[3]}`,
  ];

  const selectedHand = game?.history.find((hand) => hand.handNumber === historyHand);
  const reviewingCurrent = game && (historyHand === null || historyHand === game.handNumber);
  const reviewedTricks = reviewingCurrent ? (game.tricks ?? (game.lastTrick ? [game.lastTrick] : [])) : (selectedHand?.tricks ?? []);
  const reviewedBids = reviewingCurrent ? game.bids : (selectedHand?.bids ?? []);

  const tableMenu = (
    <>
    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverTrigger render={<Button size="icon-sm" variant="outline" aria-label="Table menu" />}>
        <MenuIcon />
      </PopoverTrigger>
      <PopoverContent align="end" className="paper w-52 gap-2 p-3">
        {game ? (
          <Button size="sm" variant="outline" className="w-full" onClick={() => {
            setMenuOpen(false);
            openStats();
          }}>
            <BarChart3Icon />
            Match stats
          </Button>
        ) : null}
        {game ? (
          <Button size="sm" variant="outline" className="w-full" onClick={() => {
            setHistoryHand(game.handNumber);
            setMenuOpen(false);
            setShowHistory(true);
          }}>
            <HistoryIcon />
            Event log
          </Button>
        ) : null}
        <Button size="sm" variant="outline" className="w-full" onClick={() => shareRoomLink()}>
          <Share2Icon />
          Invite link
        </Button>
        <Button size="sm" variant="outline" className="w-full" onClick={() => manualReconnect()}>
          <RefreshCwIcon />
          Reconnect
        </Button>
        <Button size="sm" variant="secondary" className="w-full" onClick={() => goToStep("room")}>
          Leave table
        </Button>
      </PopoverContent>
    </Popover>
    {game ? (
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="paper flex max-h-[min(85dvh,48rem)] flex-col gap-3 rounded-lg p-4 text-[#362315] sm:max-w-lg sm:p-6">
          <DialogTitle className="pr-10 font-[Fraunces] text-2xl font-black">Event log</DialogTitle>
          <DialogDescription className="text-[#72583c]">Review bids and completed tricks, newest first.</DialogDescription>
          <div className="flex flex-wrap gap-1.5" aria-label="Choose a hand">
            {[game.handNumber, ...game.history.map((hand) => hand.handNumber).filter((number) => number !== game.handNumber).reverse()].map((number) => (
              <Button key={number} size="sm" variant="outline" data-pressed={(historyHand ?? game.handNumber) === number ? "" : undefined} className="data-pressed:[--face:#e9c46a]" onClick={() => setHistoryHand(number)}>
                Hand {number}
              </Button>
            ))}
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
            <div className="grid gap-3">
              <div className="rounded-md bg-[#4d301a]/10 p-3">
                <h3 className="font-bold">Bids</h3>
                <p className="mt-1 text-sm">{reviewedBids.map((bid, seat) => bid ? `${names[seat]}: ${bidLabel(bid)}` : null).filter(Boolean).join(" · ") || "No bids yet."}</p>
              </div>
              {[...reviewedTricks].reverse().map((trick) => (
                <div key={trick.index} className="rounded-md bg-[#4d301a]/10 p-3">
                  <div className="flex flex-wrap justify-between gap-x-2 font-bold">
                    <span>Trick {trick.index + 1}</span>
                    <span>{names[trick.winner]} won</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {trick.plays.map(({ seat, card }) => (
                      <div key={seat} className="rounded border border-[#a88657]/40 bg-[#fff8e8]/70 px-2 py-1">
                        <span className="block truncate text-xs" title={names[seat]}>{names[seat]}</span>
                        <span className={isRedSuit(card.suit) ? "font-bold text-[#b3261e]" : "font-bold text-[#17171d]"} aria-label={`${card.rank} of ${card.suit}`}>
                          {card.rank}{SUIT_GLYPH[card.suit]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {reviewedTricks.length === 0 ? <p className="py-3 text-center italic">No completed tricks yet.</p> : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    ) : null}
    </>
  );

  if (!game) {
    const { rules } = state;
    const canStart = isCreator && state.players.length === 4 && state.status === "waiting";
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-5 px-3 pt-6 sm:px-4">
        <div className="flex items-center justify-between gap-3">
          <div className="brass flex items-center gap-2 rounded-sm px-3 py-1.5">
            <span className="rivet" />
            <span className="font-[Fraunces] text-lg font-black">{state.roomName}</span>
            <span className="text-xs font-extrabold tracking-wider uppercase opacity-70">
              {state.players.length}/4 seated
            </span>
          </div>
          {tableMenu}
        </div>

        <LobbySeats
          players={state.players}
          canArrange={isCreator}
          onMove={(targetPlayerId, seatIndex) => send({ action: "set-seat", targetPlayerId, seatIndex })}
        />

        <section className="wood-plank grid gap-3 rounded-lg px-3 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            <InfoTip
              className="carved text-xs font-extrabold tracking-[0.2em] uppercase"
              label="House rules"
              placement="below-start"
              hint="Nil is worth ±100, blind nil ±200 (only when your team trails by 100+). Bags score +1 each, −100 at every 10. A team at −200 loses."
            />
            <div className="flex items-center gap-1.5">
              <span className="carved text-sm font-bold">To</span>
              <div className="flex items-center gap-0.5 rounded-md bg-black/25 p-0.5 shadow-[inset_0_2px_4px_rgb(0_0_0/0.5)]">
                {TARGET_SCORES.map((target) => (
                  <Button
                    key={target}
                    size="xs"
                    variant="outline"
                    disabled={!isCreator}
                    aria-label={`Play to ${target}`}
                    data-pressed={rules.targetScore === target ? "" : undefined}
                    className="tabular-nums data-pressed:[--face:#e9c46a]"
                    onClick={() => send({ action: "set-rules", rules: { targetScore: target } })}
                  >
                    {target}
                  </Button>
                ))}
              </div>
            </div>
            <Toggle
              checked={rules.nilEnabled}
              disabled={!isCreator}
              onChange={(nilEnabled) => send({ action: "set-rules", rules: { nilEnabled } })}
            >
              Nil
            </Toggle>
            <Toggle
              checked={rules.blindNilEnabled}
              disabled={!isCreator || !rules.nilEnabled}
              onChange={(blindNilEnabled) => send({ action: "set-rules", rules: { blindNilEnabled } })}
            >
              Blind nil
            </Toggle>
          </div>

          <div className="h-px bg-black/25 shadow-[0_1px_0_rgb(255_255_255/0.08)]" />

          {isCreator ? (
            <>
              <BotControls
                canAdd={state.players.length < 4}
                canRemove={state.players.some((player) => player.isBot)}
                difficulty={state.botDifficulty}
                onAdd={() => send({ action: "add-bot" })}
                onRemove={() => send({ action: "remove-bot" })}
                onDifficulty={(botDifficulty) => send({ action: "set-bot-difficulty", botDifficulty })}
              />
              <div className="flex items-center gap-2">
                <InfoTip
                  className="carved mr-auto text-sm italic"
                  label="You're hosting"
                  placement="below-start"
                  hint="Drag name cards between chairs to pick partners. Chairs across from each other play together."
                />
                <Button size="sm" variant="secondary" onClick={() => shareRoomLink()}>
                  <Share2Icon />
                  Invite
                </Button>
                <Button variant="brass" disabled={!canStart} onClick={() => send({ action: "start-room" })}>
                  {canStart ? "Shuffle & deal" : "Need 4 to deal"}
                </Button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="carved text-sm italic">The host is arranging the table.</p>
              <Button size="sm" variant="secondary" onClick={() => shareRoomLink()}>
                <Share2Icon />
                Invite
              </Button>
            </div>
          )}
        </section>
        <p className="carved text-center text-sm italic opacity-70">{statusText}</p>
      </div>
    );
  }

  const you = state.you;
  const mySeat = you?.seatIndex ?? -1;
  const anchorSeat = you ? you.seatIndex : 0;
  const relativeOf = (seatIndex: number) => (seatIndex - anchorSeat + 4) % 4;
  const isMyTurn = game.turn === mySeat && (game.phase === "bidding" || game.phase === "playing");
  const legalPlaySet = new Set(state.legalPlays);
  const myHand = sortHand(you?.hand ?? []);
  const hiddenHand = Boolean(you && !you.cardsSeen && game.phase === "bidding");
  const lastHand = game.history.at(-1);
  const turnName = names[game.turn];
  const tableTotal = game.bids.reduce((sum, bid) => sum + (bid?.tricks ?? 0), 0);

  const turnPrompt = (() => {
    if (!you) return "You're watching this table.";
    if (game.phase === "game-over") return "That's the match.";
    if (game.phase === "hand-over") return "Hand's done. Tally up.";
    if (!isMyTurn) return `Waiting on ${turnName} ${game.phase === "bidding" ? "to bid" : "to play"}…`;
    if (game.phase === "bidding") {
      return hiddenHand ? "Bid blind nil, or look at your cards?" : "How many tricks will you take?";
    }
    if (game.currentTrick.length === 0) {
      return game.spadesBroken ? "Your lead." : "Your lead. Spades aren't broken yet.";
    }
    return "Your play. Follow suit if you can.";
  })();

  const overlay =
    sweptTrick !== null ? null : game.phase === "game-over" ? (
      <div className="paper deal-in relative z-30 grid w-72 justify-items-center gap-1 rounded-sm px-5 py-5 text-center">
        <p className="text-xs font-extrabold tracking-[0.25em] text-[#7a6248] uppercase">Match over</p>
        <p className="font-[Fraunces] text-2xl leading-tight font-black">
          {game.winner !== null ? `${labels[game.winner]} win` : "It's over"}
        </p>
        <p className="font-[Fraunces] text-4xl font-black text-[#7d1d1b] tabular-nums">
          {game.score[0]} – {game.score[1]}
        </p>
        <div className="mt-2 flex gap-2">
          <Button variant="outline" onClick={openStats}>
            <BarChart3Icon />
            The stats
          </Button>
          {isCreator ? (
            <Button variant="brass" onClick={() => send({ action: "restart-match" })}>
              New match
            </Button>
          ) : null}
        </div>
      </div>
    ) : game.phase === "hand-over" && lastHand ? (
      <HandSummary
        hand={lastHand}
        labels={labels}
        names={names}
        onNext={() => send({ action: "start-next-hand" })}
        onStats={openStats}
      />
    ) : null;

  const otherSeats = [1, 2, 3].map((relativeSeat) => {
    const seat = getAbsoluteSeat(anchorSeat, relativeSeat);
    return { seat, name: names[seat], bid: game.bids[seat], partner: relativeSeat === 2 };
  });
  const biddingNow = isMyTurn && game.phase === "bidding" && !hiddenHand;
  const showTray = Boolean(you) && !overlay && (hiddenHand || biddingNow);
  const mySeatPlate = you ? (
    <SeatPlate
      player={state.players.find((item) => item.seatIndex === mySeat)}
      relativeSeat={0}
      isTurn={isMyTurn}
      isDealer={mySeat === game.dealer}
      bid={game.bids[mySeat]}
      tricks={game.tricksBySeat[mySeat]}
      showTricks={game.phase !== "bidding"}
    />
  ) : null;

  return (
    <div className="mobile-table mx-auto grid w-full max-w-5xl gap-3 px-2 pt-3 sm:gap-4 sm:px-4 sm:pt-5 sm:pb-6">
      <div className="flex items-start gap-1.5 sm:gap-2">
        <div className="min-w-0 flex-1">
          <Scoreboard labels={labels} game={game} target={state.rules.targetScore} />
        </div>
        {tableMenu}
      </div>

      <div className="table-rail">
        <div
          data-tray={showTray ? "" : undefined}
          className="felt relative h-[min(56vh,560px)] min-h-[420px] overflow-hidden rounded-[1.4rem] text-[11px] sm:text-[13px] md:text-[15px]"
        >
          <div className="absolute top-1.5 left-2 z-10 grid gap-0.5 text-[#f4dcae] sm:top-3 sm:left-3 sm:gap-1.5">
            <span className="text-[10px] font-extrabold tracking-[0.25em] uppercase opacity-70 max-sm:hidden">
              {state.roomName} · Hand {game.handNumber}
            </span>
            <span
              title={game.spadesBroken ? "Spades broken" : "Spades sealed"}
              className={[
                "flex w-max items-center gap-1.5 rounded-md px-1.5 py-1 text-[10px] font-extrabold tracking-wider uppercase sm:px-2",
                game.spadesBroken
                  ? "bg-[#fbf3e1] text-[#2a1d12] shadow-[0_2px_0_#a98d5d,0_6px_10px_rgb(0_0_0/0.45)]"
                  : "bg-black/25 opacity-70",
              ].join(" ")}
            >
              <SuitMark suit="spades" className="text-lg leading-none" />
              <span className="max-sm:sr-only">{game.spadesBroken ? "Spades broken" : "Spades sealed"}</span>
            </span>
          </div>
          <span className="absolute top-2 right-2.5 z-10 text-[10px] font-extrabold tracking-[0.2em] text-[#f4dcae]/70 uppercase sm:hidden">
            Hand {game.handNumber}
          </span>

          {[2, 1, 3].map((relativeSeat) => {
            const seatIndex = getAbsoluteSeat(anchorSeat, relativeSeat);
            return (
              <SeatPlate
                key={seatIndex}
                player={state.players.find((item) => item.seatIndex === seatIndex)}
                relativeSeat={relativeSeat}
                isTurn={(game.phase === "bidding" || game.phase === "playing") && seatIndex === game.turn}
                isDealer={seatIndex === game.dealer}
                bid={game.bids[seatIndex]}
                tricks={game.tricksBySeat[seatIndex]}
                showTricks={game.phase !== "bidding"}
              />
            );
          })}

          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-20 z-20 grid place-items-center sm:bottom-24">
            <div className="relative size-[16em]">
              <FeltPrint
                top="SPADES ALWAYS TRUMP"
                bottom={state.rules.nilEnabled ? "NIL PAYS 100 · TEN BAGS COST 100" : "TEN BAGS COST 100"}
              />
              {game.currentTrick.map((play) => (
                <TrickSlotCard
                  key={`${play.seat}-${play.card.id}`}
                  card={play.card}
                  relativeSeat={relativeOf(play.seat)}
                  animate
                />
              ))}
              {sweptTrick && game.currentTrick.length === 0 ? (
                <TrickSweep
                  key={`${sweptTrick.handNumber}-${sweptTrick.trickIndex}`}
                  trick={sweptTrick}
                  anchorSeat={anchorSeat}
                  onDone={finishSweep}
                />
              ) : null}
              {game.phase === "bidding" && game.currentTrick.length === 0 && !showTray ? (
                <div className="absolute inset-0 grid place-items-center">
                  <p className="carved text-center font-[Fraunces] text-lg font-black">
                    {tableTotal > 0 ? `${tableTotal} bid` : "Bidding"}
                    <span className="block text-xs font-bold italic opacity-75">
                      {13 - tableTotal >= 0 ? `${13 - tableTotal} left on the table` : `${tableTotal - 13} over 13`}
                    </span>
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div
            className={[
              "absolute inset-x-1.5 bottom-[3.4rem] z-20 flex flex-col justify-end gap-1.5 sm:inset-x-4",
              showTray && you ? "sm:bottom-12" : "sm:bottom-[4.6rem]",
            ].join(" ")}
          >
            {showTray && you ? (
              hiddenHand ? (
                <ChipTray
                  title={isMyTurn && you.canBlindNil ? "Blind nil?" : "Your cards are face down"}
                  aside={isMyTurn ? "Your bid" : `${turnName} to bid`}
                  detail={
                    isMyTurn && you.canBlindNil
                      ? "Bid nil without looking for ±200. Or turn your cards over."
                      : "Turn them over when you're ready."
                  }
                >
                  <div className="flex gap-2">
                    <Button variant="outline" className="flex-1" onClick={() => send({ action: "reveal-cards" })}>
                      Look at my cards
                    </Button>
                    {isMyTurn && you.canBlindNil ? (
                      <Button
                        variant="brass"
                        className="flex-1"
                        onClick={() => send({ action: "bid", tricks: 0, blind: true })}
                      >
                        Blind nil
                      </Button>
                    ) : null}
                  </div>
                </ChipTray>
              ) : (
                <BidTray
                  key={game.handNumber}
                  rules={state.rules}
                  others={otherSeats}
                  tableTotal={tableTotal}
                  onBid={(tricks) => send({ action: "bid", tricks })}
                />
              )
            ) : (
              <div className="flex items-end justify-between gap-2">
                {mySeatPlate}
                {overlay ? null : (
                  <TurnPill active={isMyTurn}>
                    {isMyTurn && game.phase === "playing" && armedId ? "Tap again to play" : turnPrompt}
                  </TurnPill>
                )}
              </div>
            )}
          </div>

          {overlay ? (
            <div className="absolute inset-0 z-30 grid grid-cols-1 grid-rows-1 place-items-center bg-black/20 p-2">{overlay}</div>
          ) : null}
        </div>
      </div>

      {you ? (
        <div className="relative z-10 -mt-[3.6em] px-1 text-[clamp(10px,3.05vw,12px)] sm:px-2 sm:text-[16px]">
          <div className="mx-auto flex min-h-[8.6em] w-max max-w-full items-end justify-center pb-1">
            {hiddenHand
              ? Array.from({ length: 13 }, (_, index) => {
                  const offset = index - 6;
                  return (
                    <CardBack
                      key={index}
                      size="fluid"
                      className="deal-in relative -ml-[3em] origin-bottom first:ml-0"
                      style={{
                        transform: `rotate(${offset * 3}deg) translateY(${offset * offset * 0.04}em)`,
                        animationDelay: `${index * 40}ms`,
                      }}
                    />
                  );
                })
              : myHand.map((card, index) => {
                  const actionable =
                    isMyTurn && game.phase === "playing" && legalPlaySet.has(card.id) && !sweptTrick;
                  const waitingOnMe = isMyTurn && game.phase === "playing";
                  const armed = actionable && armedId === card.id;
                  const offset = index - (myHand.length - 1) / 2;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      disabled={!actionable}
                      aria-label={`${actionable ? "Play " : ""}${card.rank} of ${card.suit}`}
                      className="deal-in group/card relative -ml-[3em] origin-bottom cursor-pointer outline-none first:ml-0 disabled:cursor-default"
                      style={{
                        transform: `rotate(${offset * 3}deg) translateY(${offset * offset * 0.04}em)`,
                        animationDelay: `${index * 40}ms`,
                        zIndex: armed ? 20 : undefined,
                      }}
                      onClick={() => tap(card.id, () => send({ action: "play-card", cardId: card.id }))}
                    >
                      <TableCard
                        card={card}
                        size="fluid"
                        className={[
                          "transition-[transform,box-shadow,filter] duration-150",
                          armed
                            ? "-translate-y-9 shadow-[0_0_0_3px_#f6dc8e,0_0_26px_rgb(246_220_142/0.8),0_16px_22px_-6px_rgb(0_0_0/0.7)]"
                            : actionable
                              ? "-translate-y-3 shadow-[0_0_0_2px_#f6dc8e,0_0_18px_rgb(246_220_142/0.55),0_12px_18px_-6px_rgb(0_0_0/0.7)] [@media(hover:hover)]:group-hover/card:-translate-y-7 group-focus-visible/card:-translate-y-7"
                              : waitingOnMe
                                ? "brightness-[0.78] saturate-[0.7]"
                                : "",
                        ].join(" ")}
                      />
                    </button>
                  );
                })}
          </div>
        </div>
      ) : null}

      <p className="carved text-center text-sm italic opacity-70 max-sm:hidden">{statusText}</p>

      <Dialog open={showStats} onOpenChange={setShowStats}>
        <DialogContent className="paper flex max-h-[90dvh] flex-col gap-3 rounded-lg p-4 sm:max-w-4xl sm:p-6">
          <div className="pr-10">
            <DialogTitle className="font-[Fraunces] text-2xl font-black">
              {isGameOver ? "Match report" : "Stats so far"}
            </DialogTitle>
            <DialogDescription className="text-[#7a6248] italic">
              {historyLength} hand{historyLength === 1 ? "" : "s"} scored
              {isGameOver ? "" : " · updates after every hand"}
            </DialogDescription>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            {report ? (
              <SpadesReport report={report} names={names} target={state.rules.targetScore} />
            ) : (
              <p className="py-6 text-center text-sm text-[#7a6248] italic">
                Stats show up once the first hand is scored.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SpadesTitle() {
  return (
    <header className="grid justify-items-center gap-1 text-center">
      <div className="flex items-center gap-3 text-2xl text-[#e7c983]/80">
        <span className="text-[#e46a5a]">♥</span>
        <span>♣</span>
        <h1 className="carved text-5xl font-black tracking-tight">Spades</h1>
        <span className="text-[#e46a5a]">♦</span>
        <span>♠</span>
      </div>
      <p className="text-sm text-[#f4dcae]/70 italic">
        Bid your tricks, mind your bags, spades are always trump.
      </p>
    </header>
  );
}

export const Route = createFileRoute("/games/spades")({
  validateSearch: (search): RoomSearch => parseRoomSearch(search),
  component: SpadesRouteComponent,
});
