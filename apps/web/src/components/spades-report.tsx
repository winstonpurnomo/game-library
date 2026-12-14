import type { MatchReport, PlayerStats, TeamStats } from "@game/spades-core";
import { useState, type ReactNode } from "react";

/**
 * End-of-match (or mid-match) report for Spades: awards, where each player's
 * points came from, the score race, an advanced stat sheet and a hand log.
 */

const TEAM_COLOR = ["#c0392b", "#2f6fb8"] as const;
const TEAM_NAME = ["Team A", "Team B"] as const;

const SEGMENTS = [
  { key: "regularPoints", label: "Bids", color: "#2f6f9f" },
  { key: "nilPoints", label: "Nil", color: "#c4892a" },
  { key: "bagPoints", label: "Bags", color: "#7a4f9a" },
  { key: "bagPenaltyPoints", label: "Bag penalty", color: "#a3412f" },
] as const;

function pct(part: number, whole: number) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
}

function signed(value: number, digits = 0) {
  const rounded = Number(value.toFixed(digits));
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(digits)}`;
}

/** Dark bubble shown on hover/focus of its group parent. */
function Bubble({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      role="tooltip"
      className={[
        "pointer-events-none absolute z-30 w-max max-w-56 rounded-sm bg-[#2a1d12] px-2.5 py-1.5 text-left text-xs leading-snug font-normal text-[#f4dcae] opacity-0 shadow-[0_6px_16px_rgb(0_0_0/0.35)] transition-opacity duration-150",
        className,
      ].join(" ")}
    >
      {children}
    </span>
  );
}

function InfoTip({ label, hint }: { label: string; hint: string }) {
  return (
    <button
      type="button"
      className="group/tip relative inline-flex cursor-help items-center gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-[#7a6248]/50"
    >
      <span className="underline decoration-[#b9a072] decoration-dotted underline-offset-4">{label}</span>
      <span aria-hidden className="text-[#7a6248]">ⓘ</span>
      <Bubble className="top-1/2 left-full ml-2 -translate-y-1/2 group-hover/tip:opacity-100 group-focus/tip:opacity-100">
        {hint}
      </Bubble>
    </button>
  );
}

function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-dashed border-[#b9a072] pb-1.5">
      <h3 className="font-[Fraunces] text-xl font-black">{children}</h3>
      {hint ? <p className="text-xs text-[#7a6248] italic">{hint}</p> : null}
    </div>
  );
}

function Highlights({ report }: { report: MatchReport }) {
  if (report.highlights.length === 0) {
    return null;
  }
  return (
    <section className="grid gap-3">
      <SectionTitle>Table talk</SectionTitle>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {report.highlights.map((highlight) => {
          const team =
            highlight.team ??
            (highlight.seat !== undefined ? ((highlight.seat % 2) as 0 | 1) : undefined);
          return (
            <li
              key={highlight.id}
              className="relative rounded-sm border border-[#d6c39b] bg-[#fffaf0]/70 py-2 pr-3 pl-4 shadow-[0_1px_0_#d6c39b]"
            >
              {team !== undefined ? (
                <span
                  aria-hidden
                  className="absolute inset-y-2 left-1.5 w-1 rounded-full"
                  style={{ backgroundColor: TEAM_COLOR[team] }}
                />
              ) : null}
              <p className="text-[11px] font-extrabold tracking-[0.18em] text-[#7a6248] uppercase">
                {highlight.title}
              </p>
              <p className="text-sm leading-snug">{highlight.detail}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Diverging stacked bars: gains stack right of zero, losses stack left. */
function PointSources({ players }: { players: PlayerStats[] }) {
  const parts = players.map((player) =>
    SEGMENTS.map((segment) => ({
      ...segment,
      value:
        segment.key === "bagPenaltyPoints"
          ? -player.bagPenaltyPoints
          : player[segment.key],
    }))
  );
  const maxPositive = Math.max(
    1,
    ...parts.map((row) => row.reduce((sum, part) => sum + Math.max(0, part.value), 0))
  );
  const maxNegative = Math.max(
    0,
    ...parts.map((row) => row.reduce((sum, part) => sum + Math.max(0, -part.value), 0))
  );
  const span = maxPositive + maxNegative;
  const zeroAt = (maxNegative / span) * 100;

  return (
    <section className="grid gap-3">
      <SectionTitle hint="Each player's share of the team score. Teammates add up to the final score.">
        Where the points came from
      </SectionTitle>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {SEGMENTS.map((segment) => (
          <span key={segment.key} className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-[3px]" style={{ backgroundColor: segment.color }} />
            {segment.label}
          </span>
        ))}
      </div>
      <div className="grid gap-2.5">
        {players.map((player, index) => {
          let right = zeroAt;
          let left = zeroAt;
          return (
            <div key={player.seat} className="grid grid-cols-[7rem_1fr_3.5rem] items-center gap-2 sm:grid-cols-[9rem_1fr_4rem]">
              <p className="flex min-w-0 items-center gap-1.5 text-sm font-bold">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: TEAM_COLOR[player.team] }}
                />
                <span className="truncate">{player.name}</span>
              </p>
              <div
                tabIndex={0}
                aria-label={`${player.name}: ${parts[index].map((part) => `${part.label} ${signed(part.value)}`).join(", ")}`}
                className="group/bar relative h-6 rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-[#7a6248]/50"
              >
                <Bubble className="bottom-full left-1/2 mb-2 -translate-x-1/2 group-hover/bar:opacity-100 group-focus/bar:opacity-100">
                  <p className="mb-0.5 font-bold">{player.name}</p>
                  {parts[index].map((part) => (
                    <p key={part.key} className="flex items-center gap-1.5 tabular-nums">
                      <span className="size-2 rounded-[2px]" style={{ backgroundColor: part.color }} />
                      <span className="flex-1">{part.label}</span>
                      <span className="font-bold">{signed(part.value)}</span>
                    </p>
                  ))}
                </Bubble>
                <span
                  aria-hidden
                  className="absolute inset-y-[-3px] w-px bg-[#7a6248]/60"
                  style={{ left: `${zeroAt}%` }}
                />
                {parts[index].map((part) => {
                  if (part.value === 0) {
                    return null;
                  }
                  const width = (Math.abs(part.value) / span) * 100;
                  const start = part.value > 0 ? right : left - width;
                  if (part.value > 0) {
                    right += width;
                  } else {
                    left -= width;
                  }
                  return (
                    <span
                      key={part.key}
                      className="absolute inset-y-0 rounded-[4px] border-x border-[#f3e6c8]"
                      style={{
                        left: `${start}%`,
                        width: `${width}%`,
                        backgroundColor: part.color,
                      }}
                    />
                  );
                })}
              </div>
              <p className="text-right font-[Fraunces] text-lg font-black tabular-nums">
                {Math.round(player.totalPoints)}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ScoreRace({ teams, target }: { teams: [TeamStats, TeamStats]; target: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = teams[0].scoreTimeline.length;
  if (points < 2) {
    return null;
  }
  const all = [...teams[0].scoreTimeline, ...teams[1].scoreTimeline, target, 0];
  const max = Math.max(...all);
  const min = Math.min(...all);
  const width = 640;
  const height = 220;
  const pad = { top: 14, right: 14, bottom: 24, left: 40 };
  const x = (index: number) =>
    pad.left + (index / (points - 1)) * (width - pad.left - pad.right);
  const y = (value: number) =>
    pad.top + ((max - value) / (max - min || 1)) * (height - pad.top - pad.bottom);
  const ticks = [min, 0, target].filter(
    (value, index, list) => list.indexOf(value) === index
  );

  return (
    <section className="grid gap-3">
      <SectionTitle hint={`Score after each hand. Dashed line: ${target} to win.`}>
        The race
      </SectionTitle>
      <div className="flex gap-4 text-xs">
        {teams.map((team) => (
          <span key={team.team} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ backgroundColor: TEAM_COLOR[team.team] }} />
            {TEAM_NAME[team.team]}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full overflow-visible"
          role="img"
          aria-label="Team scores after each hand"
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((value) => (
            <g key={value}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(value)}
                y2={y(value)}
                stroke="#7a6248"
                strokeOpacity={value === target ? 0.7 : 0.25}
                strokeDasharray={value === target ? "5 4" : undefined}
              />
              <text x={pad.left - 6} y={y(value) + 4} textAnchor="end" fontSize="11" fill="#7a6248">
                {value}
              </text>
            </g>
          ))}
          {hover !== null ? (
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={height - pad.bottom} stroke="#2a1d12" strokeOpacity={0.3} />
          ) : null}
          {teams.map((team) => (
            <polyline
              key={team.team}
              fill="none"
              stroke={TEAM_COLOR[team.team]}
              strokeWidth={2}
              strokeLinejoin="round"
              points={team.scoreTimeline.map((value, index) => `${x(index)},${y(value)}`).join(" ")}
            />
          ))}
          {hover !== null
            ? teams.map((team) => (
                <circle
                  key={team.team}
                  cx={x(hover)}
                  cy={y(team.scoreTimeline[hover])}
                  r={4.5}
                  fill={TEAM_COLOR[team.team]}
                  stroke="#f3e6c8"
                  strokeWidth={2}
                />
              ))
            : null}
          {Array.from({ length: points }, (_, index) => (
            <rect
              key={index}
              x={x(index) - (width - pad.left - pad.right) / (points - 1) / 2}
              y={0}
              width={(width - pad.left - pad.right) / (points - 1)}
              height={height}
              fill="transparent"
              onMouseEnter={() => setHover(index)}
            />
          ))}
          <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="#7a6248">
            Hand {points - 1}
          </text>
          <text x={pad.left} y={height - 6} fontSize="11" fill="#7a6248">
            Start
          </text>
        </svg>
        {hover !== null ? (
          <div
            className="pointer-events-none absolute top-0 rounded-sm bg-[#2a1d12] px-2 py-1 text-xs text-[#f4dcae] shadow-lg"
            style={{
              left: `${(x(hover) / width) * 100}%`,
              transform: `translateX(${hover > (points - 1) / 2 ? "-105%" : "5%"})`,
            }}
          >
            <p className="font-bold">{hover === 0 ? "Start" : `After hand ${hover}`}</p>
            {teams.map((team) => (
              <p key={team.team} className="tabular-nums">
                {TEAM_NAME[team.team]}: {team.scoreTimeline[hover]} · {team.bagTimeline[hover]} bags
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

type StatRow = {
  label: string;
  hint?: string;
  value: (player: PlayerStats) => ReactNode;
};

type StatGroup = { title: string; rows: StatRow[] };

function biasLabel(player: PlayerStats) {
  if (player.numberBids === 0) return "—";
  if (player.bidBias > 0.35) return `Underbids (${signed(player.bidBias, 1)})`;
  if (player.bidBias < -0.35) return `Overbids (${signed(player.bidBias, 1)})`;
  return `On target (${signed(player.bidBias, 1)})`;
}

const STAT_GROUPS: StatGroup[] = [
  {
    title: "Scoring",
    rows: [
      { label: "Points", value: (p) => Math.round(p.totalPoints) },
      { label: "Points per hand", value: (p) => (p.hands ? (p.totalPoints / p.hands).toFixed(1) : "—") },
      {
        label: "Bid points per non-nil hand",
        value: (p) => (p.numberBids ? (p.regularPoints / p.numberBids).toFixed(1) : "—"),
      },
      { label: "Net nil points", value: (p) => signed(p.nilPoints) },
    ],
  },
  {
    title: "Bid accuracy",
    rows: [
      { label: "Average bid", value: (p) => (p.numberBids ? p.averageBid.toFixed(1) : "—") },
      {
        label: "Exact bids",
        hint: "Took exactly what they bid",
        value: (p) => `${p.exactBids}/${p.numberBids} · ${pct(p.exactBids, p.numberBids)}`,
      },
      { label: "Took more than bid", value: (p) => p.underbids },
      { label: "Took fewer than bid", value: (p) => p.overbids },
      { label: "Average miss", hint: "Tricks off their bid, either way", value: (p) => (p.numberBids ? p.averageMiss.toFixed(2) : "—") },
      { label: "Tendency", hint: "Average of tricks minus bid", value: biasLabel },
    ],
  },
  {
    title: "Bags",
    rows: [
      { label: "Bags caused", value: (p) => Number(p.bagsResponsible.toFixed(1)) },
      { label: "Share of team's bags", value: (p) => `${Math.round(p.bagShare * 100)}%` },
      { label: "Penalty points owned", hint: "Each −100 split by who piled up the bags", value: (p) => (p.bagPenaltyPoints ? `−${Math.round(p.bagPenaltyPoints)}` : "0") },
    ],
  },
  {
    title: "Nil",
    rows: [
      { label: "Nil attempts", value: (p) => `${p.nilAttempts} of ${p.hands} hands · ${pct(p.nilAttempts, p.hands)}` },
      { label: "Nil success", value: (p) => (p.nilAttempts ? `${p.nilMade}/${p.nilAttempts} · ${pct(p.nilMade, p.nilAttempts)}` : "—") },
      { label: "Blind nil", value: (p) => (p.blindNilAttempts ? `${p.blindNilMade}/${p.blindNilAttempts}` : "—") },
    ],
  },
  {
    title: "Protecting partner's nil",
    rows: [
      { label: "Covered partner's nil", value: (p) => (p.coverHands ? `${p.coverMade}/${p.coverHands} survived · ${pct(p.coverMade, p.coverHands)}` : "—") },
      { label: "Rescues", hint: "Took over a trick partner's nil was winning", value: (p) => p.rescues },
    ],
  },
  {
    title: "Clutch",
    rows: [
      {
        label: "Clutch tricks won",
        hint: "Tricks where the team could lose at most one more and still make it",
        value: (p) => (p.clutchChances ? `${p.clutchWins}/${p.clutchChances} · ${pct(p.clutchWins, p.clutchChances)}` : "—"),
      },
      { label: "Contract clinchers", hint: "Won the trick that made the bid", value: (p) => p.contractClinchers },
    ],
  },
  {
    title: "Cards & luck",
    rows: [
      { label: "Tricks won", value: (p) => p.tricksWon },
      { label: "Ruffs", hint: "Tricks won by trumping a side suit", value: (p) => p.ruffs },
      { label: "Average hand strength", hint: "Estimated tricks in the cards dealt", value: (p) => p.averageHandStrength.toFixed(1) },
      { label: "Bid aggression", hint: "Bid minus estimated hand strength", value: (p) => (p.numberBids ? signed(p.bidAggression, 1) : "—") },
      { label: "Played above their cards", hint: "Tricks taken minus estimated strength, per hand", value: (p) => signed(p.overPerformance, 2) },
    ],
  },
];

function StatSheet({ players }: { players: PlayerStats[] }) {
  return (
    <section className="grid gap-3">
      <SectionTitle hint="Hover or tap a dotted label for what it measures.">Advanced stats</SectionTitle>
      <div className="overflow-x-auto pb-4">
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          <thead>
            <tr>
              <th className="w-[38%]" />
              {players.map((player) => (
                <th key={player.seat} className="px-2 pb-2 text-right align-bottom whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 font-[Fraunces] text-base font-black">
                    <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: TEAM_COLOR[player.team] }} />
                    {player.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {STAT_GROUPS.map((group) => (
            <tbody key={group.title}>
              <tr>
                <th
                  colSpan={players.length + 1}
                  className="pt-3 pb-1 text-left text-[11px] font-extrabold tracking-[0.18em] text-[#7a6248] uppercase"
                >
                  {group.title}
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label} className="border-t border-dashed border-[#d6c39b]">
                  <td className="py-1.5 pr-2">
                    {row.hint ? <InfoTip label={row.label} hint={row.hint} /> : row.label}
                  </td>
                  {players.map((player) => (
                    <td key={player.seat} className="px-2 py-1.5 text-right whitespace-nowrap tabular-nums">
                      {row.value(player)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

function HandLog({ report, names }: { report: MatchReport; names: string[] }) {
  return (
    <section className="grid gap-3">
      <SectionTitle hint="Bid → tricks taken. Struck-through totals were set.">Hand by hand</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-sm tabular-nums">
          <thead>
            <tr className="text-[11px] font-extrabold tracking-wider text-[#7a6248] uppercase">
              <th className="py-1 text-left">#</th>
              {names.map((name, seat) => (
                <th key={seat} className="px-1.5 py-1 text-center">
                  <span className="inline-block max-w-[6rem] truncate normal-case" style={{ color: TEAM_COLOR[seat % 2] }}>
                    {name}
                  </span>
                </th>
              ))}
              <th className="px-1.5 py-1 text-right">A</th>
              <th className="px-1.5 py-1 text-right">B</th>
            </tr>
          </thead>
          <tbody>
            {report.hands.map((hand) => (
              <tr key={hand.handNumber} className="border-t border-dashed border-[#d6c39b]">
                <td className="py-1.5 text-[#7a6248]">{hand.handNumber}</td>
                {hand.bids.map((bid, seat) => {
                  const nil = bid.tricks === 0;
                  const missed = nil ? hand.tricks[seat] > 0 : false;
                  return (
                    <td key={seat} className="px-1.5 py-1.5 text-center">
                      <span className={missed ? "font-bold text-[#a3261c]" : nil ? "font-bold text-[#8a5a12]" : ""}>
                        {nil ? (bid.blind ? "BN" : "Nil") : bid.tricks} → {hand.tricks[seat]}
                      </span>
                    </td>
                  );
                })}
                {([0, 1] as const).map((team) => (
                  <td key={team} className="px-1.5 py-1.5 text-right">
                    <span className={hand.made[team] === false ? "text-[#a3261c] line-through decoration-2" : ""}>
                      {signed(hand.teamTotals[team])}
                    </span>
                    <span className="ml-1.5 font-bold">{hand.scores[team]}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TeamCards({ teams, names }: { teams: [TeamStats, TeamStats]; names: string[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {teams.map((team) => (
        <div key={team.team} className="relative rounded-sm border border-[#d6c39b] bg-[#fffaf0]/60 py-2.5 pr-3 pl-4">
          <span aria-hidden className="absolute inset-y-2.5 left-1.5 w-1 rounded-full" style={{ backgroundColor: TEAM_COLOR[team.team] }} />
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate font-[Fraunces] text-lg font-black">
              {names[team.seats[0]]} &amp; {names[team.seats[1]]}
            </p>
            <p className="font-[Fraunces] text-2xl font-black tabular-nums">{team.finalScore}</p>
          </div>
          <p className="text-xs text-[#7a6248]">
            Made {team.contractsMade} · set {team.contractsSet} · set opponents {team.opponentsSet} · {team.bagsTaken} bags
            {team.bagPenalties ? ` (${team.bagPenalties}× −100)` : ""} · nils {team.nilsMade}/{team.nilsMade + team.nilsFailed}
          </p>
        </div>
      ))}
    </div>
  );
}

export function SpadesReport({
  report,
  names,
  target,
}: {
  report: MatchReport;
  names: string[];
  target: number;
}) {
  if (report.hands.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-[#7a6248] italic">
        Stats show up once the first hand is scored.
      </p>
    );
  }
  return (
    <div className="grid gap-7">
      <TeamCards teams={report.teams} names={names} />
      <Highlights report={report} />
      <PointSources players={report.players} />
      <ScoreRace teams={report.teams} target={target} />
      <StatSheet players={report.players} />
      <HandLog report={report} names={names} />
    </div>
  );
}
