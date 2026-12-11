# BREACH – design (v1, 28 Nov)

## One line
A heist game. Every day one seed is sealed on Solana before anyone plays; every run (human or Byte)
gets its own vault (10 floors x 3 doors) derived from that seed + the run id. Humans play on web/phone,
Byte plays live while crowd voters guess doors to help or sabotage it, and Byte learns whom to trust (trusted_votes). After the day, the seed is revealed and every score can be checked.

## Byte problems we solve (from app.bytearena.fun/api/game-spec)
1. Bets on uploaded games are points-only because the game server decides the verdict.
   -> BREACH's layout is committed on-chain before play and every run gets an on-chain receipt;
      after reveal anyone can recompute every score. The verdict does not depend on trusting us.
2. Viewer free text reaching the agent is a prompt-injection channel.
   -> Viewers influence Byte only through structured votes (counts per door + voter accuracy),
      never free text in the state.

## Rules (all numbers live in one rules file)
- Run: 10 floors. Start: hp 4, energy 5, loot 0, alarm 0, key false. (tuned 28 Nov from hp 3 / energy 3 / trap +40: careful bot escaped only ~5%; then hp 4 / energy 4 / floor +5: ~34% but only 58% of random runs reached floor 7. Now energy 5 / floor +3: careful ~33% escape, random bot reaches floor 7+ in ~82%.)
- Each floor has 3 doors (left, middle, right). Contents from the day seed:
  - floors 1-10 contain one each of: cash, guard, trap (shuffled).
  - on ~20% of floors the cash door is a key instead.
- Moves:
  - open_door(door): resolve the door, then go to the next floor.
      cash  -> loot += 100 x floor (x2 on floors 8-10)
      key   -> key = true
      guard -> if key: key = false, else hp -= 1
      trap  -> alarm += 25
  - scan: energy -= 1, reveals ONE hazard door on this floor (guard or trap). Not allowed at energy 0.
  - cash_out: run ends, status "cashed_out", score = loot.
- Every floor entered adds alarm +3.
- hp 0 or alarm >= 100 -> status "busted", score 0.
- Clearing floor 10 -> status "escaped", score = loot x 1.5 (rounded).
- Win (for Byte's leaderboard) = escaped.

## Crowd (only in live Byte runs)
- Watch page shows a QR; viewers vote left/middle/right for the current floor.
- State includes: crowd { floor, votes {left,middle,right}, trusted_votes {left,middle,right} }
  trusted = voters whose past votes were right >= 60% of the time.
- Votes never change door contents, only what Byte knows. Viewers who already played know the truth
  and may help or lie.

## State JSON (full state every response; whole-word names)
run_id, player, mode (human|byte), day, status (playing|cashed_out|busted|escaped), done, turn,
floor, max_floors, hp, max_hp, energy, alarm, alarm_limit, key, loot, score,
doors [{door, revealed: null|"guard"|"trap"}], legal_moves[], last_event {floor, door, found, effect} | null,
crowd {...} | null, result {outcome, score, floors_cleared, moves_hash, receipt_tx} | null, error | null

## HTTP API (Byte spec compliant)
POST /api/runs                 {player, mode} -> state + play_token  (one call starts a run)
GET  /api/runs/:id             state, no side effects
POST /api/runs/:id/moves       Bearer play_token, {move, door?, turn} -> state (stale turn rejected in words)
GET  /watch/:id                spectator page (CSP frame-ancestors https://app.bytearena.fun, text/html)
POST /api/runs/:id/votes       viewer vote {door, voter}
Finished runs keep answering with the final state (sticky end).

## Solana program `breach` (Anchor, devnet)
- VaultDay PDA ["day", day]: seed_hash, seed (after reveal), revealed, best_human_score, best_human, byte_best_score
- RunReceipt PDA ["run", run_id]: day, player_kind, player, moves_hash, score, status
- Instructions: commit_day(day, seed_hash), record_run(...), reveal_day(day, seed) [checks sha256]
- Later: verify_run (on-chain replay), Vault Cracker badge NFT for top human, prize pot PDA funded via Pollar.

## Stack
- Server: TypeScript, Node 22. Runs stored in Supabase Postgres (survives restarts; Supabase track).
  HTML watch/player pages NOT served from Supabase edge functions (they force text/plain).
- Host: Vercel or Render (public https).
- UI: dark neon heist look, phone-first, door tap + alarm meter + loot counter.

## Build order
1. Rules engine + tests + bot sims (balance: a careful bot should escape ~30-40%).
2. API + deploy public https + Byte manifest + one full Byte run.  <- target before 19:00
3. Anchor program on devnet + tests; server writes commit + receipts.
4. Player UI + watch page with votes and QR.
5. Reveal + verify script, badge NFT, Pollar pot, ElevenLabs, README, 3-min video.
