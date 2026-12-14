import { describe, expect, test } from "bun:test";

import {
  type Bid,
  type Seat,
  DEFAULT_RULES,
  RuleError,
  buildMatchReport,
  chooseBid,
  choosePlay,
  createGame,
  legalPlaysFor,
  makeCard,
  placeBid,
  playCard,
  scoreTeam,
  seededRng,
  startNextHand,
  teamOf,
} from "./index";

const bid = (tricks: number, blind = false): Bid => ({ tricks, blind });

describe("scoring", () => {
  test("falling short of the contract loses 10 per bid trick", () => {
    const result = scoreTeam(0, [bid(4), bid(3), bid(3), bid(3)], [5, 3, 1, 4], 0, 0);
    expect(result.contract).toBe(7);
    expect(result.tricksTowardContract).toBe(6);
    expect(result.made).toBe(false);
    expect(result.total).toBe(-70);
  });

  test("overtricks become bags and 10 bags cost 100", () => {
    const result = scoreTeam(0, [bid(3), bid(3), bid(2), bid(3)], [6, 3, 2, 2], 100, 8);
    expect(result.made).toBe(true);
    expect(result.overtricks).toBe(3);
    expect(result.bagsAfter).toBe(1);
    expect(result.bagPenaltiesHit).toBe(1);
    expect(result.total).toBe(50 + 3 - 100);
  });

  test("failed nil loses 100 and its tricks count as bags, not toward the contract", () => {
    const result = scoreTeam(0, [bid(0), bid(4), bid(5), bid(4)], [2, 4, 5, 2], 0, 0);
    expect(result.tricksTowardContract).toBe(5);
    expect(result.made).toBe(true);
    expect(result.nilPoints).toBe(-100);
    expect(result.bagsTaken).toBe(2);
    expect(result.total).toBe(50 - 100 + 2);
  });

  test("blind nil is worth 200", () => {
    const result = scoreTeam(1, [bid(4), bid(0, true), bid(5), bid(3)], [4, 0, 5, 4], 0, 0);
    expect(result.nilPoints).toBe(200);
    expect(result.total).toBe(30 + 1 + 200);
  });
});

describe("legal plays", () => {
  const hand = [makeCard("A", "hearts"), makeCard("2", "spades"), makeCard("9", "clubs")];

  test("must follow suit", () => {
    const trick = [{ seat: 0 as Seat, card: makeCard("K", "hearts") }];
    expect(legalPlaysFor(hand, trick, false).map((card) => card.id)).toEqual(["A-hearts"]);
  });

  test("spades can't be led until broken", () => {
    expect(legalPlaysFor(hand, [], false).some((card) => card.suit === "spades")).toBe(false);
    expect(legalPlaysFor(hand, [], true).length).toBe(3);
  });

  test("a hand of only spades may lead spades", () => {
    const spades = [makeCard("2", "spades"), makeCard("3", "spades")];
    expect(legalPlaysFor(spades, [], false).length).toBe(2);
  });
});

describe("turn order", () => {
  test("rejects out-of-turn bids and illegal cards", () => {
    const game = createGame(DEFAULT_RULES, 0, seededRng(1));
    expect(() => placeBid(game, 2, bid(3))).toThrow(RuleError);
    placeBid(game, 1, bid(3));
    placeBid(game, 2, bid(3));
    placeBid(game, 3, bid(3));
    placeBid(game, 0, bid(3));
    expect(game.phase).toBe("playing");
    expect(game.turn).toBe(1);
    const spade = game.hands[1].find((card) => card.suit === "spades");
    const hasSide = game.hands[1].some((card) => card.suit !== "spades");
    if (spade && hasSide) expect(() => playCard(game, 1, spade.id)).toThrow(RuleError);
  });
});

function playFullGame(seed: number, difficulty: "easy" | "medium" | "hard", maxHands = 40) {
  const rng = seededRng(seed);
  const game = createGame({ ...DEFAULT_RULES, targetScore: 300 }, 0, rng);
  while (game.phase !== "game-over" && game.handNumber <= maxHands) {
    if (game.phase === "hand-over") {
      startNextHand(game, rng);
      continue;
    }
    const seat = game.turn;
    if (game.phase === "bidding") placeBid(game, seat, chooseBid(game, seat, difficulty, rng));
    else playCard(game, seat, choosePlay(game, seat, difficulty, rng).id);
  }
  return game;
}

describe("bots and stats", () => {
  test("medium bots finish a game and the report adds up", () => {
    const game = playFullGame(7, "medium");
    expect(game.phase).toBe("game-over");
    const report = buildMatchReport(game.history, ["A", "B", "C", "D"]);
    for (const team of [0, 1] as const) {
      const sum = report.players
        .filter((player) => teamOf(player.seat) === team)
        .reduce((total, player) => total + player.totalPoints, 0);
      expect(Math.round(sum)).toBe(report.teams[team].finalScore);
      expect(report.teams[team].scoreTimeline.length).toBe(game.history.length + 1);
    }
    const tricks = report.players.reduce((sum, player) => sum + player.tricksWon, 0);
    expect(tricks).toBe(13 * game.history.length);
    expect(report.highlights.length).toBeGreaterThan(0);
  });

  test("hard bots play legal cards through several hands", () => {
    const game = playFullGame(11, "hard", 3);
    expect(game.history.length).toBeGreaterThanOrEqual(3);
  });

  test("hard bots outscore easy bots over a few games", () => {
    let hardMargin = 0;
    for (let seed = 1; seed <= 4; seed += 1) {
      const rng = seededRng(seed * 97);
      const game = createGame({ ...DEFAULT_RULES, targetScore: 300 }, 0, rng);
      const level = (seat: Seat) => (teamOf(seat) === 0 ? "hard" : "easy");
      while (game.phase !== "game-over" && game.handNumber <= 30) {
        if (game.phase === "hand-over") {
          startNextHand(game, rng);
          continue;
        }
        const seat = game.turn;
        if (game.phase === "bidding") placeBid(game, seat, chooseBid(game, seat, level(seat), rng));
        else playCard(game, seat, choosePlay(game, seat, level(seat), rng).id);
      }
      hardMargin += game.score[0] - game.score[1];
    }
    expect(hardMargin).toBeGreaterThan(0);
  }, 60_000);
});
