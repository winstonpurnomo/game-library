import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { MenuIcon, RefreshCwIcon, Share2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { CardBack } from "@/components/ui/playing-card";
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
  trickCaptureTargetClass,
  useTapToPlay,
} from "@/components/card-table";
import {
  BotControls,
  ConnectingScreen,
  LobbySeats,
  NameStep,
  RoomStep,
  teamLetter,
} from "@/components/room-setup";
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

type Suit = "clubs" | "diamonds" | "hearts" | "spades";
type Rank = "9" | "10" | "J" | "Q" | "K" | "A";

type Card = {
  id: string;
  suit: Suit;
  rank: Rank;
};

type PlayerSnapshot = {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  isBot: boolean;
  handCount: number;
};

type HandSummary = {
  makerTeam: 0 | 1;
  makerTricks: number;
  defenderTricks: number;
  pointsAwarded: number;
  awardedTo: 0 | 1;
};

type GameSnapshot = {
  phase:
    | "bidding-round-1"
    | "bidding-round-2"
    | "dealer-discard"
    | "playing"
    | "hand-over"
    | "game-over";
  dealerSeat: number;
  turnSeat: number;
  upcard: Card | null;
  blockedSuit: Suit | null;
  trump: Suit | null;
  trickIndex: number;
  currentTrick: {
    playerId: string;
    playerName: string;
    seatIndex: number;
    card: Card;
  }[];
  completedTricks: {
    index: number;
    winnerSeat: number;
    cards: {
      playerId: string;
      card: Card;
    }[];
  }[];
  handSummary: HandSummary | null;
  makerTeam: 0 | 1 | null;
  calledByPlayerId: string | null;
  goingAlonePlayerId: string | null;
  sittingOutSeat: number | null;
  calledByName: string | null;
  handNumber: number;
};

type RoomState = {
  roomName: string;
  maxPlayers: number;
  status: "waiting" | "playing";
  botDifficulty: BotDifficulty;
  botCount: number;
  score: {
    team0: number;
    team1: number;
  };
  players: PlayerSnapshot[];
  you: {
    id: string;
    name: string;
    seatIndex: number;
    isCreator: boolean;
    creatorToken: string | null;
    playerToken: string;
    hand: Card[];
  } | null;
  game: GameSnapshot | null;
  legalPlays: string[];
  targetScore: number;
};

type CapturedTrick = {
  handNumber: number;
  trickIndex: number;
  winnerSeat: number;
  winnerName: string;
  cards: {
    seatIndex: number;
    card: Card;
  }[];
};

const SUIT_LABELS: Record<Suit, string> = {
  clubs: "Clubs",
  diamonds: "Diamonds",
  hearts: "Hearts",
  spades: "Spades",
};

function sameColorSuit(suit: Suit): Suit {
  if (suit === "clubs") {
    return "spades";
  }
  if (suit === "spades") {
    return "clubs";
  }
  if (suit === "hearts") {
    return "diamonds";
  }
  return "hearts";
}

function isRightBower(card: Card, trump: Suit) {
  return card.rank === "J" && card.suit === trump;
}

function isLeftBower(card: Card, trump: Suit) {
  return card.rank === "J" && card.suit === sameColorSuit(trump);
}

function effectiveSuit(card: Card, trump: Suit): Suit {
  if (isLeftBower(card, trump)) {
    return trump;
  }
  return card.suit;
}

function getTrumpStrength(card: Card, trump: Suit) {
  if (isRightBower(card, trump)) {
    return 100;
  }
  if (isLeftBower(card, trump)) {
    return 99;
  }
  if (card.rank === "A") {
    return 98;
  }
  if (card.rank === "K") {
    return 97;
  }
  if (card.rank === "Q") {
    return 96;
  }
  if (card.rank === "10") {
    return 95;
  }
  return 94;
}

const NON_TRUMP_SUIT_ORDER: Record<Suit, number> = {
  clubs: 0,
  diamonds: 1,
  hearts: 2,
  spades: 3,
};

const NON_TRUMP_RANK_ORDER: Record<Rank, number> = {
  A: 6,
  K: 5,
  Q: 4,
  J: 3,
  "10": 2,
  "9": 1,
};

function sortHand(cards: Card[], trump: Suit | null) {
  const hand = [...cards];

  if (!trump) {
    return hand.sort((left, right) => {
      const suitDiff =
        NON_TRUMP_SUIT_ORDER[left.suit] - NON_TRUMP_SUIT_ORDER[right.suit];
      if (suitDiff !== 0) {
        return suitDiff;
      }
      return NON_TRUMP_RANK_ORDER[right.rank] - NON_TRUMP_RANK_ORDER[left.rank];
    });
  }

  return hand.sort((left, right) => {
    const leftIsTrump = effectiveSuit(left, trump) === trump;
    const rightIsTrump = effectiveSuit(right, trump) === trump;

    if (leftIsTrump && rightIsTrump) {
      return getTrumpStrength(right, trump) - getTrumpStrength(left, trump);
    }
    if (leftIsTrump) {
      return -1;
    }
    if (rightIsTrump) {
      return 1;
    }

    const suitDiff =
      NON_TRUMP_SUIT_ORDER[left.suit] - NON_TRUMP_SUIT_ORDER[right.suit];
    if (suitDiff !== 0) {
      return suitDiff;
    }
    return NON_TRUMP_RANK_ORDER[right.rank] - NON_TRUMP_RANK_ORDER[left.rank];
  });
}

/** Name plate for a seat at the table, plus the opponent's face-down hand. */
function SeatPlate({
  player,
  relativeSeat,
  isTurn,
  isDealer,
  isMaker,
  isAlone,
  isSittingOut,
  trump,
}: {
  player: PlayerSnapshot | undefined;
  relativeSeat: number;
  isTurn: boolean;
  isDealer: boolean;
  isMaker: boolean;
  isAlone: boolean;
  isSittingOut: boolean;
  trump: Suit | null;
}) {
  const showBacks = relativeSeat !== 0 && player && player.handCount > 0;
  const backs = showBacks ? Math.min(player.handCount, 6) : 0;
  const vertical = relativeSeat === 1 || relativeSeat === 3;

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
          className={[
            "relative flex justify-center text-[5px] sm:text-[10px]",
            vertical ? "max-sm:hidden" : "",
            isSittingOut ? "opacity-40" : "",
          ].join(" ")}
          style={{ width: `${5 + (backs - 1) * 1.3}em`, height: "7em" }}
        >
          {Array.from({ length: backs }, (_, index) => {
            const offset = index - (backs - 1) / 2;
            return (
              <CardBack
                key={index}
                size="fluid"
                className="absolute top-0 origin-bottom"
                style={{
                  left: `${index * 1.3}em`,
                  transform: `rotate(${offset * 7}deg) translateY(${Math.abs(offset) * 0.25}em)`,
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
          vertical ? "max-sm:w-[5.75rem] max-sm:flex-col max-sm:items-stretch max-sm:gap-0.5" : relativeSeat === 0 ? "min-w-[8.75rem] shrink-0" : "min-w-28",
          isTurn ? "brass turn-glow" : "bg-[#2b1a0e]/85 text-[#f4dcae] shadow-[inset_0_1px_0_rgb(255_220_170/0.2),0_4px_10px_rgb(0_0_0/0.5)] ring-1 ring-black/40",
          player && !player.connected && !player.isBot ? "opacity-60 grayscale" : "",
        ].join(" ")}
      >
        {isDealer ? (
          <span
            className={
              vertical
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
                  className={[
                    "inline-block size-2 shrink-0 rounded-full shadow-[0_0_6px_currentColor]",
                    player.connected ? "bg-[#7ee08a] text-[#7ee08a]" : "bg-[#e0715f] text-[#e0715f]",
                  ].join(" ")}
                />
                <span className="truncate" title={player.name}>{player.name}</span>
              </p>
              <p
                className={`truncate text-[11px] font-bold tracking-wider uppercase opacity-75 ${vertical && !isSittingOut ? "max-sm:hidden" : ""}`}
              >
                <span className={vertical ? "max-sm:hidden" : ""}>
                  Team {teamLetter(player.seatIndex)}
                  {player.isBot ? " · Bot" : ""}
                  {!player.connected && !player.isBot ? " · Away" : ""}
                </span>
                {isSittingOut ? " · Sits out" : ""}
              </p>
            </>
          ) : (
            <p className="text-sm italic opacity-70">Empty chair</p>
          )}
        </div>
        {isMaker && trump ? (
          <span
            title={isAlone ? "Called trump, going alone" : "Called trump"}
            className={[
              "grid shrink-0 justify-items-center rounded-sm bg-[#fbf3e1] px-1.5 py-0.5 shadow-[0_1px_0_#a98d5d]",
              vertical ? "max-sm:flex max-sm:items-center max-sm:gap-1 max-sm:self-center max-sm:py-0" : "",
            ].join(" ")}
          >
            <SuitMark suit={trump} className="text-lg leading-none" />
            {isAlone ? (
              <span className="text-[9px] font-black tracking-wider text-[#7d1d1b] uppercase">
                Alone
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Cribbage-style peg rail: one hole per point up to the target score. */
function PegRail({
  label,
  score,
  target,
  pegColor,
}: {
  label: string;
  score: number;
  target: number;
  pegColor: string;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="carved flex min-w-0 items-center gap-1.5 text-[10px] font-extrabold tracking-wider uppercase sm:text-xs">
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: pegColor }} />
          <span className="truncate">{label}</span>
        </span>
        <span className="carved font-[Fraunces] text-xl leading-none font-black tabular-nums">
          {score}
        </span>
      </div>
      <div className="flex gap-0.5 sm:gap-1">
        {Array.from({ length: target }, (_, index) => {
          const filled = index < score;
          return (
            <span
              key={index}
              className="grid size-3 place-items-center rounded-full bg-[#1d0f06] shadow-[inset_0_2px_2px_rgb(0_0_0/0.8),0_1px_0_rgb(255_220_170/0.25)] sm:size-4"
            >
              {filled ? (
                <span
                  className="size-2 rounded-full shadow-[0_2px_2px_rgb(0_0_0/0.6)] sm:size-3"
                  style={{
                    background: `radial-gradient(circle at 35% 30%, #fff8, ${pegColor} 55%)`,
                    backgroundColor: pegColor,
                  }}
                />
              ) : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Scoreboard({
  teamA,
  teamB,
  scoreA,
  scoreB,
  target,
}: {
  teamA: string;
  teamB: string;
  scoreA: number;
  scoreB: number;
  target: number;
}) {
  return (
    <div className="wood-plank grid grid-cols-2 gap-x-3 rounded-lg px-2.5 py-1.5 sm:gap-x-6 sm:px-4 sm:py-2.5">
      <PegRail label={teamA} score={scoreA} target={target} pegColor="#d9483b" />
      <PegRail label={teamB} score={scoreB} target={target} pegColor="#3f7fd0" />
    </div>
  );
}

/** Face-down kitty with the upcard turned on top, as dealt during bidding. */
function Kitty({ upcard }: { upcard: Card }) {
  return (
    <div className="relative text-[11px] sm:text-[13px]">
      <CardBack size="fluid" className="absolute top-0 left-0 translate-x-[0.35em] translate-y-[0.3em] rotate-[4deg]" />
      <CardBack size="fluid" className="absolute top-0 left-0 translate-x-[0.18em] translate-y-[0.15em] rotate-[2deg]" />
      <TableCard card={upcard} size="fluid" className="deal-in relative -rotate-2" />
    </div>
  );
}

function EuchreRouteComponent() {
  const navigate = useNavigate({ from: "/games/euchre" });
  const search = Route.useSearch();
  const room = useGameRoom<RoomState>({
    game: "euchre",
    serverPath: "",
    routePath: "/games/euchre",
    label: "Euchre",
    search,
  });
  const { state, statusText, shareRoomLink, manualReconnect } = room;

  const [capturedTrick, setCapturedTrick] = useState<CapturedTrick | null>(
    null
  );
  const [upcardPickup, setUpcardPickup] = useState<{
    handNumber: number;
    dealerSeat: number;
    card: Card;
  } | null>(null);
  const [upcardPickupMoving, setUpcardPickupMoving] = useState(false);
  const [goAloneChoice, setGoAloneChoice] = useState(false);
  const capturedTrickKeyRef = useRef("");
  const capturedTrickClearTimerRef = useRef<number | null>(null);
  const upcardPickupKeyRef = useRef("");
  const upcardPickupDesyncKeyRef = useRef("");
  const clearCapturedTrickTimers = useCallback(() => {
    if (capturedTrickClearTimerRef.current !== null) {
      window.clearTimeout(capturedTrickClearTimerRef.current);
      capturedTrickClearTimerRef.current = null;
    }
  }, []);

  const finishCapturedTrick = useCallback(() => {
    clearCapturedTrickTimers();
    setCapturedTrick(null);
  }, [clearCapturedTrickTimers]);

  useEffect(() => clearCapturedTrickTimers, [clearCapturedTrickTimers]);

  useEffect(() => {
    if (!state?.game || !state.you) {
      clearCapturedTrickTimers();
      capturedTrickKeyRef.current = "";
      setCapturedTrick(null);
      return;
    }

    if (
      state.game.phase !== "playing" &&
      state.game.phase !== "hand-over" &&
      state.game.phase !== "game-over"
    ) {
      clearCapturedTrickTimers();
      capturedTrickKeyRef.current = "";
      setCapturedTrick(null);
      return;
    }

    const latest = state.game.completedTricks.at(-1);
    if (!latest) {
      clearCapturedTrickTimers();
      capturedTrickKeyRef.current = "";
      setCapturedTrick(null);
      return;
    }

    const key = `${state.game.handNumber}-${latest.index}-${latest.winnerSeat}-${latest.cards
      .map((play) => play.card.id)
      .join("|")}`;
    if (capturedTrickKeyRef.current === key) {
      return;
    }
    capturedTrickKeyRef.current = key;
    clearCapturedTrickTimers();

    const winnerName =
      state.players.find((player) => player.seatIndex === latest.winnerSeat)
        ?.name ?? "Unknown";

    const cards = latest.cards
      .map((play) => {
        const seatIndex =
          state.players.find((player) => player.id === play.playerId)
            ?.seatIndex ?? -1;
        return {
          seatIndex,
          card: play.card,
        };
      })
      .filter((play) => play.seatIndex >= 0);

    setCapturedTrick({
      handNumber: state.game.handNumber,
      trickIndex: latest.index,
      winnerSeat: latest.winnerSeat,
      winnerName,
      cards,
    });
    // Safety net: TrickSweep clears this itself when its sequence ends.
    capturedTrickClearTimerRef.current = window.setTimeout(() => {
      setCapturedTrick(null);
      capturedTrickClearTimerRef.current = null;
    }, TRICK_SWEEP_TOTAL_MS + 700);
  }, [clearCapturedTrickTimers, state]);

  useEffect(() => {
    const phase = state?.game?.phase;
    const mySeatIndex = state?.you?.seatIndex;
    const turnSeat = state?.game?.turnSeat;
    const inBidding =
      phase === "bidding-round-1" || phase === "bidding-round-2";
    const isMyBidTurn =
      mySeatIndex !== undefined &&
      turnSeat !== undefined &&
      mySeatIndex === turnSeat;
    if (!inBidding || !isMyBidTurn) {
      setGoAloneChoice(false);
    }
  }, [state]);

  useEffect(() => {
    if (!state?.game || !state.you) {
      setUpcardPickup(null);
      setUpcardPickupMoving(false);
      return;
    }

    const { game: currentGame } = state;
    if (
      currentGame.phase !== "dealer-discard" ||
      !currentGame.upcard ||
      !currentGame.calledByPlayerId
    ) {
      setUpcardPickup(null);
      setUpcardPickupMoving(false);
      return;
    }

    const key = `${currentGame.handNumber}-${currentGame.calledByPlayerId}-${currentGame.upcard.id}`;
    if (upcardPickupKeyRef.current === key) {
      return;
    }
    upcardPickupKeyRef.current = key;

    setUpcardPickup({
      handNumber: currentGame.handNumber,
      dealerSeat: currentGame.dealerSeat,
      card: currentGame.upcard,
    });
    setUpcardPickupMoving(false);

    const startTimer = window.setTimeout(() => {
      setUpcardPickupMoving(true);
    }, 30);
    const clearTimer = window.setTimeout(() => {
      setUpcardPickup(null);
      setUpcardPickupMoving(false);
    }, 1100);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(clearTimer);
    };
  }, [state]);

  useEffect(() => {
    const currentGame = state?.game;
    if (!currentGame || !upcardPickup) {
      upcardPickupDesyncKeyRef.current = "";
      return;
    }

    if (upcardPickup.handNumber === currentGame.handNumber) {
      upcardPickupDesyncKeyRef.current = "";
      return;
    }

    const desyncKey = `${currentGame.handNumber}-${upcardPickup.handNumber}-${upcardPickup.card.id}`;
    if (upcardPickupDesyncKeyRef.current !== desyncKey) {
      upcardPickupDesyncKeyRef.current = desyncKey;
      console.warn("[euchre] recovered upcard pickup desync", {
        roomName: state?.roomName ?? "unknown",
        phase: currentGame.phase,
        serverHandNumber: currentGame.handNumber,
        pickupHandNumber: upcardPickup.handNumber,
        serverUpcardId: currentGame.upcard?.id ?? null,
        pickupCardId: upcardPickup.card.id,
      });
    }

    setUpcardPickup(null);
    setUpcardPickupMoving(false);
  }, [state?.game, state?.roomName, upcardPickup]);

  const sendAction = useCallback(
    (
      action:
        | "pass"
        | "order-up"
        | "choose-trump"
        | "discard"
        | "play-card"
        | "start-next-hand"
        | "restart-match"
        | "add-bot"
        | "remove-bot"
        | "set-seat"
        | "set-bot-difficulty"
        | "start-room",
      payload?: {
        suit?: Suit;
        cardId?: string;
        alone?: boolean;
        seatIndex?: number;
        targetPlayerId?: string;
        botDifficulty?: BotDifficulty;
      }
    ) => room.send({ action, ...payload }),
    [room.send]
  );

  const mySeat = state?.you?.seatIndex ?? -1;
  const game = state?.game;
  const upcardPickupForCurrentHand =
    upcardPickup && game && upcardPickup.handNumber === game.handNumber
      ? upcardPickup
      : null;
  const isMyTurn = game?.turnSeat === mySeat;
  const legalPlaySet = useMemo(
    () => new Set(state ? state.legalPlays : []),
    [state]
  );
  const sortedMyHand = useMemo(
    () => sortHand(state?.you?.hand ?? [], game?.trump ?? null),
    [game?.trump, state?.you?.hand]
  );
  const currentTurnPlayerName = useMemo(() => {
    if (!state || !game) {
      return null;
    }
    return (
      state.players.find((player) => player.seatIndex === game.turnSeat)
        ?.name ?? null
    );
  }, [game, state]);
  const handTricksByTeam = useMemo(() => {
    if (!game) {
      return {
        teamA: 0,
        teamB: 0,
      };
    }

    return game.completedTricks.reduce(
      (accumulator, trick) => {
        if (trick.winnerSeat % 2 === 0) {
          accumulator.teamA += 1;
        } else {
          accumulator.teamB += 1;
        }
        return accumulator;
      },
      {
        teamA: 0,
        teamB: 0,
      }
    );
  }, [game]);
  const availableTrumpChoices = useMemo(() => {
    if (!game || game.phase !== "bidding-round-2") {
      return [] as Suit[];
    }

    return (Object.keys(SUIT_LABELS) as Suit[]).filter(
      (suit) => suit !== game.blockedSuit
    );
  }, [game]);
  const isCreator = Boolean(state?.you?.isCreator);
  const isLobby = Boolean(state && !game);
  const canStartRoom = Boolean(
    state &&
    isLobby &&
    isCreator &&
    state.players.length === state.maxPlayers &&
    state.status === "waiting"
  );
  const teamLabels = useMemo(() => {
    if (!state) {
      return {
        0: "Team A",
        1: "Team B",
      } as const;
    }

    const buildLabel = (teamIndex: 0 | 1, fallback: string) => {
      const names = state.players
        .filter((player) => player.seatIndex % 2 === teamIndex)
        .sort((left, right) => left.seatIndex - right.seatIndex)
        .map((player) => player.name);

      if (names.length === 0) {
        return fallback;
      }
      return names.join(" & ");
    };

    return {
      0: buildLabel(0, "Team A"),
      1: buildLabel(1, "Team B"),
    } as const;
  }, [state]);

  const myTurnNow = Boolean(
    state?.you &&
      game &&
      isMyTurn &&
      (game.phase === "bidding-round-1" ||
        game.phase === "bidding-round-2" ||
        game.phase === "dealer-discard" ||
        game.phase === "playing")
  );
  useTableAttention({ seated: Boolean(game && state?.you), myTurn: myTurnNow, game: "Euchre" });
  const { armedId, tap } = useTapToPlay(
    game
      ? `${game.handNumber}-${game.phase}-${game.completedTricks.length}-${game.currentTrick.length}-${game.turnSeat}`
      : ""
  );
  const [pendingTrump, setPendingTrump] = useState<Suit | null>(null);
  const trumpRound = game?.phase === "bidding-round-2" && isMyTurn ? game.handNumber : null;
  useEffect(() => {
    setPendingTrump(null);
  }, [trumpRound]);

  const goToStep = (step: SetupStep) =>
    navigate({
      search: (previous: RoomSearch) => ({
        ...previous,
        step,
      }),
    });

  const updateSearch = (patch: Partial<RoomSearch>) =>
    navigate({
      search: (previous: RoomSearch) => ({
        ...previous,
        ...patch,
      }),
      replace: true,
    });

  const title = <EuchreTitle />;
  if (search.step === "name") {
    return (
      <NameStep title={title} search={search} updateSearch={updateSearch} goToStep={goToStep} />
    );
  }

  if (search.step === "room") {
    return (
      <RoomStep
        title={title}
        search={search}
        updateSearch={updateSearch}
        goToStep={goToStep}
        room={room}
      />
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

  const anchorSeat = state.you ? state.you.seatIndex : 0;
  const relativeOf = (seatIndex: number) => (seatIndex - anchorSeat + 4) % 4;
  const inTurnPhase =
    game?.phase === "bidding-round-1" ||
    game?.phase === "bidding-round-2" ||
    game?.phase === "dealer-discard" ||
    game?.phase === "playing";
  const isBidding =
    game?.phase === "bidding-round-1" || game?.phase === "bidding-round-2";
  const showKitty =
    game &&
    !capturedTrick &&
    !upcardPickupForCurrentHand &&
    (isBidding || game.phase === "dealer-discard") &&
    game.upcard;

  const tableMenu = (
    <Popover>
      <PopoverTrigger render={<Button size="icon-sm" variant="outline" aria-label="Table menu" />}>
        <MenuIcon />
      </PopoverTrigger>
      <PopoverContent align="end" className="paper w-52 gap-2 p-3">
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
  );

  if (!game) {
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-5 px-3 pt-6 sm:px-4">
        <div className="flex items-center justify-between gap-3">
          <div className="brass flex items-center gap-2 rounded-sm px-3 py-1.5">
            <span className="rivet" />
            <span className="font-[Fraunces] text-lg font-black">{state.roomName}</span>
            <span className="text-xs font-extrabold tracking-wider uppercase opacity-70">
              {state.players.length}/{state.maxPlayers} seated
            </span>
          </div>
          {tableMenu}
        </div>

        <LobbySeats
          players={state.players}
          canArrange={isCreator}
          onMove={(targetPlayerId, seatIndex) =>
            sendAction("set-seat", { targetPlayerId, seatIndex })
          }
        />

        <section className="wood-plank grid gap-4 rounded-lg px-4 py-4 sm:px-6">
          {isCreator ? (
            <>
              <p className="carved text-sm italic">
                You're hosting. Drag name cards between chairs to pick
                partners: chairs across from each other play together.
              </p>
              <BotControls
                canAdd={state.players.length < state.maxPlayers}
                canRemove={state.botCount > 0}
                difficulty={state.botDifficulty}
                onAdd={() => sendAction("add-bot")}
                onRemove={() => sendAction("remove-bot")}
                onDifficulty={(botDifficulty) =>
                  sendAction("set-bot-difficulty", { botDifficulty })
                }
              />
              <div className="flex flex-wrap items-center justify-end gap-3">
                {!canStartRoom ? (
                  <p className="carved text-sm italic opacity-80">
                    Fill all four chairs to deal.
                  </p>
                ) : null}
                <Button variant="secondary" onClick={() => shareRoomLink()}>
                  <Share2Icon />
                  Invite
                </Button>
                <Button
                  size="lg"
                  variant="brass"
                  disabled={!canStartRoom}
                  onClick={() => sendAction("start-room")}
                >
                  Shuffle &amp; deal
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="carved italic">
                The host is arranging the table. Cards will be dealt shortly.
              </p>
              <Button variant="secondary" onClick={() => shareRoomLink()}>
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

  const handOverlay =
    !capturedTrick && game.phase === "game-over" ? (
      <div className="paper deal-in relative z-30 grid w-64 justify-items-center gap-1 rounded-sm px-5 py-5 text-center sm:w-72">
        <p className="text-xs font-extrabold tracking-[0.25em] text-[#7a6248] uppercase">
          Match over
        </p>
        <p className="font-[Fraunces] text-2xl leading-tight font-black">
          {teamLabels[state.score.team0 >= state.targetScore ? 0 : 1]} win
        </p>
        <p className="font-[Fraunces] text-4xl font-black text-[#7d1d1b]">
          {state.score.team0} – {state.score.team1}
        </p>
        <Button className="mt-2" variant="brass" onClick={() => sendAction("restart-match")}>
          Deal a new match
        </Button>
      </div>
    ) : !capturedTrick && game.phase === "hand-over" && game.handSummary ? (
      <div className="paper deal-in relative z-30 grid w-60 justify-items-center gap-1 rounded-sm px-5 py-4 text-center sm:w-64">
        <p className="text-xs font-extrabold tracking-[0.25em] text-[#7a6248] uppercase">
          Hand {game.handNumber}
        </p>
        <p className="font-[Fraunces] text-xl leading-tight font-black">
          {teamLabels[game.handSummary.awardedTo]}
        </p>
        <p className="text-sm">
          take{" "}
          <span className="font-black text-[#7d1d1b]">
            {game.handSummary.pointsAwarded} point
            {game.handSummary.pointsAwarded === 1 ? "" : "s"}
          </span>
          {game.handSummary.awardedTo !== game.handSummary.makerTeam
            ? " — euchred!"
            : game.handSummary.makerTricks === 5
              ? " — a march!"
              : ""}
        </p>
        <p className="text-xs text-[#7a6248]">
          Makers took {game.handSummary.makerTricks} of 5 tricks
        </p>
        <Button className="mt-2" size="sm" onClick={() => sendAction("start-next-hand")}>
          Deal next hand
        </Button>
      </div>
    ) : null;

  const turnPrompt = (() => {
    if (!state.you) {
      return "You're watching this table.";
    }
    if (game.phase === "game-over") {
      return "That's the match.";
    }
    if (game.phase === "hand-over") {
      return "Hand's done. Tally up.";
    }
    if (!isMyTurn) {
      const verb =
        game.phase === "playing"
          ? "to play"
          : game.phase === "dealer-discard"
            ? "to discard"
            : "to bid";
      return `Waiting on ${currentTurnPlayerName ?? "the table"} ${verb}…`;
    }
    if (game.phase === "dealer-discard") {
      return "You picked it up. Tap a card to bury it.";
    }
    if (game.phase === "playing") {
      return game.currentTrick.length === 0
        ? "Your lead."
        : "Your play. Follow suit if you can.";
    }
    return game.phase === "bidding-round-1"
      ? "Order it up, or pass?"
      : "Name trump, or pass?";
  })();

  const goAloneToggle = (
    <label className="carved inline-flex shrink-0 cursor-pointer items-center gap-2 text-sm font-bold select-none">
      <span
        className={[
          "relative inline-block h-6 w-11 rounded-full shadow-[inset_0_2px_4px_rgb(0_0_0/0.6)] transition-colors",
          goAloneChoice ? "bg-[#c0392b]" : "bg-[#1d0f06]",
        ].join(" ")}
      >
        <span
          className={[
            "brass absolute top-0.5 size-5 rounded-full transition-[left]",
            goAloneChoice ? "left-[22px]" : "left-0.5",
          ].join(" ")}
        />
      </span>
      <input
        type="checkbox"
        className="sr-only"
        checked={goAloneChoice}
        onChange={(event) => setGoAloneChoice(event.target.checked)}
      />
      Go alone
    </label>
  );
  const showTray = Boolean(state.you) && isBidding && isMyTurn && !handOverlay;
  const discarding = isMyTurn && game.phase === "dealer-discard";
  const mySeatPlayer = state.players.find((item) => item.seatIndex === mySeat);
  const mySeatPlate = state.you ? (
    <SeatPlate
      player={mySeatPlayer}
      relativeSeat={0}
      isTurn={Boolean(inTurnPhase && mySeat === game.turnSeat)}
      isDealer={mySeat === game.dealerSeat}
      isMaker={Boolean(mySeatPlayer && mySeatPlayer.id === game.calledByPlayerId)}
      isAlone={Boolean(mySeatPlayer && mySeatPlayer.id === game.goingAlonePlayerId)}
      isSittingOut={mySeat === game.sittingOutSeat}
      trump={game.trump}
    />
  ) : null;

  return (
    <div className="mobile-table mx-auto grid w-full max-w-5xl gap-3 px-2 pt-3 sm:gap-4 sm:px-4 sm:pt-5 sm:pb-6">
      <div className="flex items-start gap-1.5 sm:gap-3">
        <div className="min-w-0 flex-1">
          <Scoreboard
            teamA={teamLabels[0]}
            teamB={teamLabels[1]}
            scoreA={state.score.team0}
            scoreB={state.score.team1}
            target={state.targetScore}
          />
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
            {game.trump ? (
              <span className="flex items-center gap-2 rounded-md bg-[#fbf3e1] px-2 py-1 text-[#2a1d12] shadow-[0_2px_0_#a98d5d,0_6px_10px_rgb(0_0_0/0.45)]">
                <SuitMark suit={game.trump} className="text-2xl leading-none" />
                <span className="text-[10px] leading-tight font-extrabold tracking-wider uppercase">
                  Trump
                  <br />
                  {SUIT_LABELS[game.trump]}
                </span>
              </span>
            ) : null}
          </div>

          {game.phase === "playing" ||
          game.phase === "hand-over" ||
          game.phase === "game-over" ? (
            <div className="absolute top-2 right-2 z-10 grid gap-1 rounded-md bg-black/25 px-2 py-1.5 text-[#f4dcae] shadow-[inset_0_1px_3px_rgb(0_0_0/0.5)] sm:top-3 sm:right-3 sm:px-2.5">
              <span className="text-[10px] font-extrabold tracking-[0.2em] uppercase opacity-70">
                Tricks
              </span>
              {(
                [
                  ["A", handTricksByTeam.teamA],
                  ["B", handTricksByTeam.teamB],
                ] as const
              ).map(([team, count]) => (
                <span key={team} className="flex items-center gap-1.5 text-xs font-bold">
                  {team}
                  <span className="flex gap-0.5">
                    {Array.from({ length: 5 }, (_, index) => (
                      <span
                        key={index}
                        className={[
                          "h-3 w-2 rounded-[1px]",
                          index < count
                            ? "bg-[#fbf3e1] shadow-[0_1px_0_#a98d5d]"
                            : "border border-[#f4dcae]/25",
                        ].join(" ")}
                      />
                    ))}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <span className="absolute top-2 right-2.5 z-10 text-[10px] font-extrabold tracking-[0.2em] text-[#f4dcae]/70 uppercase sm:hidden">
              Hand {game.handNumber}
            </span>
          )}

          {[2, 1, 3].map((relativeSeat) => {
            const seatIndex = getAbsoluteSeat(anchorSeat, relativeSeat);
            const player = state.players.find((item) => item.seatIndex === seatIndex);
            return (
              <SeatPlate
                key={seatIndex}
                player={player}
                relativeSeat={relativeSeat}
                isTurn={Boolean(inTurnPhase && seatIndex === game.turnSeat)}
                isDealer={seatIndex === game.dealerSeat}
                isMaker={Boolean(player && player.id === game.calledByPlayerId)}
                isAlone={Boolean(player && player.id === game.goingAlonePlayerId)}
                isSittingOut={seatIndex === game.sittingOutSeat}
                trump={game.trump}
              />
            );
          })}

          <div
            className={[
              "pointer-events-none absolute inset-x-0 top-0 z-20 grid place-items-center",
              showTray ? "bottom-36 sm:bottom-20" : "bottom-20 sm:bottom-24",
            ].join(" ")}
          >
            <div className="relative size-[16em]">
              <FeltPrint top={`FIRST TO ${state.targetScore} WINS`} bottom="RIGHT BOWER · LEFT BOWER · ACE" />
              {game.currentTrick.map((play) => (
                <TrickSlotCard
                  key={`${play.playerId}-${play.card.id}`}
                  card={play.card}
                  relativeSeat={relativeOf(play.seatIndex)}
                  animate
                />
              ))}

              {showKitty && game.upcard ? (
                <div className="absolute inset-0 grid place-items-center">
                  <div className="grid justify-items-center gap-2">
                    <Kitty upcard={game.upcard} />
                  </div>
                </div>
              ) : null}

              {isBidding && !showKitty && game.phase === "bidding-round-2" && game.blockedSuit && !showTray ? (
                <div className="absolute inset-0 grid place-items-center">
                  <p className="carved max-w-[12em] text-center text-sm italic">
                    {SUIT_LABELS[game.blockedSuit]} was turned down.
                  </p>
                </div>
              ) : null}

              {capturedTrick &&
              mySeat >= 0 &&
              (game.phase === "playing" ||
                game.phase === "hand-over" ||
                game.phase === "game-over") &&
              game.currentTrick.length === 0 &&
              !upcardPickupForCurrentHand ? (
                <TrickSweep
                  key={`${capturedTrick.handNumber}-${capturedTrick.trickIndex}`}
                  trick={capturedTrick}
                  anchorSeat={anchorSeat}
                  onDone={finishCapturedTrick}
                />
              ) : null}

              {upcardPickupForCurrentHand &&
              mySeat >= 0 &&
              !capturedTrick &&
              (game.phase === "dealer-discard" || isBidding) ? (
                <div
                  className={[
                    "pointer-events-none absolute inset-0 z-20 grid place-items-center transition-[transform,opacity] duration-700 ease-in",
                    upcardPickupMoving
                      ? trickCaptureTargetClass(relativeOf(upcardPickupForCurrentHand.dealerSeat))
                      : "",
                  ].join(" ")}
                >
                  <TableCard card={upcardPickupForCurrentHand.card} size="fluid" />
                </div>
              ) : null}
            </div>
          </div>

          <div
            className={[
              "absolute inset-x-1.5 bottom-[3.6rem] z-20 flex flex-col justify-end gap-1.5 sm:inset-x-4",
              showTray ? "sm:bottom-12" : "sm:bottom-[4.8rem]",
            ].join(" ")}
          >
            {showTray ? (
              game.phase === "bidding-round-1" ? (
                <ChipTray
                  title={mySeat === game.dealerSeat ? "Pick it up?" : "Order it up?"}
                  aside={game.upcard ? `${SUIT_LABELS[game.upcard.suit]} for trump` : undefined}
                  detail={
                    mySeat === game.dealerSeat
                      ? "Take the upcard and make it trump, or pass."
                      : "Make the dealer take the upcard, or pass."
                  }
                >
                  <div className="flex items-center gap-2">
                    {goAloneToggle}
                    <Button variant="outline" className="ml-auto" onClick={() => sendAction("pass")}>
                      Pass
                    </Button>
                    <Button variant="brass" onClick={() => sendAction("order-up", { alone: goAloneChoice })}>
                      {mySeat === game.dealerSeat ? "Pick it up" : "Order it up"}
                    </Button>
                  </div>
                </ChipTray>
              ) : (
                <ChipTray
                  title="Name trump"
                  aside={game.blockedSuit ? `${SUIT_LABELS[game.blockedSuit]} turned down` : undefined}
                >
                  <div className="flex items-center justify-center gap-3 py-1">
                    {availableTrumpChoices.map((suit) => (
                      <CasinoChip
                        key={suit}
                        selected={pendingTrump === suit}
                        aria-label={`Call ${SUIT_LABELS[suit]}`}
                        aria-pressed={pendingTrump === suit}
                        className="size-14 text-[1.7rem] sm:size-16"
                        onClick={() =>
                          pendingTrump === suit
                            ? sendAction("choose-trump", { suit, alone: goAloneChoice })
                            : setPendingTrump(suit)
                        }
                      >
                        <SuitMark suit={suit} />
                      </CasinoChip>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {goAloneToggle}
                    <Button variant="outline" className="ml-auto" onClick={() => sendAction("pass")}>
                      Pass
                    </Button>
                    <Button
                      variant="brass"
                      disabled={pendingTrump === null}
                      onClick={() => {
                        if (pendingTrump) sendAction("choose-trump", { suit: pendingTrump, alone: goAloneChoice });
                      }}
                    >
                      {pendingTrump ? `Call ${SUIT_LABELS[pendingTrump]}` : "Pick a suit"}
                    </Button>
                  </div>
                </ChipTray>
              )
            ) : (
              <div className="flex items-end justify-between gap-2">
                {mySeatPlate}
                {handOverlay ? null : (
                  <TurnPill active={Boolean(isMyTurn && inTurnPhase)}>
                    {armedId && isMyTurn
                      ? discarding
                        ? "Tap again to bury it"
                        : "Tap again to play"
                      : turnPrompt}
                  </TurnPill>
                )}
              </div>
            )}
          </div>

          {handOverlay ? (
            <div className="absolute inset-0 z-30 grid place-items-center bg-black/20">
              {handOverlay}
            </div>
          ) : null}
        </div>
      </div>

      {state.you ? (
        <div className="relative z-10 -mt-[3.4em] px-3 text-[15px] sm:text-[19px]">
          <div className="mx-auto flex min-h-[8.6em] w-max items-end justify-center pb-1">
            {sortedMyHand.map((card, index) => {
              const canPlay = legalPlaySet.has(card.id);
              // Hold input while the last trick is still being swept away.
              const actionable =
                isMyTurn &&
                canPlay &&
                !capturedTrick &&
                (game.phase === "playing" || game.phase === "dealer-discard");
              const armed = actionable && armedId === card.id;
              const offset = index - (sortedMyHand.length - 1) / 2;
              const waitingOnMe =
                isMyTurn &&
                (game.phase === "playing" || game.phase === "dealer-discard");

              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={!actionable}
                  aria-label={`${actionable ? "Play" : ""} ${card.rank} of ${card.suit}`}
                  className="deal-in group/card relative -ml-[1.9em] origin-bottom cursor-pointer outline-none first:ml-0 disabled:cursor-default"
                  style={{
                    transform: `rotate(${offset * 5}deg) translateY(${offset * offset * 0.12}em)`,
                    animationDelay: `${index * 60}ms`,
                    zIndex: armed ? 20 : undefined,
                  }}
                  onClick={() =>
                    tap(card.id, () =>
                      sendAction(game.phase === "dealer-discard" ? "discard" : "play-card", {
                        cardId: card.id,
                      })
                    )
                  }
                >
                  <TableCard
                    card={card}
                    size="fluid"
                    className={[
                      "transition-[transform,box-shadow,filter] duration-150",
                      armed
                        ? "-translate-y-8 shadow-[0_0_0_3px_#f6dc8e,0_0_26px_rgb(246_220_142/0.8),0_16px_22px_-6px_rgb(0_0_0/0.7)]"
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
    </div>
  );
}

function EuchreTitle() {
  return (
    <header className="grid justify-items-center gap-1 text-center">
      <div className="flex items-center gap-3 text-2xl text-[#e7c983]/80">
        <span>♠</span>
        <span className="text-[#e46a5a]">♥</span>
        <h1 className="carved text-5xl font-black tracking-tight">Euchre</h1>
        <span>♣</span>
        <span className="text-[#e46a5a]">♦</span>
      </div>
      <p className="text-sm text-[#f4dcae]/70 italic">
        Four players, two partnerships, first to ten.
      </p>
    </header>
  );
}

export const Route = createFileRoute("/games/euchre")({
  validateSearch: (search): RoomSearch => parseRoomSearch(search),
  component: EuchreRouteComponent,
});
