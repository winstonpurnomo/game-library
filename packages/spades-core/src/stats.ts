import { type Seat, type TeamId, SEATS, partnerOf, seatsOfTeam, teamOf } from "./cards";
import { estimateTricks } from "./bot";
import { BAG_PENALTY, type HandRecord, beats, currentWinnerIndex } from "./engine";

export type PlayerStats = {
  seat: Seat;
  name: string;
  team: TeamId;
  hands: number;

  /** ±10 × own bid depending on whether the team made its contract. */
  regularPoints: number;
  nilPoints: number;
  /** +1 per bag this player is responsible for. */
  bagPoints: number;
  /** Share of 100-point bag penalties, split by who piled up the bags. */
  bagPenaltyPoints: number;
  /** regular + nil + bags - penalties. Teammates' totals add up to the team score. */
  totalPoints: number;

  /** Hands where this player bid a number (not nil). */
  numberBids: number;
  exactBids: number;
  overbids: number;
  underbids: number;
  averageBid: number;
  /** Mean |tricks - bid| on number bids. */
  averageMiss: number;
  /** Mean (tricks - bid): positive means sandbagging, negative means overbidding. */
  bidBias: number;

  bagsResponsible: number;
  /** Fraction of the team's bags this player caused. */
  bagShare: number;

  nilAttempts: number;
  nilMade: number;
  blindNilAttempts: number;
  blindNilMade: number;

  /** Hands where partner bid nil and this player covered. */
  coverHands: number;
  coverMade: number;
  /** Tricks where partner's nil was winning and this player took it over. */
  rescues: number;

  /** Tricks played while the team's contract was on the line. */
  clutchChances: number;
  clutchWins: number;
  /** Tricks that brought the team's contract exactly to the line. */
  contractClinchers: number;

  tricksWon: number;
  /** Tricks won by trumping a side suit. */
  ruffs: number;

  /** Average estimated tricks in the hands this player was dealt. */
  averageHandStrength: number;
  /** Mean (bid - estimated hand strength) on number bids. */
  bidAggression: number;
  /** Tricks taken minus estimated hand strength, per hand. */
  overPerformance: number;
};

export type TeamStats = {
  team: TeamId;
  seats: [Seat, Seat];
  finalScore: number;
  contractsMade: number;
  contractsSet: number;
  /** Times this team set the opponents. */
  opponentsSet: number;
  bagsTaken: number;
  bagPenalties: number;
  nilsMade: number;
  nilsFailed: number;
  /** Score after each hand, starting with 0. */
  scoreTimeline: number[];
  bagTimeline: number[];
};

export type Highlight = {
  id: string;
  title: string;
  detail: string;
  seat?: Seat;
  team?: TeamId;
};

export type HandRow = {
  handNumber: number;
  dealer: Seat;
  bids: { tricks: number; blind: boolean }[];
  tricks: number[];
  teamTotals: [number, number];
  scores: [number, number];
  made: [boolean | null, boolean | null];
};

export type MatchReport = {
  players: PlayerStats[];
  teams: [TeamStats, TeamStats];
  hands: HandRow[];
  highlights: Highlight[];
};

function emptyPlayer(seat: Seat, name: string): PlayerStats {
  return {
    seat,
    name,
    team: teamOf(seat),
    hands: 0,
    regularPoints: 0,
    nilPoints: 0,
    bagPoints: 0,
    bagPenaltyPoints: 0,
    totalPoints: 0,
    numberBids: 0,
    exactBids: 0,
    overbids: 0,
    underbids: 0,
    averageBid: 0,
    averageMiss: 0,
    bidBias: 0,
    bagsResponsible: 0,
    bagShare: 0,
    nilAttempts: 0,
    nilMade: 0,
    blindNilAttempts: 0,
    blindNilMade: 0,
    coverHands: 0,
    coverMade: 0,
    rescues: 0,
    clutchChances: 0,
    clutchWins: 0,
    contractClinchers: 0,
    tricksWon: 0,
    ruffs: 0,
    averageHandStrength: 0,
    bidAggression: 0,
    overPerformance: 0,
  };
}

/** Splits a team's overtricks among the partners who took more than they bid. */
function bagsBySeat(hand: HandRecord, team: TeamId) {
  const result = new Map<Seat, number>();
  const seats = seatsOfTeam(team);
  const teamResult = hand.teams[team];
  for (const nil of teamResult.nils) {
    if (!nil.made) result.set(nil.seat, (result.get(nil.seat) ?? 0) + nil.tricks);
  }
  if (teamResult.overtricks > 0) {
    const excess = seats.map((seat) =>
      hand.bids[seat].tricks > 0 ? Math.max(0, hand.tricksBySeat[seat] - hand.bids[seat].tricks) : 0
    );
    const totalExcess = excess[0] + excess[1];
    seats.forEach((seat, index) => {
      if (totalExcess > 0 && excess[index] > 0) {
        result.set(seat, (result.get(seat) ?? 0) + (teamResult.overtricks * excess[index]) / totalExcess);
      }
    });
  }
  return result;
}

export function buildMatchReport(history: readonly HandRecord[], names: readonly string[]): MatchReport {
  const players = SEATS.map((seat) => emptyPlayer(seat, names[seat] ?? `Seat ${seat + 1}`));
  const teams: [TeamStats, TeamStats] = ([0, 1] as const).map((team) => ({
    team,
    seats: seatsOfTeam(team),
    finalScore: 0,
    contractsMade: 0,
    contractsSet: 0,
    opponentsSet: 0,
    bagsTaken: 0,
    bagPenalties: 0,
    nilsMade: 0,
    nilsFailed: 0,
    scoreTimeline: [0],
    bagTimeline: [0],
  })) as [TeamStats, TeamStats];

  // Bags each player has added since their team's last penalty, so the penalty lands on whoever caused it.
  const bagCycle: number[] = [0, 0, 0, 0];
  const sums = SEATS.map(() => ({ bid: 0, miss: 0, bias: 0, strength: 0, aggression: 0, over: 0 }));
  const hands: HandRow[] = [];

  for (const hand of history) {
    for (const seat of SEATS) {
      const player = players[seat];
      const bid = hand.bids[seat];
      const tricks = hand.tricksBySeat[seat];
      const strength = estimateTricks(hand.dealt[seat]);
      player.hands += 1;
      player.tricksWon += tricks;
      sums[seat].strength += strength;
      sums[seat].over += tricks - strength;

      const teamResult = hand.teams[teamOf(seat)];
      if (bid.tricks === 0) {
        player.nilAttempts += 1;
        if (bid.blind) player.blindNilAttempts += 1;
        const outcome = teamResult.nils.find((nil) => nil.seat === seat);
        if (outcome?.made) {
          player.nilMade += 1;
          if (bid.blind) player.blindNilMade += 1;
        }
        player.nilPoints += outcome?.points ?? 0;
      } else {
        player.numberBids += 1;
        if (tricks === bid.tricks) player.exactBids += 1;
        else if (tricks < bid.tricks) player.overbids += 1;
        else player.underbids += 1;
        sums[seat].bid += bid.tricks;
        sums[seat].miss += Math.abs(tricks - bid.tricks);
        sums[seat].bias += tricks - bid.tricks;
        sums[seat].aggression += bid.tricks - strength;
        if (teamResult.made !== null) {
          player.regularPoints += teamResult.made ? bid.tricks * 10 : -bid.tricks * 10;
        }
      }

      const partner = partnerOf(seat);
      if (hand.bids[partner].tricks === 0 && bid.tricks > 0) {
        player.coverHands += 1;
        if (hand.tricksBySeat[partner] === 0) player.coverMade += 1;
      }
    }

    for (const team of [0, 1] as const) {
      const result = hand.teams[team];
      const stats = teams[team];
      if (result.made === true) stats.contractsMade += 1;
      if (result.made === false) {
        stats.contractsSet += 1;
        teams[(1 - team) as TeamId].opponentsSet += 1;
      }
      stats.bagsTaken += result.bagsTaken;
      stats.bagPenalties += result.bagPenaltiesHit;
      for (const nil of result.nils) {
        if (nil.made) stats.nilsMade += 1;
        else stats.nilsFailed += 1;
      }
      stats.scoreTimeline.push(result.scoreAfter);
      stats.bagTimeline.push(result.bagsAfter);
      stats.finalScore = result.scoreAfter;

      const bags = bagsBySeat(hand, team);
      bags.forEach((count, seat) => {
        players[seat].bagsResponsible += count;
        players[seat].bagPoints += count;
        bagCycle[seat] += count;
      });
      if (result.bagPenaltiesHit > 0) {
        const [a, b] = seatsOfTeam(team);
        const cycleTotal = bagCycle[a] + bagCycle[b];
        const penalty = result.bagPenaltiesHit * BAG_PENALTY;
        for (const seat of [a, b]) {
          const share = cycleTotal > 0 ? bagCycle[seat] / cycleTotal : 0.5;
          players[seat].bagPenaltyPoints += penalty * share;
        }
        // Whatever is left over after the penalty starts the next cycle, split the same way.
        const carry = result.bagsAfter;
        for (const seat of [a, b]) {
          bagCycle[seat] = cycleTotal > 0 ? (carry * bagCycle[seat]) / cycleTotal : carry / 2;
        }
      }
    }

    analyzeTricks(hand, players);

    hands.push({
      handNumber: hand.handNumber,
      dealer: hand.dealer,
      bids: hand.bids,
      tricks: hand.tricksBySeat,
      teamTotals: [hand.teams[0].total, hand.teams[1].total],
      scores: [hand.teams[0].scoreAfter, hand.teams[1].scoreAfter],
      made: [hand.teams[0].made, hand.teams[1].made],
    });
  }

  for (const seat of SEATS) {
    const player = players[seat];
    const sum = sums[seat];
    if (player.numberBids > 0) {
      player.averageBid = sum.bid / player.numberBids;
      player.averageMiss = sum.miss / player.numberBids;
      player.bidBias = sum.bias / player.numberBids;
      player.bidAggression = sum.aggression / player.numberBids;
    }
    if (player.hands > 0) {
      player.averageHandStrength = sum.strength / player.hands;
      player.overPerformance = sum.over / player.hands;
    }
    const teamBags = teams[player.team].bagsTaken;
    player.bagShare = teamBags > 0 ? player.bagsResponsible / teamBags : 0;
    player.totalPoints = player.regularPoints + player.nilPoints + player.bagPoints - player.bagPenaltyPoints;
  }

  return { players, teams, hands, highlights: buildHighlights(players, teams, history, names) };
}

function analyzeTricks(hand: HandRecord, players: PlayerStats[]) {
  const toward: [number, number] = [0, 0];
  const contract = ([0, 1] as const).map((team) => hand.teams[team].contract);
  const nilBusted = [false, false, false, false];

  for (const trick of hand.tricks) {
    const remaining = 13 - trick.index;

    // Clutch: the contract is still open and the team can afford to lose at most one more trick.
    for (const team of [0, 1] as const) {
      const need = contract[team] - toward[team];
      if (contract[team] > 0 && need > 0 && need >= remaining - 1) {
        for (const seat of seatsOfTeam(team)) {
          if (hand.bids[seat].tricks === 0) continue;
          players[seat].clutchChances += 1;
          if (trick.winner === seat) players[seat].clutchWins += 1;
        }
      }
    }

    // Rescues: partner's live nil is taking the trick until this player overtakes it.
    trick.plays.forEach((play, index) => {
      if (index === 0) return;
      const partner = partnerOf(play.seat);
      if (hand.bids[partner].tricks !== 0 || nilBusted[partner] || hand.bids[play.seat].tricks === 0) return;
      const before = trick.plays.slice(0, index);
      const holder = before[currentWinnerIndex(before)];
      if (holder.seat === partner && beats(play.card, holder.card, trick.plays[0].card.suit)) {
        players[play.seat].rescues += 1;
      }
    });

    const winningPlay = trick.plays.find((play) => play.seat === trick.winner);
    if (winningPlay && winningPlay.card.suit === "spades" && trick.plays[0].card.suit !== "spades") {
      players[trick.winner].ruffs += 1;
    }

    const winnerTeam = teamOf(trick.winner);
    if (hand.bids[trick.winner].tricks === 0) {
      nilBusted[trick.winner] = true;
    } else {
      toward[winnerTeam] += 1;
      if (contract[winnerTeam] > 0 && toward[winnerTeam] === contract[winnerTeam]) {
        players[trick.winner].contractClinchers += 1;
      }
    }
  }
}

function fmt(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

function buildHighlights(
  players: PlayerStats[],
  teams: [TeamStats, TeamStats],
  history: readonly HandRecord[],
  names: readonly string[]
): Highlight[] {
  const highlights: Highlight[] = [];
  const best = <T>(items: T[], score: (item: T) => number) =>
    items.reduce<T | null>((top, item) => (top === null || score(item) > score(top) ? item : top), null);

  const mvp = best(players, (player) => player.totalPoints);
  if (mvp) {
    highlights.push({
      id: "mvp",
      title: "Top scorer",
      detail: `${mvp.name} put up ${fmt(mvp.totalPoints)} points for the team.`,
      seat: mvp.seat,
    });
  }

  const sharp = best(
    players.filter((player) => player.numberBids >= 3),
    (player) => player.exactBids / player.numberBids
  );
  if (sharp && sharp.exactBids > 0) {
    highlights.push({
      id: "sharpshooter",
      title: "Sharpshooter",
      detail: `${sharp.name} hit their bid exactly ${sharp.exactBids} of ${sharp.numberBids} times.`,
      seat: sharp.seat,
    });
  }

  const clutch = best(
    players.filter((player) => player.clutchChances >= 3),
    (player) => player.clutchWins / player.clutchChances
  );
  if (clutch && clutch.clutchWins > 0) {
    highlights.push({
      id: "clutch",
      title: "Ice in the veins",
      detail: `${clutch.name} won ${clutch.clutchWins} of ${clutch.clutchChances} tricks with the contract on the line.`,
      seat: clutch.seat,
    });
  }

  const bagger = best(players, (player) => player.bagsResponsible);
  if (bagger && bagger.bagsResponsible >= 3) {
    highlights.push({
      id: "bags",
      title: "Bag collector",
      detail: `${bagger.name} is on the hook for ${fmt(bagger.bagsResponsible)} bags (${Math.round(bagger.bagShare * 100)}% of their team's).`,
      seat: bagger.seat,
    });
  }

  const nilHero = best(players, (player) => player.nilPoints);
  if (nilHero && nilHero.nilPoints > 0) {
    highlights.push({
      id: "nil",
      title: "Nil specialist",
      detail: `${nilHero.name} made ${nilHero.nilMade} of ${nilHero.nilAttempts} nils for ${fmt(nilHero.nilPoints)} net points.`,
      seat: nilHero.seat,
    });
  }

  const bodyguard = best(players, (player) => player.rescues);
  if (bodyguard && bodyguard.rescues > 0) {
    highlights.push({
      id: "cover",
      title: "Bodyguard",
      detail: `${bodyguard.name} jumped in front of their partner's nil ${bodyguard.rescues} time${bodyguard.rescues === 1 ? "" : "s"}.`,
      seat: bodyguard.seat,
    });
  }

  const lucky = best(players, (player) => player.averageHandStrength);
  const grinder = best(players, (player) => player.overPerformance);
  if (lucky && history.length >= 2) {
    highlights.push({
      id: "luck",
      title: "Dealt the goods",
      detail: `${lucky.name} averaged the strongest cards: about ${lucky.averageHandStrength.toFixed(1)} tricks' worth a hand.`,
      seat: lucky.seat,
    });
  }
  if (grinder && grinder.overPerformance > 0.3) {
    highlights.push({
      id: "grinder",
      title: "Made something from nothing",
      detail: `${grinder.name} took ${grinder.overPerformance.toFixed(1)} more tricks per hand than their cards suggested.`,
      seat: grinder.seat,
    });
  }

  let bigHand: { team: TeamId; total: number; hand: number } | null = null;
  let worstHand: { team: TeamId; total: number; hand: number } | null = null;
  for (const hand of history) {
    for (const team of [0, 1] as const) {
      const total = hand.teams[team].total;
      if (!bigHand || total > bigHand.total) bigHand = { team, total, hand: hand.handNumber };
      if (!worstHand || total < worstHand.total) worstHand = { team, total, hand: hand.handNumber };
    }
  }
  const teamName = (team: TeamId) => seatsOfTeam(team).map((seat) => names[seat]).join(" & ");
  if (bigHand && bigHand.total > 0) {
    highlights.push({
      id: "big-hand",
      title: "Biggest hand",
      detail: `${teamName(bigHand.team)} scored ${fmt(bigHand.total)} in hand ${bigHand.hand}.`,
      team: bigHand.team,
    });
  }
  if (worstHand && worstHand.total < 0) {
    highlights.push({
      id: "ouch",
      title: "Ouch",
      detail: `${teamName(worstHand.team)} lost ${fmt(-worstHand.total)} in hand ${worstHand.hand}.`,
      team: worstHand.team,
    });
  }

  const setter = teams[0].opponentsSet >= teams[1].opponentsSet ? teams[0] : teams[1];
  if (setter.opponentsSet > 0) {
    highlights.push({
      id: "setters",
      title: "Set specialists",
      detail: `${teamName(setter.team)} set their opponents ${setter.opponentsSet} time${setter.opponentsSet === 1 ? "" : "s"}.`,
      team: setter.team,
    });
  }

  return highlights;
}
