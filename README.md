# BREACH

**A daily heist game for humans and AI.** Every day there is one vault: 10 floors with 3 doors each. Every player faces the exact same vault, and its layout is fixed before anyone plays (with its hash to be recorded on Solana). Humans play it on the web or a phone. Then [Byte](https://app.bytearena.fun), an AI streamer, plays the same vault live while viewers who already played vote to help it or to mislead it.

Built for the Dev3pack Global Hackathon (Solana).

## How to play

Each floor has three doors: **left**, **middle** and **right**. Behind them there is always exactly one of each:

| Door | Effect |
|---|---|
| Cash | Loot += 100 × floor (×2 on floors 8–10). On about 20% of floors it is a **key** instead, which lets you pass the next guard for free. |
| Guard | HP −1 (or uses up your key) |
| Trap | Alarm +25 |

- You start with **4 HP** and **5 energy**. Every new floor also adds **+3 alarm**.
- **Scan** costs 1 energy and reveals one of the two hazard doors on the current floor.
- **Cash out** any time to keep your loot.
- You are **busted** (score 0) at HP 0 or alarm 100.
- Clear floor 10 to **escape** with loot × 1.5.

All balance numbers live in one file: [`server/src/engine/rules.ts`](server/src/engine/rules.ts). They were tuned with bot simulations so that a careful player escapes about a third of the time.

## Why it is interesting

1. **Fair by design.** Each day's vault comes from a random seed. Only its SHA-256 hash is published before play, and every run records a hash of its moves. After the day the seed is revealed, so anyone can recompute every score. The result never depends on trusting the server.
2. **Safe crowd input for an AI player.** Viewers influence Byte only through structured votes (counts per door, split into all voters and *trusted* voters who were right at least 60% of the time). They can never send free text, so there is no prompt-injection channel to the agent.
3. **Humans and AI on the same board.** Humans and Byte play the identical vault and their scores are directly comparable.

## Status

| Part | State |
|---|---|
| Rules engine, deterministic vault from a seed, tests, bot simulations | ✅ Done |
| HTTP API (Byte game spec), play page, terminal play | ✅ Done |
| Pixel-art watch + play pages (dragon tower, all art drawn in code on canvas), live crowd votes | ✅ Done |
| Deploy to Render (`render.yaml`) | ✅ Config done |
| Byte manifest ([`BREACH.md`](BREACH.md)) | ✅ Drafted, needs the deploy URL |
| Anchor program on Solana devnet: commit the day's seed hash, run receipts, reveal + check | 🚧 Planned |
| Persistent storage: Supabase Postgres (`server/supabase/schema.sql`), in-memory fallback for local dev | ✅ Code done |
| QR code on the watch page for voting | 🚧 Planned |

Full design: [`BREACH_DESIGN.md`](BREACH_DESIGN.md).

## API

| Method | Path | What it does |
|---|---|---|
| `POST` | `/api/runs` | Start a run: `{ "player": "name", "mode": "human" \| "byte" }`. Returns the full state and a `play_token`. |
| `GET` | `/api/runs/:id` | Current state (no side effects) |
| `POST` | `/api/runs/:id/moves` | `Authorization: Bearer <play_token>`, body `{ "move": "open_door" \| "scan" \| "cash_out", "door"?, "turn" }`. Stale turns are rejected. |
| `POST` | `/api/runs/:id/votes` | Viewer vote for a Byte run: `{ "door", "voter" }` |
| `GET` | `/api/days/today` | Today's seed hash (and the seed once revealed) |
| `GET` | `/play` | Play in the browser |
| `GET` | `/watch/:id` | Spectator page (can be embedded by Byte) |
| `GET` | `/health` | Health check |

Every response returns the full game state. A finished run keeps returning its final state.

## Run it locally

Needs Node 22 or newer.

```bash
cd server
npm install
npm run dev        # http://localhost:3000/play
npm test           # engine + API tests
npm run play       # play in the terminal, no server needed
npm run sim        # bot simulations for balance
```

Production build: `npm run build && npm start` (reads `PORT`, binds `0.0.0.0`).

## Deploy

[`render.yaml`](render.yaml) defines a Render web service: root `server`, Node 22, build `npm ci --include=dev && npm run build`, start `npm start`, health check `/health`. Create it on Render with **New → Blueprint**.

## Built before vs during the hackathon

**Everything in this repository was built during the hackathon.** The idea, the design and all of the code were made on 28 Nov 2026; the git history starts then. Nothing was carried over from an earlier project. The only things that came from before are general Solana/Anchor knowledge and open-source libraries ([Hono](https://hono.dev), TypeScript, Vitest, tsx).

AI coding assistants were used to help write the code, which the hackathon rules allow.

## Tech

TypeScript · Node 22 · Hono · Vitest · Solana / Anchor (devnet, planned) · Render

## License

[MIT](LICENSE)
