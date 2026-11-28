# BREACH

**A daily heist game for humans and AI.** Every day there is one vault: 10 floors with 3 doors each. Every player faces the exact same vault, and its layout is sealed on Solana before anyone plays. Humans play it on the web or a phone. Then [Byte](https://app.bytearena.fun), an AI streamer, plays the same vault live while viewers who already played vote to help it or to mislead it.

Built for the Dev3pack Global Hackathon (Solana).

- **Play:** https://breach-nufi.onrender.com/play
- **Solana program (devnet):** [`D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq`](https://explorer.solana.com/address/D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq?cluster=devnet)
- **Byte manifest:** [`BREACH.md`](BREACH.md)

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
| Deployed on Render, runs stored in Supabase Postgres (survive restarts) | ✅ Live |
| Byte manifest ([`BREACH.md`](BREACH.md)) | ✅ Done |
| Anchor program on devnet: seal each day, a receipt per run, reveal checked on-chain | ✅ Live |
| `verify` script: anyone can re-check a score against Solana | ✅ Done |
| QR code on the watch page for voting | 🚧 In progress |

Full design: [`BREACH_DESIGN.md`](BREACH_DESIGN.md).

## On Solana: how a score can be checked without trusting us

The program is in [`program/programs/breach/src/lib.rs`](program/programs/breach/src/lib.rs) (Anchor, devnet).

| Step | When | On-chain |
|---|---|---|
| `commit_day(day, sha256(seed))` | Before the day's first run | Creates the `VaultDay` PDA `["day", day]`. It can never be replaced, so the vault is fixed before anyone plays. |
| `record_run(run_id, score, outcome, sha256(moves), …)` | When a run ends | Creates the `RunReceipt` PDA `["run", run_id]` (write-once) and updates the day's best human / Byte scores. The tx is shown in the run state as `result.receipt_tx`. |
| `reveal_day(day, seed)` | After the day is over | The **program** checks `sha256(seed) == seed_hash` before storing the seed. |

Only the server's authority key (stored in the `Config` PDA) can write. After a day is revealed, anyone can run:

```bash
cd server && npm install
npm run verify -- <run_id>
```

It reads the receipt and the vault from Solana, fetches the run's move log from the API (`/api/runs/:id/replay`, published only after the reveal), checks both hashes, replays the moves with the game engine on the revealed seed, and compares the outcome, score and floors with the on-chain receipt.

Note: vault 20261128 was sealed with a test seed while the program was being set up, so that one day cannot be revealed. Vaults from 20261129 on are sealed by the live server.

Program tests (LiteSVM, no validator): `cd program && anchor build && cargo test` — tamper cases included (replacing a sealed day, wrong seed on reveal, a stranger posting a fake score, overwriting a receipt).

## Architecture

```
Browser / phone ──┐                         ┌── Supabase Postgres (runs, days, votes)
Byte (AI agent) ──┼── Hono API on Render ───┤
Viewers (votes) ──┘    (game engine)        └── Solana devnet: breach program
                                                (seal day → receipts → reveal)
```

## API

| Method | Path | What it does |
|---|---|---|
| `POST` | `/api/runs` | Start a run: `{ "player": "name", "mode": "human" \| "byte" }`. Returns the full state and a `play_token`. |
| `GET` | `/api/runs/:id` | Current state (no side effects) |
| `POST` | `/api/runs/:id/moves` | `Authorization: Bearer <play_token>`, body `{ "move": "open_door" \| "scan" \| "cash_out", "door"?, "turn"? }`. `turn` is optional; if sent, stale turns are rejected. |
| `POST` | `/api/runs/:id/votes` | Viewer vote for a Byte run: `{ "door", "voter" }` |
| `GET` | `/api/days/today` | Today's seed hash, the seed once revealed, and the on-chain vault account |
| `GET` | `/api/runs/:id/replay` | The run's move log, only after its day is revealed (for `verify`) |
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

Environment (all optional; without them it runs fully in memory and off-chain). Copy `server/.env.example` to `server/.env`:

| Variable | What |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Store runs in Supabase. Create the tables with [`server/supabase/schema.sql`](server/supabase/schema.sql). |
| `BREACH_AUTHORITY_KEY` | Devnet keypair (JSON array) that signs `commit_day` / `record_run`. On-chain writes need the Supabase store. |
| `SOLANA_RPC_URL`, `BREACH_PROGRAM_ID` | Defaults: devnet, the deployed program. |

Operator scripts: `npm run chain:init` (one-time, sets the authority), `npm run reveal -- <YYYYMMDD>` (after a day ends).

## Deploy

[`render.yaml`](render.yaml) defines a Render web service: root `server`, Node 22, build `npm ci --include=dev && npm run build`, start `npm start`, health check `/health`. Create it on Render with **New → Blueprint**, then set the secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `BREACH_AUTHORITY_KEY`) in the Environment tab; they are never in git.

Program: `cd program && anchor build && anchor deploy --provider.cluster devnet --provider.wallet <devnet keypair>`, then `npm run chain:init` in `server`.

## Built before vs during the hackathon

**Everything in this repository was built during the hackathon (28–29 Nov 2026); the git history starts then.** That covers the idea, the design, the game engine, the API, the pixel art (drawn in code, no image assets), the Supabase store, the Anchor program and the verify script. Nothing was carried over from an earlier project. The only things that came from before are general Solana/Anchor knowledge and open-source libraries ([Hono](https://hono.dev), TypeScript, Vitest, tsx, Anchor, LiteSVM, @solana/web3.js, @supabase/supabase-js).

AI coding assistants were used to help write the code, which the hackathon rules allow.

## Tech

TypeScript · Node 22 · Hono · Vitest · Supabase Postgres · Solana / Anchor 1.2 (devnet) · @solana/web3.js v3 · LiteSVM · Render

## License

[MIT](LICENSE)
