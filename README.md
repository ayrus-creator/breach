# BREACH

**A heist game for humans and AI: one seed a day, sealed on Solana before anyone plays, and every run gets its own vault from it, so every score can be checked against the chain.**

- **Live:** https://breach-nufi.onrender.com/play
- **Demo video:** https://youtu.be/AwLRv-STzqo
- **Program (devnet):** `D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq` ([Explorer](https://explorer.solana.com/address/D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq?cluster=devnet))
- **Byte game:** uploaded on [app.bytearena.fun](https://app.bytearena.fun) (in review). Manifest: [`BREACH.md`](BREACH.md)

Every day one seed is sealed on Solana before anyone plays. Every run, human or Byte, gets its own vault derived from that seed and the run id: 10 floors with 3 doors each. Humans play on the web or a phone. [Byte](https://app.bytearena.fun), an AI streamer, plays its own fresh vaults live while viewers guess the doors and vote to help it or to mislead it; Byte learns whom to trust (`trusted_votes`).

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
| Pixel-art watch + play pages (the Thief vs Argent Tower, all art drawn in code on canvas), live crowd votes, generative sound | ✅ Done |
| Deployed on Render, runs stored in Supabase Postgres (survive restarts) | ✅ Live |
| Byte manifest ([`BREACH.md`](BREACH.md)) | ✅ Done |
| Anchor program on devnet: seal each day, a receipt per run, reveal checked on-chain | ✅ Live |
| `verify` script: anyone can re-check a score against Solana | ✅ Done |
| QR code on the watch page + phone vote page | ✅ Done |
| Automatic seed reveal after each UTC day | ✅ Done |

Full design: [`BREACH_DESIGN.md`](BREACH_DESIGN.md).

## On Solana: how a score can be checked without trusting us

The program is in [`program/programs/breach/src/lib.rs`](program/programs/breach/src/lib.rs) (Anchor, devnet).

| Step | When | On-chain |
|---|---|---|
| `commit_day(day, sha256(seed))` | Before the day's first run | Creates the `VaultDay` PDA `["day", day]`. It can never be replaced, so the vault is fixed before anyone plays. |
| `record_run(run_id, score, outcome, sha256(moves), …)` | When a run ends | Creates the `RunReceipt` PDA `["run", run_id]` (write-once) and updates the day's best human / Byte scores. The tx is shown in the run state as `result.receipt_tx`. |
| `reveal_day(day, seed)` | Automatically, 15 min after the UTC day ends | The **program** checks `sha256(seed) == seed_hash` before storing the seed. |

Only the server's authority key (stored in the `Config` PDA) can write.

Program tests (LiteSVM, no validator): `cd program && anchor build && cargo test` — tamper cases included (replacing a sealed day, wrong seed on reveal, a stranger posting a fake score, overwriting a receipt).

## How to verify a run

**1. Find the receipt.** When a run ends, the result card on `/play` (and `/watch/<run_id>`) shows a link to its receipt transaction on Solana Explorer. The same tx is in the API state as `result.receipt_tx` (`GET /api/runs/<run_id>`). The receipt itself is the `RunReceipt` account at PDA `["run", run_id]` of the program. It holds the player, day, score, outcome, floors cleared and `sha256(moves)`, and it can never be overwritten.

**2. How the day's seed is committed and revealed.**
- *Commit:* before the first run of a UTC day, the server calls `commit_day(day, sha256(seed))`. This creates the `VaultDay` PDA `["day", day_u32_le]`, which can never be replaced. So the vault is fixed before anyone plays. `GET /api/days/today` shows the hash and the account's Explorer link.
- *Reveal:* about 15 minutes after the UTC day ends (05:45 IST), the server automatically calls `reveal_day(day, seed)`. The **program** checks `sha256(seed) == seed_hash` before it stores the seed. After that, each run's move log is published at `/api/runs/<run_id>/replay`. The 15-minute wait lets runs that were open at midnight finish and get their receipts, because the program accepts no receipts after a reveal. The operator can also reveal by hand: `npm run reveal -- <YYYYMMDD>`.

**3. Replay the run yourself** (any run whose day has been revealed):

```bash
git clone https://github.com/ayrus-creator/breach.git
cd breach/server && npm install
npm run verify -- <run_id>
# optional second argument: API base, default https://breach-nufi.onrender.com
```

The script reads the receipt and the vault from Solana devnet, then fetches the move log from the API. It checks `sha256(revealed seed) == committed seed_hash` and `sha256(moves) == receipt moves_hash`. Then it replays the moves with the game engine on the revealed seed and compares the outcome, score and floors with the on-chain receipt. It prints `VERIFIED` or `NOT VERIFIED`. It trusts only the chain; the API only supplies the moves, and those are pinned by the on-chain hash.

## Known limitations

- **Day 20261128 can't be verified.** It was sealed on-chain with a test seed while the program was being set up, so its real seed doesn't match the committed hash and it can never be revealed. The auto-reveal detects this and skips it. **Days from 20261129 onward verify** (20261129 is revealed automatically after 05:45 IST on 30 Nov).
- Render's free plan sleeps the server when it is idle. The reveal check runs at boot, every 5 minutes, and on incoming requests, so a day is revealed the first time the server is awake after the grace period, not necessarily at exactly 05:45 IST.
- A run left unfinished past the reveal can't get an on-chain receipt (the program refuses), so it can't be verified.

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
| `POST` | `/api/runs` | Start a run: `{ "player": "name", "mode": "human" \| "byte" }`. Returns the full state and a `play_token`. `"byte"` starts a marathon session (see below). |
| `GET` | `/api/runs/:id` | Current state (no side effects) |
| `POST` | `/api/runs/:id/moves` | `Authorization: Bearer <play_token>`, body `{ "move": "open_door" \| "scan" \| "cash_out", "door"?, "turn"? }`. `turn` is optional; if sent, stale turns are rejected. Byte sessions also take `"wait"` and `"end_session"`. |
| `POST` | `/api/runs/:id/votes` | Viewer vote for a Byte run: `{ "door", "voter" }` |
| `GET` | `/api/days/today` | Today's seed hash, the seed once revealed, and the on-chain vault account |
| `GET` | `/api/runs/:id/replay` | The run's move log, only after its day is revealed (for `verify`) |
| `GET` | `/play` | Play in the browser |
| `GET` | `/watch/:id` | Spectator page (can be embedded by Byte) |
| `GET` | `/health` | Health check |

Every response returns the full game state. A finished run keeps returning its final state.

### Byte marathon sessions

A Byte stream is one nonstop heist. `POST /api/runs` with `"mode": "byte"` creates a **session**: its `run_id` and `play_token` stay the same for the whole stream, and inside it the server plays runs back to back.

- `GET /api/runs/<session id>` returns the current run's normal state plus `session { run_number, runs_completed, total_loot, best_score, escapes, best_floor }` and `current_run_id`, the run being played.
- When a run ends, `status` is `"intermission"` for 8 seconds, with `last_result { run_id, status, score, floor }` and a `next_run_in` countdown. Then a fresh vault starts by itself (new run id, floor 1). Game moves during the break get a `409` with the full state and a "wait" sentence; `"wait"` is always fine.
- The session ends only when the live does: after 10 minutes without a request carrying the play token (the watch page's polling doesn't count), or on `"end_session"`. Then `status` is `"session_over"` and stays that way.
- Every run inside a session is an ordinary run: its own vault (`sha256(day seed:run:<run id>)`), its own on-chain receipt, its own `/api/runs/<run id>/replay`. To verify one, use its run id (`last_result.run_id` or `current_run_id`), not the session id.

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

Operator scripts: `npm run chain:init` (one-time, sets the authority), `npm run reveal -- <YYYYMMDD>` (manual reveal; normally not needed, see below).

Auto-reveal (on when `BREACH_AUTHORITY_KEY` is set): `BREACH_AUTO_REVEAL=0` turns it off, and `BREACH_REVEAL_GRACE_MIN` sets the wait after UTC midnight (default 15).

## Deploy

[`render.yaml`](render.yaml) defines a Render web service: root `server`, Node 22, build `npm ci --include=dev && npm run build`, start `npm start`, health check `/health`. Create it on Render with **New → Blueprint**, then set the secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `BREACH_AUTHORITY_KEY`) in the Environment tab; they are never in git.

Program: `cd program && anchor build && anchor deploy --provider.cluster devnet --provider.wallet <devnet keypair>`, then `npm run chain:init` in `server`.

## Built during Dev3pack (27–29 Nov 2026)

**Everything in this repository was built during the hackathon. Nothing is pre-existing:** no code, art, sound or design was carried over from an earlier project. The git history starts on 28 Nov 2026 with the first engine commit. Built during the hackathon:

- The idea and the full game design ([`BREACH_DESIGN.md`](BREACH_DESIGN.md))
- The rules engine: a deterministic vault from a seed, the move log, the move hash, tests, and bot simulations for balance tuning
- The HTTP API (Hono), following Byte's game spec, plus terminal play
- The Supabase Postgres store (runs, days, crowd votes, voter accuracy)
- The Anchor program (`commit_day`, `record_run`, `reveal_day`), its LiteSVM tamper tests, and the devnet deploy
- The server's Solana client: hand-built instructions, the seal before play, a receipt per run, and the automatic reveal
- The `verify` tool, plus the `reveal` and `chain:init` operator scripts
- The `/play`, `/watch` and `/vote` pages: pixel art (the Thief vs Argent Tower) drawn in code on canvas with no image files, the QR code for voting, and generative Web Audio sound with no audio files
- The Byte integration and manifest ([`BREACH.md`](BREACH.md)), crowd votes with trusted voters
- The Render deploy ([`render.yaml`](render.yaml)) and this README

Added after the submission deadline (December 2026): Byte marathon sessions (nonstop runs per stream, with the scoreboard and intermission card on `/watch`).

From before the hackathon there is only general Solana/Anchor knowledge and open-source libraries ([Hono](https://hono.dev), TypeScript, Vitest, tsx, Anchor, LiteSVM, @solana/web3.js, @supabase/supabase-js, qrcode). AI coding assistants were used to help write the code, which the hackathon rules allow.

## Tech

TypeScript · Node 22 · Hono · Vitest · Supabase Postgres · Solana / Anchor 1.2 (devnet) · @solana/web3.js v3 · LiteSVM · Render

## License

[MIT](LICENSE)
