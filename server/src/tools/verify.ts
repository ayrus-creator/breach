// Check any BREACH run without trusting the server:
//   npm run verify -- <run_id> [api base, default https://breach-nufi.onrender.com]
// 1. read the run's receipt and its day from Solana   2. fetch the move log from the API
// 3. check sha256(moves) == on-chain moves_hash, and sha256(on-chain seed) == on-chain seed_hash
// 4. replay the moves with the BREACH engine on the on-chain seed and compare the score with the receipt.
//    Byte runs (from day 20261211) replay on their own vault, sha256(seed:run:<run_id>); human runs on the day seed.
//    The vault kind comes from mode + day (vaultKindFor), never from the API.
import { BreachChain } from "../chain/solana.js";
import { replay, movesHash, vaultKindFor, FRESH_BYTE_VAULTS_FROM_DAY } from "../engine/engine.js";
import { seedHash } from "../engine/layout.js";

const runId = process.argv[2];
const api = (process.argv[3] ?? "https://breach-nufi.onrender.com").replace(/\/$/, "");
if (!runId) throw new Error("usage: npm run verify -- <run_id> [api base]");

const chain = await BreachChain.readOnly(process.env.SOLANA_RPC_URL, process.env.BREACH_PROGRAM_ID);
const ok = (b: boolean, msg: string) => { console.log(`${b ? "OK  " : "FAIL"} ${msg}`); if (!b) process.exitCode = 1; return b; };

const receipt = await chain.readReceipt(runId);
if (!ok(!!receipt, `on-chain receipt for run ${runId}`)) process.exit(1);
const day = await chain.readDay(receipt!.day);
ok(!!day, `vault ${receipt!.day} committed on-chain`);
if (!ok(!!day?.revealed, "vault seed revealed on-chain")) process.exit(1);
ok(seedHash(day!.seed) === day!.seed_hash, "sha256(revealed seed) == committed seed_hash");

const r = await fetch(`${api}/api/runs/${runId}/replay`);
const pub = await r.json();
if (!ok(r.ok, `move log from ${api}`)) { console.log(pub.error); process.exit(1); }
ok(movesHash(pub.moves) === receipt!.moves_hash, "sha256(moves) == on-chain moves_hash");

const mode = receipt!.player_kind ? "byte" : "human";
const replayOn = (vault: "daily" | "fresh") =>
  replay({ run_id: runId, player: receipt!.player, mode, day: receipt!.day, seed: day!.seed, vault }, pub.moves);
const matches = (x: ReturnType<typeof replayOn>) =>
  x.status === receipt!.status && x.score === receipt!.score && x.floors_cleared === receipt!.floors_cleared;
let run: ReturnType<typeof replayOn>;
if (mode === "byte" && receipt!.day === FRESH_BYTE_VAULTS_FROM_DAY) {
  // Switch day: fresh Byte vaults went live partway through this UTC day, so Byte runs played before
  // the deploy used the daily vault. Try fresh first, fall back to daily. The moves_hash check above
  // still binds the move log, so this only chooses which layout is replayed, and only on this one day.
  run = replayOn("fresh");
  if (matches(run)) console.log("vault: fresh");
  else { run = replayOn("daily"); console.log("vault: daily (switch-day run before the deploy)"); }
} else {
  run = replayOn(vaultKindFor(mode, receipt!.day));
}
ok(run.status === receipt!.status, `replayed outcome ${run.status} == receipt ${receipt!.status}`);
ok(run.score === receipt!.score, `replayed score ${run.score} == receipt ${receipt!.score}`);
ok(run.floors_cleared === receipt!.floors_cleared, `floors cleared ${run.floors_cleared} == receipt ${receipt!.floors_cleared}`);
console.log(process.exitCode ? "\nNOT VERIFIED" : `\nVERIFIED: ${receipt!.player} scored ${receipt!.score} on vault ${receipt!.day}, checked against Solana.`);
