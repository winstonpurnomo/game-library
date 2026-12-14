export type Suit = "clubs" | "diamonds" | "hearts" | "spades";
export type Rank =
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

/** A card's id is stable (`"Q-hearts"`), so logs and stats can refer to cards by id. */
export type Card = {
  id: string;
  suit: Suit;
  rank: Rank;
};

export type Seat = 0 | 1 | 2 | 3;
export type TeamId = 0 | 1;

/** Returns a float in [0, 1). Injected so games and bots can be replayed in tests. */
export type Rng = () => number;

export const SUITS: readonly Suit[] = ["clubs", "diamonds", "hearts", "spades"];
export const RANKS: readonly Rank[] = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
];
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

const RANK_VALUE: Record<Rank, number> = Object.fromEntries(
  RANKS.map((rank, index) => [rank, index + 2])
) as Record<Rank, number>;

/** 2 through 14 (ace high). */
export function rankValue(rank: Rank) {
  return RANK_VALUE[rank];
}

export function cardId(rank: Rank, suit: Suit) {
  return `${rank}-${suit}`;
}

export function makeCard(rank: Rank, suit: Suit): Card {
  return { id: cardId(rank, suit), suit, rank };
}

export function createDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => makeCard(rank, suit)));
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export function teamOf(seat: Seat): TeamId {
  return (seat % 2) as TeamId;
}

export function partnerOf(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

export function nextSeat(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

export function seatsOfTeam(team: TeamId): [Seat, Seat] {
  return team === 0 ? [0, 2] : [1, 3];
}

/** Display order within a hand: suits grouped, spades last, high to low. */
export function sortHand(cards: readonly Card[]): Card[] {
  const suitOrder: Record<Suit, number> = { clubs: 0, diamonds: 1, hearts: 2, spades: 3 };
  return [...cards].sort(
    (a, b) => suitOrder[a.suit] - suitOrder[b.suit] || rankValue(b.rank) - rankValue(a.rank)
  );
}

/** Small deterministic PRNG for tests and simulations. */
export function seededRng(seed: number): Rng {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
