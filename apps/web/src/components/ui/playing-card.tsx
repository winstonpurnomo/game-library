import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

export type CardSuit = "clubs" | "diamonds" | "hearts" | "spades";
export type CardRank =
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K"
  | "A";

export const SUIT_GLYPH: Record<CardSuit, string> = {
  clubs: "♣︎",
  diamonds: "♦︎",
  hearts: "♥︎",
  spades: "♠︎",
};

export function isRedSuit(suit: CardSuit) {
  return suit === "hearts" || suit === "diamonds";
}

const RED_INK = "#b3261e";
const BLACK_INK = "#17171d";

/** Font size drives every measurement on the card (5em × 7em). */
const SIZE_PX = {
  xs: 10,
  sm: 13,
  md: 16,
  lg: 19,
} as const;

/** "fluid" leaves font-size to the caller's className, for responsive sizing. */
export type CardSize = keyof typeof SIZE_PX | "fluid";

/** Classic pip layouts, as [x, y] fractions of the pip field. Lower-half pips are inverted. */
const PIP_LAYOUT: Partial<Record<CardRank, [number, number][]>> = {
  "2": [
    [0.5, 0],
    [0.5, 1],
  ],
  "3": [
    [0.5, 0],
    [0.5, 0.5],
    [0.5, 1],
  ],
  "4": [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ],
  "5": [
    [0, 0],
    [1, 0],
    [0.5, 0.5],
    [0, 1],
    [1, 1],
  ],
  "6": [
    [0, 0],
    [1, 0],
    [0, 0.5],
    [1, 0.5],
    [0, 1],
    [1, 1],
  ],
  "7": [
    [0, 0],
    [1, 0],
    [0.5, 0.25],
    [0, 0.5],
    [1, 0.5],
    [0, 1],
    [1, 1],
  ],
  "8": [
    [0, 0],
    [1, 0],
    [0.5, 0.25],
    [0, 0.5],
    [1, 0.5],
    [0.5, 0.75],
    [0, 1],
    [1, 1],
  ],
  "9": [
    [0, 0],
    [0, 1 / 3],
    [0, 2 / 3],
    [0, 1],
    [1, 0],
    [1, 1 / 3],
    [1, 2 / 3],
    [1, 1],
    [0.5, 1 / 6],
  ],
  "10": [
    [0, 0],
    [0, 1 / 3],
    [0, 2 / 3],
    [0, 1],
    [1, 0],
    [1, 1 / 3],
    [1, 2 / 3],
    [1, 1],
    [0.5, 1 / 6],
    [0.5, 5 / 6],
  ],
};

const COURT_GLYPH: Record<"J" | "Q" | "K", string> = {
  J: "♞︎",
  Q: "♛︎",
  K: "♚︎",
};

const SUIT_PATH: Record<CardSuit, string> = {
  hearts: "M12 22C10 20 1 13 1 7.8 1 1 9 0 12 5.6 15 0 23 1 23 7.8 23 13 14 20 12 22Z",
  diamonds: "M12 0 22 12 12 24 2 12Z",
  spades: "M12 0C10 3 1 9 1 14a5.5 5.5 0 0 0 10 3C11 20 9 22 7 23h10c-2-1-4-3-4-6a5.5 5.5 0 0 0 10-3C23 9 14 3 12 0Z",
  clubs: "M9 10a5.5 5.5 0 1 1 6 0 5.5 5.5 0 1 1-2 7c0 3 2 5 4 6H7c2-1 4-3 4-6a5.5 5.5 0 1 1-2-7Z",
};

function SuitPip({ suit, className }: { suit: CardSuit; className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d={SUIT_PATH[suit]} />
    </svg>
  );
}

function CornerIndex({
  rank,
  suit,
  flipped,
}: {
  rank: CardRank;
  suit: CardSuit;
  flipped?: boolean;
}) {
  return (
    <span
      className={cn(
        "absolute grid w-[1.12em] justify-items-center leading-none",
        flipped ? "right-[0.14em] bottom-[0.2em] rotate-180" : "top-[0.2em] left-[0.14em]"
      )}
    >
      <span
        className={cn(
          "font-[Fraunces] font-bold tracking-[-0.06em]",
          rank === "10" ? "text-[0.94em]" : "text-[1.15em]"
        )}
      >
        {rank}
      </span>
      <SuitPip suit={suit} className="mt-[0.04em] size-[1.12em]" />
    </span>
  );
}

function PipField({ rank, suit }: { rank: CardRank; suit: CardSuit }) {
  const layout = PIP_LAYOUT[rank] ?? [];
  return (
    <div className="absolute inset-x-[1.78em] inset-y-[0.85em]">
      {layout.map(([x, y], index) => (
        <span
          key={index}
          className="absolute"
          style={{
            left: `${x * 100}%`,
            top: `${y * 100}%`,
            transform: `translate(-50%, -50%)${y > 0.5 ? " rotate(180deg)" : ""}`,
          }}
        >
          <SuitPip suit={suit} className={layout.length > 6 ? "size-[0.96em]" : "size-[1.12em]"} />
        </span>
      ))}
    </div>
  );
}

function AceFace({ suit }: { suit: CardSuit }) {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <SuitPip suit={suit} className="size-[3.4em] drop-shadow-[0_1px_0_rgb(255_255_255/0.6)]" />
    </div>
  );
}

function CourtFace({ rank, suit }: { rank: "J" | "Q" | "K"; suit: CardSuit }) {
  const red = isRedSuit(suit);
  const half = (flipped: boolean) => (
    <div
      className={cn(
        "flex h-1/2 flex-col items-center justify-center gap-[0.05em]",
        flipped && "rotate-180"
      )}
    >
      <span className="text-[1.55em] leading-none">{COURT_GLYPH[rank]}</span>
      <SuitPip suit={suit} className="size-[0.95em]" />
    </div>
  );

  return (
    <div
      className="absolute inset-x-[1.34em] inset-y-[0.75em] overflow-hidden rounded-[0.18em] border-[0.08em]"
      style={{
        borderColor: red ? RED_INK : BLACK_INK,
        backgroundColor: red ? "#fbe7d6" : "#e9eef6",
        backgroundImage: `repeating-linear-gradient(45deg, ${red ? "rgb(179 38 30 / 0.09)" : "rgb(30 50 110 / 0.09)"} 0 0.12em, transparent 0.12em 0.4em), linear-gradient(180deg, #f6d27a33, transparent 40%, transparent 60%, #f6d27a33)`,
        boxShadow: "inset 0 0 0 0.12em #f1d48a, inset 0 0 0 0.16em rgb(0 0 0 / 0.15)",
      }}
    >
      {half(false)}
      <div className="absolute inset-x-[0.2em] top-1/2 h-[0.06em] -translate-y-1/2 bg-current opacity-40" />
      {half(true)}
    </div>
  );
}

export function PlayingCard({
  rank,
  suit,
  size = "md",
  className,
  style,
  dimmed,
}: {
  rank: CardRank;
  suit: CardSuit;
  size?: CardSize;
  className?: string;
  style?: CSSProperties;
  dimmed?: boolean;
}) {
  const red = isRedSuit(suit);
  return (
    <div
      role="img"
      aria-label={`${rank} of ${suit}`}
      className={cn(
        "playing-card relative h-[7em] w-[5em] shrink-0 overflow-hidden rounded-[0.42em] select-none",
        dimmed && "brightness-[0.82] saturate-[0.6]",
        className
      )}
      style={{
        fontSize: size === "fluid" ? undefined : SIZE_PX[size],
        color: red ? RED_INK : BLACK_INK,
        ...style,
      }}
    >
      <CornerIndex rank={rank} suit={suit} />
      <CornerIndex rank={rank} suit={suit} flipped />
      {rank === "A" ? (
        <AceFace suit={suit} />
      ) : rank === "J" || rank === "Q" || rank === "K" ? (
        <CourtFace rank={rank} suit={suit} />
      ) : (
        <PipField rank={rank} suit={suit} />
      )}
    </div>
  );
}

export function CardBack({
  size = "md",
  className,
  style,
}: {
  size?: CardSize;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative h-[7em] w-[5em] shrink-0 rounded-[0.42em] bg-[#fffdf6] p-[0.28em] shadow-[0_1px_0_#cfc3a8,0_6px_12px_-4px_rgb(0_0_0/0.6)]",
        className
      )}
      style={{
        fontSize: size === "fluid" ? undefined : SIZE_PX[size],
        ...style,
      }}
    >
      <div className="card-back grid size-full place-items-center rounded-[0.25em] shadow-[inset_0_0_0_0.1em_rgb(255_230_200/0.35)]">
        <span className="grid size-[1.7em] place-items-center rounded-full border-[0.08em] border-[#f3d79a]/70 bg-[#5a1212] text-[0.9em] text-[#f3d79a]">
          ♠{"︎"}
        </span>
      </div>
    </div>
  );
}
