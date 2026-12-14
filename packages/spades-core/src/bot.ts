import {
  type Card,
  type Rng,
  type Seat,
  type Suit,
  RANKS,
  SEATS,
  cardId,
  createDeck,
  partnerOf,
  rankValue,
  seatsOfTeam,
  shuffle,
  teamOf,
} from "./cards";
import {
  type Bid,
  type Play,
  type SpadesGame,
  beats,
  canBidBlindNil,
  currentWinnerIndex,
  legalPlaysFor,
  scoreTeam,
} from "./engine";

export type BotDifficulty = "easy" | "medium" | "hard";

const SIDE_SUITS: Suit[] = ["clubs", "diamonds", "hearts"];

function bySuit(hand: readonly Card[], suit: Suit) {
  return hand.filter((card) => card.suit === suit).sort((a, b) => rankValue(b.rank) - rankValue(a.rank));
}

/**
 * Rough number of tricks a hand should take on its own. Also used by the stats
 * to describe how strong each player's cards were.
 */
export function estimateTricks(hand: readonly Card[]) {
  let estimate = 0;
  const spades = bySuit(hand, "spades");
  const n = spades.length;
  const has = (rank: Card["rank"]) => spades.some((card) => card.rank === rank);

  if (has("A")) estimate += 1;
  if (has("K")) estimate += n >= 2 ? 0.9 : 0.4;
  if (has("Q")) estimate += n >= 3 ? 0.7 : 0.25;
  if (has("J")) estimate += n >= 4 ? 0.45 : 0.1;
  if (n > 4) estimate += (n - 4) * 0.85;

  let ruffChances = 0;
  for (const suit of SIDE_SUITS) {
    const cards = bySuit(hand, suit);
    const length = cards.length;
    const holds = (rank: Card["rank"]) => cards.some((card) => card.rank === rank);
    if (holds("A")) estimate += length <= 5 ? 0.95 : 0.65;
    if (holds("K")) estimate += length === 1 ? 0.15 : length <= 4 ? 0.75 : 0.45;
    if (holds("Q")) estimate += length >= 3 && length <= 4 ? 0.3 : 0.08;
    if (length === 0) ruffChances += 1;
    else if (length === 1) ruffChances += 0.6;
    else if (length === 2) ruffChances += 0.2;
  }

  // Small spades that aren't already counted as length can trump short suits.
  const lowSpades = spades.filter((card) => rankValue(card.rank) < 11).length;
  const spareForRuffs = Math.max(0, Math.min(lowSpades, 4) - Math.max(0, n - 4));
  estimate += Math.min(spareForRuffs, ruffChances) * 0.75;

  return estimate;
}

/** How likely a hand is to be forced to win a trick; lower is safer for nil. */
export function nilRisk(hand: readonly Card[]) {
  let risk = 0;
  for (const card of bySuit(hand, "spades")) {
    const value = rankValue(card.rank);
    if (value >= 12) risk += 1.2;
    else if (value >= 10) risk += 0.6;
    else if (value >= 8) risk += 0.25;
  }
  const spadeCount = hand.filter((card) => card.suit === "spades").length;
  if (spadeCount >= 4) risk += (spadeCount - 3) * 0.5;

  for (const suit of SIDE_SUITS) {
    const cards = bySuit(hand, suit);
    if (cards.length === 0) continue;
    const lowCount = cards.filter((card) => rankValue(card.rank) <= 6).length;
    for (const card of cards) {
      const value = rankValue(card.rank);
      if (value === 14) risk += 1;
      else if (value === 13) risk += lowCount >= 2 ? 0.35 : 0.7;
      else if (value === 12) risk += lowCount >= 2 ? 0.15 : 0.35;
    }
    if (lowCount === 0) risk += 0.3;
  }
  return risk;
}

const NIL_RISK_LIMIT: Record<BotDifficulty, number> = { easy: 1.6, medium: 1.0, hard: 0.85 };

export function chooseBid(game: SpadesGame, seat: Seat, difficulty: BotDifficulty, rng: Rng): Bid {
  const hand = game.hands[seat];
  const partnerBid = game.bids[partnerOf(seat)];
  const estimate = estimateTricks(hand);

  if (canBidBlindNil(game, seat) && !game.cardsSeen[seat] && difficulty === "hard") {
    const deficit = game.score[1 - teamOf(seat)] - game.score[teamOf(seat)];
    const partnerCanCover = partnerBid === null || partnerBid.tricks >= 3;
    if (deficit >= 200 && partnerCanCover && rng() < 0.5) {
      return { tricks: 0, blind: true };
    }
  }

  const partnerIsNil = partnerBid !== null && partnerBid.tricks === 0;
  if (game.rules.nilEnabled && !partnerIsNil && estimate < 1.6 && nilRisk(hand) <= NIL_RISK_LIMIT[difficulty]) {
    return { tricks: 0, blind: false };
  }

  // The estimate is deliberately conservative; real tables bid a little over it.
  let tricks = estimate + 0.45;
  // Covering a nil partner means taking extra tricks on purpose.
  if (partnerIsNil) tricks += 0.6;
  if (difficulty === "easy") tricks += (rng() - 0.5) * 2.2;
  tricks = Math.round(tricks);

  // Don't let the table's bids add up to an impossible total.
  const others = game.bids.reduce((sum, bid) => sum + (bid?.tricks ?? 0), 0);
  if (difficulty !== "easy" && others + tricks > 13) {
    tricks = Math.max(1, 13 - others);
  }
  return { tricks: Math.min(13, Math.max(1, tricks)), blind: false };
}

/** Everything a player legitimately knows when it's their turn to play. */
export type PlayView = {
  seat: Seat;
  hand: Card[];
  bids: Bid[];
  tricksBySeat: number[];
  currentTrick: Play[];
  /** Every card already played this hand, including the current trick. */
  played: Set<string>;
  spadesBroken: boolean;
  tricksDone: number;
  /** Seats known to be out of a suit because they failed to follow it. */
  voids: Set<Suit>[];
};

export function viewFor(game: SpadesGame, seat: Seat): PlayView {
  const played = new Set<string>();
  const voids: Set<Suit>[] = SEATS.map(() => new Set<Suit>());
  const record = (plays: readonly Play[]) => {
    const led = plays[0]?.card.suit;
    for (const play of plays) {
      played.add(play.card.id);
      if (led && play.card.suit !== led) voids[play.seat].add(led);
    }
  };
  game.tricks.forEach((trick) => record(trick.plays));
  record(game.currentTrick);
  return {
    seat,
    hand: game.hands[seat],
    bids: game.bids as Bid[],
    tricksBySeat: game.tricksBySeat,
    currentTrick: game.currentTrick,
    played,
    spadesBroken: game.spadesBroken,
    tricksDone: game.tricks.length,
    voids,
  };
}

function nilAlive(view: PlayView, seat: Seat) {
  return view.bids[seat].tricks === 0 && view.tricksBySeat[seat] === 0;
}

function teamNeed(view: PlayView, team: 0 | 1) {
  const seats = seatsOfTeam(team).filter((seat) => view.bids[seat].tricks > 0);
  const contract = seats.reduce<number>((sum, seat) => sum + view.bids[seat].tricks, 0);
  const won = seats.reduce<number>((sum, seat) => sum + view.tricksBySeat[seat], 0);
  return contract - won;
}

/** True when no unseen card of the same suit outranks this one. */
function isBoss(card: Card, view: PlayView) {
  const value = rankValue(card.rank);
  for (const rank of RANKS) {
    if (rankValue(rank) <= value) continue;
    const id = cardId(rank, card.suit);
    if (!view.played.has(id) && !view.hand.some((mine) => mine.id === id)) return false;
  }
  return true;
}

const lowest = (cards: Card[]) => cards.reduce((a, b) => (rankValue(b.rank) < rankValue(a.rank) ? b : a));
const highest = (cards: Card[]) => cards.reduce((a, b) => (rankValue(b.rank) > rankValue(a.rank) ? b : a));
/** Cheapest card overall, spending spades last. */
const cheapest = (cards: Card[]) => {
  const side = cards.filter((card) => card.suit !== "spades");
  return lowest(side.length > 0 ? side : cards);
};
/** Most dangerous card to keep: high side cards first, then high spades. */
const dumpCard = (cards: Card[]) => {
  const side = cards.filter((card) => card.suit !== "spades");
  return highest(side.length > 0 ? side : cards);
};

function shortestSuitLow(cards: Card[], hand: readonly Card[]) {
  const side = cards.filter((card) => card.suit !== "spades");
  const pool = side.length > 0 ? side : cards;
  const length = (suit: Suit) => hand.filter((card) => card.suit === suit).length;
  return pool.reduce((a, b) => {
    const diff = length(b.suit) - length(a.suit);
    if (diff !== 0) return diff < 0 ? b : a;
    return rankValue(b.rank) < rankValue(a.rank) ? b : a;
  });
}

/** Fast rule-based play used by medium bots, and by hard bots inside their lookahead. */
export function heuristicPlay(view: PlayView): Card {
  const legal = legalPlaysFor(view.hand, view.currentTrick, view.spadesBroken);
  if (legal.length === 1) return legal[0];

  const me = view.seat;
  const partner = partnerOf(me);
  const myTeam = teamOf(me);
  const oppTeam = (1 - myTeam) as 0 | 1;
  const trick = view.currentTrick;
  const iAmNil = nilAlive(view, me);
  const partnerNil = nilAlive(view, partner);
  const oppNils = SEATS.filter((seat) => teamOf(seat) === oppTeam && nilAlive(view, seat));
  const need = teamNeed(view, myTeam);
  const oppNeed = teamNeed(view, oppTeam);
  const remaining = 13 - view.tricksDone;
  // Keep winning while we still need tricks, or while the opponents can still be set.
  const wantTricks = !iAmNil && (need > 0 || (oppNeed > 0 && oppNeed <= remaining));

  // Leading.
  if (trick.length === 0) {
    if (iAmNil) return cheapest(legal);
    if (partnerNil) {
      const bosses = legal.filter((card) => isBoss(card, view) && card.suit !== "spades");
      return bosses.length > 0 ? highest(bosses) : dumpCard(legal);
    }
    if (oppNils.length > 0 && !wantTricks) return cheapest(legal);
    if (!wantTricks) return cheapest(legal);
    const bossSide = legal.filter((card) => card.suit !== "spades" && isBoss(card, view));
    if (bossSide.length > 0) return highest(bossSide);
    const bossSpade = legal.filter((card) => card.suit === "spades" && isBoss(card, view));
    if (bossSpade.length > 0 && need > 0) return bossSpade[0];
    return shortestSuitLow(legal, view.hand);
  }

  const led = trick[0].card.suit;
  const winnerIndex = currentWinnerIndex(trick);
  const winning = trick[winnerIndex];
  const playersAfterMe = 3 - trick.length;
  const winners = legal.filter((card) => beats(card, winning.card, led));
  const losers = legal.filter((card) => !beats(card, winning.card, led));

  if (iAmNil) {
    if (losers.length > 0) return highest(losers);
    return lowest(winners);
  }

  if (partnerNil) {
    const partnerPlayed = trick.some((play) => play.seat === partner);
    if (partnerPlayed && winning.seat === partner) {
      return winners.length > 0 ? lowest(winners) : dumpCard(legal);
    }
    if (!partnerPlayed) {
      // Set a high bar so partner can slide under it.
      return winners.length > 0 ? highest(winners) : dumpCard(legal);
    }
  }

  const oppNilWinning = oppNils.includes(winning.seat);
  if (oppNilWinning) {
    // Let the nil bidder keep the trick.
    return losers.length > 0 ? highest(losers) : lowest(winners);
  }

  if (!wantTricks) {
    if (losers.length > 0) return highest(losers);
    return lowest(winners);
  }

  const partnerWinning = winning.seat === partner;
  if (partnerWinning) {
    const safe = playersAfterMe === 0 || isBoss(winning.card, view) || (winning.card.suit === "spades" && led !== "spades");
    if (safe) return losers.length > 0 ? cheapest(losers) : lowest(winners);
  }

  if (winners.length === 0) return cheapest(legal);
  if (playersAfterMe === 0) return lowest(winners);

  const following = winners.filter((card) => card.suit === led);
  const bossFollowing = following.filter((card) => isBoss(card, view));
  if (bossFollowing.length > 0) return lowest(bossFollowing);
  if (trick.length === 1 && following.length > 0) {
    // Second hand low, unless we can't afford to give tricks away.
    return need > 2 ? highest(following) : (losers.length > 0 ? cheapest(losers) : lowest(following));
  }
  if (following.length > 0) return highest(following);
  // Void in the led suit: trump as cheaply as possible.
  return lowest(winners);
}

type SimState = {
  hands: Card[][];
  bids: Bid[];
  tricksBySeat: number[];
  currentTrick: Play[];
  turn: Seat;
  played: Set<string>;
  spadesBroken: boolean;
  tricksDone: number;
  voids: Set<Suit>[];
};

function sampleHiddenHands(view: PlayView, handSizes: number[], rng: Rng): Card[][] | null {
  const unseen = shuffle(
    createDeck().filter((card) => !view.played.has(card.id) && !view.hand.some((mine) => mine.id === card.id)),
    rng
  );
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const hands: Card[][] = [[], [], [], []];
    hands[view.seat] = [...view.hand];
    let ok = true;
    // Most constrained cards first keeps the greedy deal from dead-ending.
    const order = attempt === 0 ? unseen : shuffle(unseen, rng);
    for (const card of order) {
      const options = SEATS.filter(
        (seat) => seat !== view.seat && hands[seat].length < handSizes[seat] && !view.voids[seat].has(card.suit)
      );
      if (options.length === 0) {
        ok = false;
        break;
      }
      hands[options[Math.floor(rng() * options.length)]].push(card);
    }
    if (ok) return hands;
  }
  return null;
}

function rollout(state: SimState, myTeam: 0 | 1) {
  while (state.tricksDone < 13) {
    const seat = state.turn;
    const view: PlayView = {
      seat,
      hand: state.hands[seat],
      bids: state.bids,
      tricksBySeat: state.tricksBySeat,
      currentTrick: state.currentTrick,
      played: state.played,
      spadesBroken: state.spadesBroken,
      tricksDone: state.tricksDone,
      voids: state.voids,
    };
    simulatePlay(state, seat, heuristicPlay(view));
  }
  const ours = scoreTeam(myTeam, state.bids, state.tricksBySeat, 0, 0).total;
  const theirs = scoreTeam((1 - myTeam) as 0 | 1, state.bids, state.tricksBySeat, 0, 0).total;
  return ours - theirs;
}

function simulatePlay(state: SimState, seat: Seat, card: Card) {
  const led = state.currentTrick[0]?.card.suit;
  if (led && card.suit !== led) state.voids[seat].add(led);
  state.hands[seat] = state.hands[seat].filter((item) => item.id !== card.id);
  state.currentTrick = [...state.currentTrick, { seat, card }];
  state.played.add(card.id);
  if (state.currentTrick.length < 4) {
    state.turn = ((seat + 1) % 4) as Seat;
    return;
  }
  const winner = state.currentTrick[currentWinnerIndex(state.currentTrick)].seat;
  if (state.currentTrick.some((play) => play.card.suit === "spades")) state.spadesBroken = true;
  state.tricksBySeat = [...state.tricksBySeat];
  state.tricksBySeat[winner] += 1;
  state.currentTrick = [];
  state.tricksDone += 1;
  state.turn = winner;
}

const SAMPLES: Record<BotDifficulty, number> = { easy: 0, medium: 0, hard: 24 };

export function choosePlay(game: SpadesGame, seat: Seat, difficulty: BotDifficulty, rng: Rng): Card {
  const view = viewFor(game, seat);
  const legal = legalPlaysFor(view.hand, view.currentTrick, view.spadesBroken);
  if (legal.length === 1) return legal[0];
  if (difficulty === "easy" && rng() < 0.35) return legal[Math.floor(rng() * legal.length)];
  if (SAMPLES[difficulty] === 0) return heuristicPlay(view);

  const handSizes = SEATS.map((other) => game.hands[other].length);
  const totals = new Map<string, number>();
  legal.forEach((card) => totals.set(card.id, 0));
  let samples = 0;
  for (let index = 0; index < SAMPLES[difficulty]; index += 1) {
    const hands = sampleHiddenHands(view, handSizes, rng);
    if (!hands) continue;
    samples += 1;
    for (const card of legal) {
      const state: SimState = {
        hands: hands.map((hand) => [...hand]),
        bids: view.bids,
        tricksBySeat: [...view.tricksBySeat],
        currentTrick: [...view.currentTrick],
        turn: seat,
        played: new Set(view.played),
        spadesBroken: view.spadesBroken,
        tricksDone: view.tricksDone,
        voids: view.voids.map((voids) => new Set(voids)),
      };
      simulatePlay(state, seat, card);
      totals.set(card.id, (totals.get(card.id) ?? 0) + rollout(state, teamOf(seat)));
    }
  }
  if (samples === 0) return heuristicPlay(view);

  // Prefer the heuristic's pick on ties so play stays natural-looking.
  const fallback = heuristicPlay(view);
  return legal.reduce((best, card) => {
    const diff = (totals.get(card.id) ?? 0) - (totals.get(best.id) ?? 0);
    return diff > 0.5 ? card : best;
  }, fallback);
}
