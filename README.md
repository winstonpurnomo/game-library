# Game Parlor

A collection of party and card games in one web app. Some games are played on one phone passed around the room. Others are online multiplayer, with each player on their own device.

## Games

| Game | Route | Mode |
| --- | --- | --- |
| Codenames | `/games/codenames` | Local, pass the phone |
| Letter Bridge | `/games/letter-bridge` | Local |
| Taboo | `/games/taboo` | Local, timed |
| Scorekeeper | `/games/scorekeeper` | Score pad for any game |
| Euchre | `/games/euchre` | Online, 4 players, bots available |
| Spades | `/games/spades` | Online, 4 players, bots available, match stats |

### Spades

- **Rules:** standard partnership Spades.
  - Nil is worth ±100. Blind nil is worth ±200 and is only allowed when your team is behind by 100 or more.
  - Each bag is worth +1. Every 10 bags costs −100.
  - A team at −200 or below loses.
  - The host chooses the target score (200, 300 or 500) and turns nil and blind nil on or off.
- **Stats:** the stats panel can be opened during the match and opens automatically when the match ends. It shows:
  - each player's share of the score, split into bid, nil, bag and bag-penalty points
  - the team score after each hand
  - bid accuracy, and whether a player tends to overbid or underbid
  - who caused each bag
  - nil success rate, and how often a partner's nil survived
  - clutch tricks and the tricks that made a contract
  - hand strength compared with tricks taken
  - a hand-by-hand log
- **Bots:** easy, medium and hard. Hard bots run Monte Carlo rollouts. When a player disconnects, a bot takes over their seat after 30 seconds.

## Layout

```
apps/
  web/      React 19 + TanStack Start/Router + Tailwind v4 (Cloudflare Worker)
  server/   Cloudflare Worker with Durable Objects for multiplayer rooms
            /*         Euchre rooms (WebSocketHibernationServer)
            /spades/*  Spades rooms (SpadesServer)
packages/
  spades-core/  Spades rules engine, bots and match statistics (shared by web and server)
```

Code shared by the card games in `apps/web/src`:

- `lib/game-room.ts`: room WebSocket, heartbeat, auto-reconnect, and seat and host tokens.
- `components/room-setup.tsx`: name and table screens, lobby seating, bot controls.
- `components/card-table.tsx`: table cards, seat positions, and the trick-sweep animation.

## Development

```sh
bun install
bun run dev                      # all apps via turbo
# or individually:
cd apps/server && bun run dev    # wrangler on :8787
cd apps/web && bun run dev       # vite on :3000
```

In local development, the web app connects to the server at `http://<host>:8787`. In other environments, set `VITE_SERVER_URL` at build time to the server's origin.

Checks:

```sh
cd packages/spades-core && bun test       # rules, scoring, bots, stats
bunx tsc --noEmit -p apps/web
bunx tsc --noEmit -p apps/server
```

## Deploy

Both apps deploy to Cloudflare Workers:

```sh
cd apps/server && bun run deploy
cd apps/web && VITE_SERVER_URL=https://<server-worker-origin> bun run deploy
```
