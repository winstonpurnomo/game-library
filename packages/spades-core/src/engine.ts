import {
  type Card,
  type Rng,
  type Seat,
  type TeamId,
  SEATS,
  createDeck,
  nextSeat,
  rankValue,
  seatsOfTeam,
  shuffle,
  sortHand,
  teamOf,
} from "./cards";

export type SpadesRules = {
  targetScore: number;
  nilEnabled: boolean;
  blindNilEnabled: boolean;
};

export const DEFAULT_RULES: SpadesRules = {
  targetScore: 500,
  nilEnabled: true,
  blindNilEnabled: false,
};

export const NIL_VALUE = 100;
export const BLIND_NIL_VALUE = 200;
/** Blind nil is only offered to a team trailing by at least this much. */
export const BLIND_NIL_DEFICIT = 100;
/** A team this far below zero loses outright. */
export const MERCY_SCORE = -200;

/** Every bag is worth a point, but each 10 accumulated bags costs 100. */
export const BAG_LIMIT = 10;
export const BAG_PENALTY = 100;

/** `bid: 0` is nil; `blind` marks a blind nil. */
export type Bid = { tricks: number; blind: boolean };

export function isNil(bid: Bid | null | undefined) {
  return bid !== null && bid !== undefined && bid.tricks === 0;
}

export type Play = { seat: Seat; card: Card };

export type TrickRecord = {
  index: number;
  leader: Seat;
  plays: Play[];
  winner: Seat;
  /** Whether spades had been broken before this trick was led. */
  spadesBrokenBefore: boolean;
};

export type NilOutcome = {
  seat: Seat;
  blind: boolean;
  tricks: number;
  made: boolean;
  points: number;
};

export type TeamHandResult = {
  team: TeamId;
  /** Sum of the non-nil bids. */
  contract: number;
  /** Tricks won by the non-nil bidders; a nil bidder's tricks never count toward the contract. */
  tricksTowardContract: number;
  /** null when both partners bid nil, so there was no contract to make. */
  made: boolean | null;
  contractPoints: number;
  overtricks: number;
  /** Overtricks plus every trick taken by a failed nil. */
  bagsTaken: number;
  bagPoints: number;
  bagPenaltyPoints: number;
  bagPenaltiesHit: number;
  nils: NilOutcome[];
  nilPoints: number;
  total: number;
  scoreBefore: number;
  scoreAfter: number;
  bagsBefore: number;
  bagsAfter: number;
};

export type HandRecord = {
  handNumber: number;
  dealer: Seat;
  dealt: Card[][];
  bids: Bid[];
  /** Seats in the order they bid. */
  bidOrder: Seat[];
  tricks: TrickRecord[];
  tricksBySeat: number[];
  teams: [TeamHandResult, TeamHandResult];
};

export type Phase = "bidding" | "playing" | "hand-over" | "game-over";

export type SpadesGame = {
  rules: SpadesRules;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  turn: Seat;
  hands: Card[][];
  dealt: Card[][];
  /** Blind nil hides a player's cards until they decide; false means they have not looked yet. */
  cardsSeen: boolean[];
  bids: (Bid | null)[];
  bidOrder: Seat[];
  currentTrick: Play[];
  trickLeader: Seat;
  tricks: TrickRecord[];
  tricksBySeat: number[];
  spadesBroken: boolean;
  score: [number, number];
  bags: [number, number];
  history: HandRecord[];
  winner: TeamId | null;
};

export class RuleError extends Error {}

function fail(message: string): never {
  throw new RuleError(message);
}

export function createGame(rules: SpadesRules, dealer: Seat, rng: Rng): SpadesGame {
  const game: SpadesGame = {
    rules,
    phase: "bidding",
    handNumber: 0,
    dealer,
    turn: nextSeat(dealer),
    hands: [[], [], [], []],
    dealt: [[], [], [], []],
    cardsSeen: [true, true, true, true],
    bids: [null, null, null, null],
    bidOrder: [],
    currentTrick: [],
    trickLeader: nextSeat(dealer),
    tricks: [],
    tricksBySeat: [0, 0, 0, 0],
    spadesBroken: false,
    score: [0, 0],
    bags: [0, 0],
    history: [],
    winner: null,
  };
  dealHand(game, dealer, rng);
  return game;
}

export function canBidBlindNil(game: SpadesGame, seat: Seat) {
  if (!game.rules.nilEnabled || !game.rules.blindNilEnabled) {
    return false;
  }
  const team = teamOf(seat);
  const other = (1 - team) as TeamId;
  return game.score[other] - game.score[team] >= BLIND_NIL_DEFICIT;
}

function dealHand(game: SpadesGame, dealer: Seat, rng: Rng) {
  const deck = shuffle(createDeck(), rng);
  game.handNumber += 1;
  game.dealer = dealer;
  game.hands = SEATS.map((seat) => sortHand(deck.slice(seat * 13, seat * 13 + 13)));
  game.dealt = game.hands.map((hand) => [...hand]);
  game.cardsSeen = SEATS.map((seat) => !canBidBlindNil(game, seat));
  game.bids = [null, null, null, null];
  game.bidOrder = [];
  game.currentTrick = [];
  game.tricks = [];
  game.tricksBySeat = [0, 0, 0, 0];
  game.spadesBroken = false;
  game.turn = nextSeat(dealer);
  game.trickLeader = nextSeat(dealer);
  game.phase = "bidding";
}

export function startNextHand(game: SpadesGame, rng: Rng) {
  if (game.phase !== "hand-over") {
    fail("The hand is not over yet.");
  }
  dealHand(game, nextSeat(game.dealer), rng);
}

export function revealCards(game: SpadesGame, seat: Seat) {
  game.cardsSeen[seat] = true;
}

export function placeBid(game: SpadesGame, seat: Seat, bid: Bid) {
  if (game.phase !== "bidding") fail("It is not time to bid.");
  if (game.turn !== seat) fail("It is not your turn to bid.");
  if (!Number.isInteger(bid.tricks) || bid.tricks < 0 || bid.tricks > 13) {
    fail("Bids are 0 to 13 tricks.");
  }
  if (bid.tricks === 0 && !game.rules.nilEnabled) fail("Nil is turned off at this table.");
  if (bid.blind) {
    if (bid.tricks !== 0) fail("Only nil can be bid blind.");
    if (game.cardsSeen[seat]) fail("Blind nil has to be bid before looking at your cards.");
    if (!canBidBlindNil(game, seat)) fail("Blind nil is only allowed when your team is down 100 or more.");
  }

  game.bids[seat] = { tricks: bid.tricks, blind: bid.blind };
  game.bidOrder.push(seat);
  // A blind nil bidder picks up their cards once the bid is in.
  game.cardsSeen[seat] = true;

  if (game.bidOrder.length === 4) {
    game.phase = "playing";
    game.turn = game.trickLeader;
  } else {
    game.turn = nextSeat(seat);
  }
}

export function ledSuit(trick: readonly Play[]) {
  return trick[0]?.card.suit ?? null;
}

export function legalPlays(game: SpadesGame, seat: Seat): Card[] {
  if (game.phase !== "playing" || game.turn !== seat) {
    return [];
  }
  return legalPlaysFor(game.hands[seat], game.currentTrick, game.spadesBroken);
}

/** Follow suit if you can; spades can't be led until broken unless you hold nothing else. */
export function legalPlaysFor(hand: readonly Card[], trick: readonly Play[], spadesBroken: boolean): Card[] {
  const led = ledSuit(trick);
  if (led) {
    const following = hand.filter((card) => card.suit === led);
    return following.length > 0 ? [...following] : [...hand];
  }
  if (spadesBroken) {
    return [...hand];
  }
  const nonSpades = hand.filter((card) => card.suit !== "spades");
  return nonSpades.length > 0 ? nonSpades : [...hand];
}

/** Index into `plays` of the card currently taking the trick. */
export function currentWinnerIndex(plays: readonly Play[]) {
  if (plays.length === 0) {
    return -1;
  }
  const led = plays[0].card.suit;
  let best = 0;
  for (let index = 1; index < plays.length; index += 1) {
    if (beats(plays[index].card, plays[best].card, led)) {
      best = index;
    }
  }
  return best;
}

export function beats(challenger: Card, holder: Card, led: Card["suit"]) {
  if (challenger.suit === holder.suit) {
    return rankValue(challenger.rank) > rankValue(holder.rank);
  }
  if (challenger.suit === "spades") {
    return true;
  }
  if (holder.suit === "spades") {
    return false;
  }
  return challenger.suit === led && holder.suit !== led;
}

export function playCard(game: SpadesGame, seat: Seat, cardId: string) {
  if (game.phase !== "playing") fail("It is not time to play.");
  if (game.turn !== seat) fail("It is not your turn.");
  const legal = legalPlays(game, seat);
  const card = legal.find((item) => item.id === cardId);
  if (!card) {
    const inHand = game.hands[seat].some((item) => item.id === cardId);
    fail(inHand ? "You have to follow suit, and spades can't be led until they're broken." : "That card isn't in your hand.");
  }

  game.hands[seat] = game.hands[seat].filter((item) => item.id !== cardId);
  game.currentTrick.push({ seat, card });

  if (game.currentTrick.length < 4) {
    game.turn = nextSeat(seat);
    return;
  }

  const winner = game.currentTrick[currentWinnerIndex(game.currentTrick)].seat;
  game.tricks.push({
    index: game.tricks.length,
    leader: game.trickLeader,
    plays: game.currentTrick,
    winner,
    spadesBrokenBefore: game.spadesBroken,
  });
  if (game.currentTrick.some((play) => play.card.suit === "spades")) {
    game.spadesBroken = true;
  }
  game.tricksBySeat[winner] += 1;
  game.currentTrick = [];
  game.trickLeader = winner;
  game.turn = winner;

  if (game.tricks.length === 13) {
    finishHand(game);
  }
}

export function scoreTeam(
  team: TeamId,
  bids: readonly Bid[],
  tricksBySeat: readonly number[],
  scoreBefore: number,
  bagsBefore: number
): TeamHandResult {
  const seats = seatsOfTeam(team);
  const contractSeats = seats.filter((seat) => bids[seat].tricks > 0);
  const contract = contractSeats.reduce<number>((sum, seat) => sum + bids[seat].tricks, 0);
  const tricksTowardContract = contractSeats.reduce<number>((sum, seat) => sum + tricksBySeat[seat], 0);

  let made: boolean | null = null;
  let contractPoints = 0;
  let overtricks = 0;
  if (contract > 0) {
    made = tricksTowardContract >= contract;
    contractPoints = made ? contract * 10 : -contract * 10;
    overtricks = made ? tricksTowardContract - contract : 0;
  }

  const nils: NilOutcome[] = seats
    .filter((seat) => bids[seat].tricks === 0)
    .map((seat) => {
      const value = bids[seat].blind ? BLIND_NIL_VALUE : NIL_VALUE;
      const madeNil = tricksBySeat[seat] === 0;
      return {
        seat,
        blind: bids[seat].blind,
        tricks: tricksBySeat[seat],
        made: madeNil,
        points: madeNil ? value : -value,
      };
    });
  const nilPoints = nils.reduce((sum, nil) => sum + nil.points, 0);
  const failedNilTricks = nils.reduce((sum, nil) => sum + (nil.made ? 0 : nil.tricks), 0);

  const bagsTaken = overtricks + failedNilTricks;
  const bagPoints = bagsTaken;
  let bagsAfter = bagsBefore + bagsTaken;
  let bagPenaltiesHit = 0;
  while (bagsAfter >= BAG_LIMIT) {
    bagsAfter -= BAG_LIMIT;
    bagPenaltiesHit += 1;
  }
  const bagPenaltyPoints = bagPenaltiesHit * BAG_PENALTY;

  const total = contractPoints + bagPoints + nilPoints - bagPenaltyPoints;
  return {
    team,
    contract,
    tricksTowardContract,
    made,
    contractPoints,
    overtricks,
    bagsTaken,
    bagPoints,
    bagPenaltyPoints,
    bagPenaltiesHit,
    nils,
    nilPoints,
    total,
    scoreBefore,
    scoreAfter: scoreBefore + total,
    bagsBefore,
    bagsAfter,
  };
}

function finishHand(game: SpadesGame) {
  const bids = game.bids as Bid[];
  const teams = ([0, 1] as const).map((team) =>
    scoreTeam(team, bids, game.tricksBySeat, game.score[team], game.bags[team])
  ) as [TeamHandResult, TeamHandResult];

  game.history.push({
    handNumber: game.handNumber,
    dealer: game.dealer,
    dealt: game.dealt,
    bids,
    bidOrder: [...game.bidOrder],
    tricks: game.tricks,
    tricksBySeat: [...game.tricksBySeat],
    teams,
  });
  game.score = [teams[0].scoreAfter, teams[1].scoreAfter];
  game.bags = [teams[0].bagsAfter, teams[1].bagsAfter];
  game.winner = decideWinner(game.score, game.rules.targetScore);
  game.phase = game.winner === null ? "hand-over" : "game-over";
}

/** First to the target wins; if both cross it, the higher score wins, and ties play on. */
export function decideWinner(score: readonly [number, number], target: number): TeamId | null {
  const [a, b] = score;
  if (a <= MERCY_SCORE && b > MERCY_SCORE) return 1;
  if (b <= MERCY_SCORE && a > MERCY_SCORE) return 0;
  if (a < target && b < target) return null;
  if (a === b) return null;
  return a > b ? 0 : 1;
}
