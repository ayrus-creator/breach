// API server. Local: `npm run dev` -> http://localhost:3000/play
// Production (Render): `npm run build && npm start`. Render sets PORT; we bind 0.0.0.0 so it can reach us.
// Storage: Supabase if SUPABASE_URL + SUPABASE_SERVICE_KEY are set (see store/pick.ts), else in-memory.
import { serve } from "@hono/node-server";
import { createApp } from "./api/app.js";
import { pickStore } from "./store/pick.js";
import { BreachChain } from "./chain/solana.js";
import { createAutoRevealer } from "./chain/autoreveal.js";
import { startKeepAlive } from "./keepAlive.js";

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";
const { store, kind } = await pickStore();
// Only write on-chain with a persistent store: an in-memory seed is lost on restart, so a day sealed
// with it could never be revealed (and it would block the real seed for that day forever).
let chain = await BreachChain.fromEnv();
if (chain && kind !== "supabase" && process.env.BREACH_ALLOW_MEMORY_CHAIN !== "1") {
  console.warn("Solana: BREACH_AUTHORITY_KEY is set but the store is in-memory, so on-chain writes are OFF. Set the Supabase env vars.");
  chain = null;
}
const app = createApp({ store, storeKind: kind, chain });

// Auto-reveal: after each UTC day ends (+ grace, default 15 min) publish its seed with reveal_day.
// Checked at boot, every 5 min, and (throttled to once a minute) on incoming requests, because
// Render's free plan sleeps the service when idle and timers don't run while asleep.
// Disable with BREACH_AUTO_REVEAL=0. Grace in minutes: BREACH_REVEAL_GRACE_MIN.
const revealer = chain && process.env.BREACH_AUTO_REVEAL !== "0"
  ? createAutoRevealer({ store, chain, graceMs: Number(process.env.BREACH_REVEAL_GRACE_MIN ?? 15) * 60_000 })
  : null;
let lastPoke = 0;
const poke = () => {
  if (!revealer || Date.now() - lastPoke < 60_000) return;
  lastPoke = Date.now();
  void revealer.tick();
};
if (revealer) setInterval(poke, 5 * 60_000).unref();
poke();

serve({ fetch: (req, env) => { poke(); return app.fetch(req, env); }, port, hostname }, (info) => {
  console.log(`BREACH API listening on ${hostname}:${info.port}`);
  console.log(`  play:   http://localhost:${info.port}/play`);
  console.log(`  watch:  http://localhost:${info.port}/watch/<run_id>`);
  console.log(`  health: http://localhost:${info.port}/health`);
  console.log(chain ? `Solana: ${chain.cluster}, program ${chain.programId.toBase58()}, authority ${chain.authority.toBase58()}` : "Solana: off (set BREACH_AUTHORITY_KEY to seal days and write receipts).");
  if (revealer) console.log(`Auto-reveal: on (next day due: ${revealer.dayToReveal()})`);
  // Keep the free Render instance awake (it sleeps after 15 idle minutes), so Byte runs start at once.
  startKeepAlive();
  console.log(kind === "supabase" ? "Store: Supabase Postgres (runs survive restarts)." : "Store: in-memory (runs are lost when the server restarts). Set SUPABASE_URL + SUPABASE_SERVICE_KEY to keep them.");
});
