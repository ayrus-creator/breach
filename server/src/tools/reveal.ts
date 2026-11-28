// Reveal a finished day's seed on-chain (operator only). The program checks sha256(seed) == committed hash.
//   npm run reveal -- 20261129
// Needs the server env: SUPABASE_URL + SUPABASE_SERVICE_KEY (to read the seed) and BREACH_AUTHORITY_KEY.
import { pickStore } from "../store/pick.js";
import { BreachChain } from "../chain/solana.js";
import { utcDay } from "../api/app.js";

const day = Number(process.argv[2]);
if (!Number.isInteger(day)) throw new Error("usage: npm run reveal -- <YYYYMMDD>");
if (day >= utcDay()) throw new Error(`Day ${day} is not over yet (today is ${utcDay()} UTC). Reveal only finished days.`);

const { store, kind } = await pickStore();
if (kind !== "supabase") throw new Error("Set SUPABASE_URL + SUPABASE_SERVICE_KEY: the seed lives in the database.");
const chain = await BreachChain.fromEnv();
if (!chain) throw new Error("Set BREACH_AUTHORITY_KEY.");
const d = await store.getDay(day);
if (!d) throw new Error(`No vault for ${day}.`);

const onchain = await chain.readDay(day);
if (!onchain) throw new Error(`Day ${day} was never committed on-chain.`);
if (!onchain.revealed) {
  const sig = await chain.revealDay(day, d.seed);
  console.log(`revealed on-chain: ${chain.explorerTx(sig)}`);
} else console.log("already revealed on-chain");
await store.markRevealed(day);
console.log(`day ${day} marked revealed; moves are now public at /api/runs/<id>/replay`);
