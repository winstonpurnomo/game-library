import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  type CardRank,
  type CardSize,
  type CardSuit,
  PlayingCard,
  SUIT_GLYPH,
  isRedSuit,
} from "@/components/ui/playing-card";
import { cn } from "@/lib/utils";

/** Shared felt-table pieces for trick-taking games (Euchre, Spades). */

export type TableCardData = {
  id: string;
  suit: CardSuit;
  rank: CardRank;
};

/** A finished trick on its way to the winner's seat. */
export type SweptTrick = {
  handNumber: number;
  trickIndex: number;
  winnerSeat: number;
  winnerName: string;
  cards: {
    seatIndex: number;
    card: TableCardData;
  }[];
};

export function TableCard({
  card,
  size = "sm",
  className,
  style,
}: {
  card: TableCardData;
  size?: CardSize;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <PlayingCard
      rank={card.rank}
      suit={card.suit}
      size={size}
      className={className}
      style={style}
    />
  );
}

/** Stable small tilt per card so tricks look tossed rather than aligned. */
export function cardTilt(cardId: string) {
  let hash = 0;
  for (let index = 0; index < cardId.length; index += 1) {
    hash = (hash * 31 + cardId.charCodeAt(index)) % 997;
  }
  return (hash % 15) - 7;
}

export function getAbsoluteSeat(anchorSeat: number, relativeSeat: number) {
  return (anchorSeat + relativeSeat) % 4;
}

export function getRelativeSeat(anchorSeat: number, seatIndex: number) {
  return (seatIndex - anchorSeat + 4) % 4;
}

/**
 * Opponents and partner sit around the felt. Your own plate lives in the
 * felt's bottom dock instead, next to the turn prompt and chip tray.
 * On phones the side seats are slim tiles level with the trick, so the
 * played cards fit between them.
 */
export function seatPositionClass(relativeSeat: number) {
  if (relativeSeat === 2) {
    return "left-1/2 top-2 -translate-x-1/2 max-sm:max-w-[62%] sm:top-3";
  }
  const edge = relativeSeat === 1 ? "left-1.5 sm:left-4" : "right-1.5 sm:right-4";
  return `${edge} top-[calc(50%-2.5rem)] -translate-y-1/2 sm:top-1/2`;
}

/** Where each seat's card lands in the middle of the felt, and where it is tossed from. */
export const TRICK_SLOT: Record<
  number,
  { x: string; y: string; tossX: string; tossY: string }
> = {
  0: { x: "0px", y: "2.6em", tossX: "0px", tossY: "9em" },
  1: { x: "-3.4em", y: "0px", tossX: "-10em", tossY: "0px" },
  2: { x: "0px", y: "-2.6em", tossX: "0px", tossY: "-9em" },
  3: { x: "3.4em", y: "0px", tossX: "10em", tossY: "0px" },
};

export function TrickSlotCard({
  card,
  relativeSeat,
  animate,
}: {
  card: TableCardData;
  relativeSeat: number;
  animate: boolean;
}) {
  const slot = TRICK_SLOT[relativeSeat];
  const tilt = cardTilt(card.id);
  return (
    <div
      className="absolute top-1/2 left-1/2"
      style={{
        transform: `translate(-50%, -50%) translate(${slot.x}, ${slot.y}) rotate(${tilt}deg)`,
      }}
    >
      <TableCard
        card={card}
        size="fluid"
        className={animate ? "toss-in" : undefined}
        style={
          {
            "--toss-x": slot.tossX,
            "--toss-y": slot.tossY,
            "--toss-r": `${-tilt * 3}deg`,
          } as CSSProperties
        }
      />
    </div>
  );
}

const SWEEP_EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const SWEEP_EASE_IN_OUT = "cubic-bezier(0.65, 0, 0.25, 1)";
const SWEEP_OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";
/** Upper bound for the whole sequence; the parent uses it as a safety net. */
export const TRICK_SWEEP_TOTAL_MS = 1900;

function slotTransform(relativeSeat: number, tilt: number, extra = "") {
  const slot = TRICK_SLOT[relativeSeat];
  return `translate(-50%, -50%) translate(${slot.x}, ${slot.y}) ${extra} rotate(${tilt}deg)`;
}

/**
 * The finished trick, played out in beats: the last card lands, the winning
 * card lifts and glows while the others dim, the losers slide under the
 * winner, then the stack is swept to the winner's nameplate, which bumps as
 * it "catches" the cards.
 */
export function TrickSweep({
  trick,
  anchorSeat,
  onDone,
}: {
  trick: SweptTrick;
  anchorSeat: number;
  onDone: () => void;
}) {
  const relativeOf = (seatIndex: number) => getRelativeSeat(anchorSeat, seatIndex);
  const stackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const labelRef = useRef<HTMLParagraphElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const winnerRel = relativeOf(trick.winnerSeat);
  const winnerIndex = trick.cards.findIndex((play) => play.seatIndex === trick.winnerSeat);
  const winnerTilt = cardTilt(trick.cards[winnerIndex]?.card.id ?? "");

  useLayoutEffect(() => {
    const stack = stackRef.current;
    const label = labelRef.current;
    if (!stack || !label) {
      return;
    }
    const running: Animation[] = [];
    let cancelled = false;
    const track = (animation: Animation) => {
      running.push(animation);
      return animation;
    };
    const wait = (ms: number) =>
      new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const run = async () => {
      if (reduceMotion) {
        label.style.opacity = "1";
        await wait(900);
        if (!cancelled) onDoneRef.current();
        return;
      }

      const wrappers = cardRefs.current;
      const lastIndex = trick.cards.length - 1;

      // Beat 1: the final card lands from its player's side.
      const last = wrappers[lastIndex]?.firstElementChild as HTMLElement | null;
      if (last) {
        const rel = relativeOf(trick.cards[lastIndex].seatIndex);
        const slot = TRICK_SLOT[rel];
        const tilt = cardTilt(trick.cards[lastIndex].card.id);
        await track(
          last.animate(
            [
              { transform: `translate(${slot.tossX}, ${slot.tossY}) rotate(${-tilt * 3}deg) scale(1.08)`, opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
            { duration: 300, easing: SWEEP_EASE_OUT, fill: "backwards" }
          )
        ).finished;
      }
      if (cancelled) return;

      // Beat 2: spotlight the winning card, dim the rest, announce the winner.
      wrappers.forEach((wrapper, index) => {
        const inner = wrapper?.firstElementChild as HTMLElement | null;
        if (!inner) return;
        if (index === winnerIndex) {
          track(
            inner.animate(
              [
                { transform: "none", filter: "drop-shadow(0 0 0 rgb(246 220 142 / 0))" },
                { transform: "translateY(-0.35em) scale(1.12)", filter: "drop-shadow(0 0 14px rgb(246 220 142 / 0.9))" },
              ],
              { duration: 320, easing: SWEEP_OVERSHOOT, fill: "forwards" }
            )
          );
        } else {
          track(
            inner.animate([{ filter: "brightness(1)" }, { filter: "brightness(0.72) saturate(0.8)" }], {
              duration: 320,
              easing: "ease-out",
              fill: "forwards",
            })
          );
        }
      });
      track(
        label.animate(
          [
            { opacity: 0, transform: "translate(-50%, -50%) scale(0.6)" },
            { opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
          ],
          { duration: 360, delay: 80, easing: SWEEP_OVERSHOOT, fill: "forwards" }
        )
      );
      await wait(620);
      if (cancelled) return;

      // Beat 3: the losing cards slide under the winner into a tidy pile.
      track(
        label.animate(
          [
            { opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
            { opacity: 0, transform: "translate(-50%, -80%) scale(0.92)" },
          ],
          { duration: 220, easing: "ease-in", fill: "forwards" }
        )
      );
      let pileOffset = 0;
      const gathers = wrappers.map((wrapper, index) => {
        if (!wrapper || index === winnerIndex) return null;
        pileOffset += 1;
        const rel = relativeOf(trick.cards[index].seatIndex);
        const tilt = cardTilt(trick.cards[index].card.id);
        const nudge = `translate(${pileOffset * 0.12}em, ${pileOffset * 0.1}em)`;
        return track(
          wrapper.animate(
            [
              { transform: slotTransform(rel, tilt) },
              { transform: slotTransform(winnerRel, winnerTilt + pileOffset * 4 - 6, nudge) },
            ],
            { duration: 320, delay: pileOffset * 45, easing: SWEEP_EASE_IN_OUT, fill: "forwards" }
          )
        ).finished;
      });
      await Promise.all(gathers.filter(Boolean));
      if (cancelled) return;
      await wait(60);
      if (cancelled) return;

      // Beat 4: sweep the pile to the winner's nameplate.
      const plate = stack
        .closest(".felt")
        ?.querySelector<HTMLElement>(`[data-seat-plate="${winnerRel}"]`);
      const pileCard = wrappers[winnerIndex];
      let dx = 0;
      let dy = 0;
      if (plate && pileCard) {
        const from = pileCard.getBoundingClientRect();
        const to = plate.getBoundingClientRect();
        dx = to.left + to.width / 2 - (from.left + from.width / 2);
        dy = to.top + to.height / 2 - (from.top + from.height / 2);
      }
      const spin = winnerRel === 1 ? -18 : winnerRel === 3 ? 18 : winnerRel === 2 ? 8 : -8;
      await track(
        stack.animate(
          [
            { transform: "translate(0, 0) rotate(0deg) scale(1)", opacity: 1, offset: 0 },
            { transform: `translate(${dx * 0.12}px, ${dy * 0.12 - 6}px) rotate(${spin * 0.2}deg) scale(1.04)`, opacity: 1, offset: 0.18 },
            { transform: `translate(${dx * 0.85}px, ${dy * 0.85}px) rotate(${spin * 0.85}deg) scale(0.55)`, opacity: 1, offset: 0.8 },
            { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) scale(0.4)`, opacity: 0, offset: 1 },
          ],
          { duration: 480, easing: SWEEP_EASE_IN_OUT, fill: "forwards" }
        )
      ).finished;
      if (cancelled) return;

      // Beat 5: the nameplate catches the trick.
      plate?.animate(
        [
          { transform: "scale(1)", filter: "brightness(1)" },
          { transform: "scale(1.08)", filter: "brightness(1.35)", offset: 0.35 },
          { transform: "scale(1)", filter: "brightness(1)" },
        ],
        { duration: 380, easing: SWEEP_EASE_OUT }
      );
      onDoneRef.current();
    };

    void run().catch(() => {
      // Animations are cancelled on unmount; nothing to do.
    });

    return () => {
      cancelled = true;
      running.forEach((animation) => animation.cancel());
    };
  }, [trick, anchorSeat]);

  return (
    <div ref={stackRef} className="pointer-events-none absolute inset-0 z-20">
      {trick.cards.map((play, index) => {
        const rel = relativeOf(play.seatIndex);
        return (
          <div
            key={`${trick.handNumber}-${trick.trickIndex}-${play.seatIndex}-${play.card.id}`}
            ref={(node) => {
              cardRefs.current[index] = node;
            }}
            className="absolute top-1/2 left-1/2"
            style={{
              transform: slotTransform(rel, cardTilt(play.card.id)),
              zIndex: index === winnerIndex ? 10 : index,
            }}
          >
            <div>
              <TableCard card={play.card} size="fluid" />
            </div>
          </div>
        );
      })}
      <p
        ref={labelRef}
        className="brass absolute top-[-1.6em] left-1/2 z-30 w-max rounded-full px-3 py-1 text-xs font-extrabold tracking-wide opacity-0"
        style={{ transform: "translate(-50%, -50%)" }}
      >
        {trick.winnerName} takes it
      </p>
    </div>
  );
}

export function trickCaptureTargetClass(relativeSeat: number) {
  if (relativeSeat === 0) {
    return "translate-y-40 scale-50 opacity-0";
  }
  if (relativeSeat === 1) {
    return "-translate-x-56 scale-50 opacity-0";
  }
  if (relativeSeat === 2) {
    return "-translate-y-40 scale-50 opacity-0";
  }
  return "translate-x-56 scale-50 opacity-0";
}

/** Ivory poker chip used as the dealer button. */
export function DealerChip() {
  return (
    <span
      title="Dealer"
      className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f6ecd5] font-[Fraunces] text-xs font-black text-[#7d1d1b] shadow-[inset_0_0_0_3px_#f6ecd5,inset_0_0_0_5px_#7d1d1b,0_2px_0_#a98d5d,0_4px_6px_rgb(0_0_0/0.5)]"
      style={{
        backgroundImage:
          "repeating-conic-gradient(#7d1d1b 0 12deg, transparent 12deg 45deg)",
      }}
    >
      <span className="grid size-[18px] place-items-center rounded-full bg-[#f6ecd5]">
        D
      </span>
    </span>
  );
}

export function SuitMark({ suit, className }: { suit: CardSuit; className?: string }) {
  return (
    <span
      className={className}
      style={{ color: isRedSuit(suit) ? "#b3261e" : "#17171d" }}
    >
      {SUIT_GLYPH[suit]}
    </span>
  );
}


/** Clay poker chip button. */
export function CasinoChip({
  tone = "ivory",
  selected,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "ivory" | "black";
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      data-tone={tone}
      data-selected={selected ? "" : undefined}
      className={cn("casino-chip", className)}
      {...props}
    >
      <span className="relative z-10 leading-none">{children}</span>
    </button>
  );
}

/** The betting area printed on the felt: where your decision chips sit. */
export function ChipTray({
  title,
  aside,
  detail,
  children,
  className,
}: {
  title: ReactNode;
  aside?: ReactNode;
  detail?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "chip-tray tray-in mx-auto grid w-full max-w-[27rem] gap-2 rounded-2xl px-2.5 py-2.5 sm:px-4 sm:py-3",
        className
      )}
    >
      <div className="flex items-baseline justify-between gap-3 px-0.5">
        <h2 className="font-[Fraunces] text-lg leading-none font-black text-[#f6dc8e] [text-shadow:0_1px_0_rgb(0_0_0/0.6)]">
          {title}
        </h2>
        {aside ? (
          <span className="text-[11px] font-extrabold tracking-wider text-[#f4dcae]/80 uppercase tabular-nums">
            {aside}
          </span>
        ) : null}
      </div>
      {detail ? <p className="-mt-1 px-0.5 text-xs text-[#f4dcae]/75 italic">{detail}</p> : null}
      {children}
    </section>
  );
}

/** One-line turn prompt that sits in the felt's bottom dock. */
export function TurnPill({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <p
      aria-live="polite"
      className={cn(
        "min-w-0 rounded-full px-3 py-1.5 text-center font-[Fraunces] text-sm leading-tight font-black sm:text-base",
        "bg-[#0d0704]/70 shadow-[inset_0_1px_3px_rgb(0_0_0/0.7),0_1px_0_rgb(255_220_170/0.12)] ring-1 ring-[#c9a25a]/30",
        active
          ? "text-[#f6dc8e] [text-shadow:0_0_12px_rgb(246_220_142/0.55)]"
          : "font-bold text-[#f4dcae]/75 italic"
      )}
    >
      {children}
    </p>
  );
}

/** Gold lettering printed on the baize, like a casino table layout. */
export function FeltPrint({ top, bottom }: { top: string; bottom: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      aria-hidden
      viewBox="0 0 300 300"
      className="pointer-events-none absolute top-1/2 left-1/2 size-[23em] -translate-x-1/2 -translate-y-1/2 select-none"
    >
      <defs>
        <path id={`${id}-top`} d="M 34 150 A 116 116 0 0 1 266 150" />
        <path id={`${id}-bottom`} d="M 28 150 A 122 122 0 0 0 272 150" />
      </defs>
      <g fill="#f6dc8e" fillOpacity="0.2" fontFamily="Fraunces, serif" fontWeight="700" letterSpacing="3.5">
        <text fontSize="14">
          <textPath href={`#${id}-top`} startOffset="50%" textAnchor="middle">
            {top}
          </textPath>
        </text>
        <text fontSize="11">
          <textPath href={`#${id}-bottom`} startOffset="50%" textAnchor="middle">
            {bottom}
          </textPath>
        </text>
      </g>
      <circle cx="150" cy="150" r="98" fill="none" stroke="#f6dc8e" strokeOpacity="0.12" strokeWidth="1" />
      <circle cx="150" cy="150" r="94" fill="none" stroke="#f6dc8e" strokeOpacity="0.08" strokeWidth="0.75" strokeDasharray="2 4" />
    </svg>
  );
}

/**
 * Fanned cards overlap heavily on a phone, so a touch first lifts the card
 * and a second touch plays it. Mouse and keyboard play on the first click.
 */
export function useTapToPlay(resetKey: string) {
  const [armed, setArmed] = useState<{ id: string; key: string } | null>(null);
  const coarseRef = useRef(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    coarseRef.current = query.matches;
    const update = () => {
      coarseRef.current = query.matches;
    };
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const armedId = armed && armed.key === resetKey ? armed.id : null;
  const tap = (cardId: string, play: () => void) => {
    if (coarseRef.current && armedId !== cardId) {
      setArmed({ id: cardId, key: resetKey });
      return;
    }
    setArmed(null);
    play();
  };
  return { armedId, tap };
}
