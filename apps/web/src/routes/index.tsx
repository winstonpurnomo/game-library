import { Link, createFileRoute } from "@tanstack/react-router";
import type { CSSProperties, ReactNode } from "react";

export const Route = createFileRoute("/")({
  component: Index,
});

type GameBox = {
  title: string;
  tagline: string;
  meta: string;
  link: string;
  lid: string;
  edge: string;
  ink: string;
  tilt: number;
  art: ReactNode;
  online?: boolean;
};

function CodenamesArt() {
  const tiles = [
    "r", "b", "n", "r", "b",
    "n", "r", "x", "b", "n",
    "b", "n", "r", "n", "r",
    "r", "b", "n", "b", "n",
    "n", "r", "b", "r", "b",
  ];
  const color: Record<string, string> = {
    r: "#c0392b",
    b: "#2e64b0",
    n: "#e9dcbc",
    x: "#1b1b1f",
  };
  return (
    <div className="grid grid-cols-5 gap-1 rounded-sm bg-black/25 p-1.5 shadow-inner">
      {tiles.map((tile, index) => (
        <span
          key={index}
          className="size-4 rounded-[2px] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_1px_rgb(0_0_0/0.5)] sm:size-5"
          style={{ background: color[tile] }}
        />
      ))}
    </div>
  );
}

function LetterTile({ letter, value }: { letter: string; value: number }) {
  return (
    <span className="relative grid size-12 place-items-center rounded-md bg-[linear-gradient(160deg,#f7e7c1,#e3c98f)] font-[Fraunces] text-3xl font-black text-[#3a2614] shadow-[inset_0_1px_0_#fff8e0,inset_0_-2px_0_#b8955a,0_3px_0_#8a6a3a,0_6px_8px_-2px_rgb(0_0_0/0.5)]">
      {letter}
      <span className="absolute right-1 bottom-0.5 text-[10px] font-bold">
        {value}
      </span>
    </span>
  );
}

function LetterBridgeArt() {
  return (
    <div className="flex items-center gap-2">
      <LetterTile letter="S" value={1} />
      <span className="h-1.5 w-8 rounded-full bg-[repeating-linear-gradient(90deg,#f6dc8e_0_6px,transparent_6px_10px)]" />
      <LetterTile letter="K" value={5} />
    </div>
  );
}

function TabooArt() {
  return (
    <div className="relative -rotate-6">
      <div className="paper grid w-24 gap-0.5 rounded-sm px-2 py-1.5 text-center text-[10px] leading-tight text-[#3a2614]">
        <span className="font-[Fraunces] text-sm font-black text-[#8c2620]">
          PIANO
        </span>
        {["keys", "music", "grand", "play"].map((word) => (
          <span key={word} className="line-through decoration-[#8c2620]">
            {word}
          </span>
        ))}
      </div>
      <span className="absolute -right-5 -bottom-3 grid size-9 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#ff8a7a,#c0392b_55%,#7a1712)] shadow-[0_3px_0_#4d0e0a,0_6px_8px_rgb(0_0_0/0.5)]" />
    </div>
  );
}

function Tally({ count }: { count: number }) {
  return (
    <span className="relative flex h-full gap-[2px]">
      {Array.from({ length: Math.min(count, 4) }, (_, index) => (
        <span key={index} className="h-full w-[1.5px] rounded bg-current" />
      ))}
      {count >= 5 ? (
        <span className="absolute top-1/2 -left-0.5 h-[1.5px] w-[calc(100%+4px)] -rotate-[28deg] rounded bg-current" />
      ) : null}
    </span>
  );
}

function ScorekeeperArt() {
  return (
    <div className="paper relative w-24 -rotate-3 rounded-sm bg-[repeating-linear-gradient(180deg,transparent_0_13px,#9cb7d6_13px_14px)] px-2 pt-3 pb-2 text-[#2a3f66]">
      <span className="absolute inset-y-0 left-4 w-px bg-[#d88]" />
      <div className="grid gap-[3px] pl-3">
        {[[5, 5, 2], [5, 3], [5, 5, 5]].map((row, rowIndex) => (
          <div key={rowIndex} className="flex h-[11px] gap-1.5">
            {row.map((count, groupIndex) => (
              <Tally key={groupIndex} count={count} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniCard({
  rank,
  suit,
  red,
  style,
}: {
  rank: string;
  suit: string;
  red?: boolean;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`playing-card absolute grid h-20 w-14 origin-bottom place-items-center rounded-md font-[Fraunces] ${red ? "text-[#b3261e]" : "text-[#1b1b22]"}`}
      style={style}
    >
      <span className="absolute top-1 left-1.5 text-[11px] leading-none font-bold">
        {rank}
        <br />
        {suit}
      </span>
      <span className="text-3xl">{suit}</span>
    </span>
  );
}

function EuchreArt() {
  return (
    <div className="relative h-24 w-28">
      <MiniCard
        rank="J"
        suit="♣"
        style={{ left: 10, top: 6, transform: "rotate(-16deg)" }}
      />
      <MiniCard
        rank="A"
        suit="♥"
        red
        style={{ left: 28, top: 0, transform: "rotate(0deg)" }}
      />
      <MiniCard
        rank="J"
        suit="♠"
        style={{ left: 46, top: 6, transform: "rotate(16deg)" }}
      />
    </div>
  );
}

function SpadesArt() {
  return (
    <div className="relative h-24 w-28">
      <MiniCard
        rank="K"
        suit="♠"
        style={{ left: 10, top: 6, transform: "rotate(-16deg)" }}
      />
      <MiniCard
        rank="A"
        suit="♠"
        style={{ left: 28, top: 0, transform: "rotate(0deg)" }}
      />
      <MiniCard
        rank="2"
        suit="♦"
        red
        style={{ left: 46, top: 6, transform: "rotate(16deg)" }}
      />
    </div>
  );
}

const localGames: GameBox[] = [
  {
    title: "Codenames",
    tagline: "Spies, clues & one-word gambits",
    meta: "2 teams · pass the phone",
    link: "/games/codenames",
    lid: "#1f3352",
    edge: "#0f1a2c",
    ink: "#f3e3bd",
    tilt: -2.2,
    art: <CodenamesArt />,
  },
  {
    title: "Letter Bridge",
    tagline: "Span the gap, first to last",
    meta: "2+ players · quick rounds",
    link: "/games/letter-bridge",
    lid: "#1d5c5a",
    edge: "#0c302f",
    ink: "#f6e7c4",
    tilt: 1.6,
    art: <LetterBridgeArt />,
  },
  {
    title: "Taboo",
    tagline: "Say it without saying it",
    meta: "4+ players · timed",
    link: "/games/taboo",
    lid: "#d08a1e",
    edge: "#7a4c08",
    ink: "#2d1a05",
    tilt: -1.1,
    art: <TabooArt />,
  },
  {
    title: "Scorekeeper",
    tagline: "A pencil for any game night",
    meta: "Any game · any players",
    link: "/games/scorekeeper",
    lid: "#3f5d2c",
    edge: "#1f3114",
    ink: "#f2e8c9",
    tilt: 2.4,
    art: <ScorekeeperArt />,
  },
];

const onlineGames: GameBox[] = [
  {
    title: "Euchre",
    tagline: "Bowers, trumps & going alone",
    meta: "4 players · each on their own device",
    link: "/games/euchre",
    lid: "#7d1d1b",
    edge: "#3e0b0a",
    ink: "#f8e3b0",
    tilt: -1.4,
    art: <EuchreArt />,
    online: true,
  },
  {
    title: "Spades",
    tagline: "Bids, bags & daring nils",
    meta: "4 players · stats after every match",
    link: "/games/spades",
    lid: "#1f2a44",
    edge: "#0c1222",
    ink: "#f1e2bd",
    tilt: 1.8,
    art: <SpadesArt />,
    online: true,
  },
];

function GameBoxLid({ game }: { game: GameBox }) {
  return (
    <Link
      to={game.link}
      className="group/box relative block outline-none [perspective:900px]"
      style={{ "--tilt": `${game.tilt}deg` } as CSSProperties}
    >
      <div
        className="relative rotate-[var(--tilt)] rounded-lg transition-[transform,box-shadow] duration-300 ease-out group-hover/box:-translate-y-2 group-hover/box:rotate-0 group-focus-visible/box:-translate-y-2 group-focus-visible/box:rotate-0 group-active/box:translate-y-0"
        style={{
          backgroundColor: game.lid,
          color: game.ink,
          backgroundImage:
            "linear-gradient(160deg, rgb(255 255 255 / 0.18), transparent 40%, rgb(0 0 0 / 0.28)), var(--tex-paper), var(--tex-fibers)",
          boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 5px 0 ${game.edge}, 0 7px 0 rgb(0 0 0 / 0.25), 0 26px 30px -12px rgb(0 0 0 / 0.85)`,
        }}
      >
        <div className="pointer-events-none absolute inset-2 rounded-md border border-current opacity-40" />
        <div className="pointer-events-none absolute inset-3 rounded-sm border border-current opacity-20" />

        <div className="relative grid min-h-60 grid-rows-[auto_1fr_auto] gap-3 px-6 pt-6 pb-5 text-center">
          <div>
            <h3 className="text-[1.7rem] leading-none font-black tracking-tight [text-shadow:0_2px_0_rgb(0_0_0/0.35),0_-1px_0_rgb(255_255_255/0.15)]">
              {game.title}
            </h3>
            <p className="mt-1.5 text-sm italic opacity-85">{game.tagline}</p>
          </div>
          <div className="grid place-items-center py-1">{game.art}</div>
          <p className="text-[11px] font-bold tracking-[0.18em] uppercase opacity-80">
            {game.meta}
          </p>
        </div>

        {game.online ? (
          <span className="brass absolute -top-3 -right-3 rotate-6 rounded-sm px-2.5 py-1 text-[11px] font-extrabold tracking-[0.14em] uppercase">
            Online
          </span>
        ) : null}

        {/* Sheen that sweeps across the lid on hover, like light off a glossy box. */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
          <div className="absolute -inset-y-4 -left-1/2 w-1/3 -skew-x-12 bg-white/15 opacity-0 blur-md transition-all duration-700 group-hover/box:left-[120%] group-hover/box:opacity-100" />
        </div>
      </div>
    </Link>
  );
}

function ShelfLabel({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="rivet" />
      <h2 className="brass rounded-sm px-4 py-1 text-sm font-black tracking-[0.2em] uppercase">
        {children}
      </h2>
      <span className="rivet" />
      <span className="h-px flex-1 bg-gradient-to-r from-[#f6dc8e]/40 to-transparent" />
    </div>
  );
}

function Index() {
  return (
    <div className="px-5 pt-10 pb-6 md:px-8 md:pt-14">
      <div className="mx-auto grid w-full max-w-5xl gap-12">
        <header className="grid justify-items-center gap-3 text-center">
          <p className="text-xs font-bold tracking-[0.4em] text-[#e7c983]/70 uppercase">
            Est. game night
          </p>
          <h1 className="carved text-5xl font-black tracking-tight md:text-7xl">
            The Game Parlor
          </h1>
          <div className="flex items-center gap-3 text-[#e7c983]/80">
            <span className="h-px w-12 bg-current" />
            <span className="text-lg">♠ ♥ ♣ ♦</span>
            <span className="h-px w-12 bg-current" />
          </div>
          <p className="max-w-md text-base text-[#f4dcae]/75 italic">
            Pull a box off the table. Some are played around one phone, one is
            dealt across everyone's.
          </p>
        </header>

        <section className="grid gap-8">
          <ShelfLabel>Around one table</ShelfLabel>
          <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {localGames.map((game) => (
              <GameBoxLid key={game.title} game={game} />
            ))}
          </div>
        </section>

        <section className="grid gap-8">
          <ShelfLabel>Across the room</ShelfLabel>
          <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {onlineGames.map((game) => (
              <GameBoxLid key={game.title} game={game} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
