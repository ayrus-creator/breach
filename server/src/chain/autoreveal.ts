// Automatic seed reveal: once a UTC day is over (plus a short grace period so runs that were
// mid-play at midnight can finish and get their receipts), publish that day's seed on-chain with
// reveal_day and mark it revealed in the store, which opens /api/runs/:id/replay for `verify`.
//
// Safe to call as often as you like (idempotent):
//   - day not in the store, already revealed, or never committed on-chain -> nothing is sent
//   - committed seed_hash != sha256(stored seed) (e.g. 20261128, sealed with a test seed) -> skipped, warned once
//   - already revealed on-chain (another instance / the manual script did it) -> only the store is updated
// Only one reveal runs at a time per process; the program itself rejects a second reveal of the same day.
import type { Store } from "../store/store.js";
import { utcDay } from "../api/app.js";

export type RevealChain = {
  readDay(day: number): Promise<{ seed_hash: string; revealed: boolean } | null>;
  revealDay(day: number, seedHex: string): Promise<string>;
  explorerTx?(sig: string): string;
};

export type AutoRevealOptions = {
  store: Store;
  chain: RevealChain;
  /** Wait this long after UTC midnight before revealing the day that just ended. Default 15 min. */
  graceMs?: number;
  now?: () => Date;
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
};

/** The most recent UTC day that ended at least `graceMs` ago. */
export function dayToReveal(now: Date, graceMs: number) {
  return utcDay(new Date(now.getTime() - graceMs - 24 * 3600 * 1000));
}

export function createAutoRevealer(opts: AutoRevealOptions) {
  const { store, chain } = opts;
  const graceMs = opts.graceMs ?? 15 * 60 * 1000;
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? ((m) => console.log(m));
  const warn = opts.warn ?? ((m) => console.warn(m));
  const done = new Set<number>(); // days settled in this process (revealed, or nothing to do)
  let running: Promise<void> | null = null;

  async function revealOnce(day: number) {
    if (done.has(day)) return;
    const d = await store.getDay(day);
    if (!d || d.revealed) { done.add(day); return; }
    const onchain = await chain.readDay(day);
    if (!onchain) { done.add(day); warn(`[reveal] day ${day} was never committed on-chain; not revealing.`); return; }
    if (onchain.seed_hash !== d.seed_hash) {
      done.add(day);
      warn(`[reveal] day ${day}: on-chain seed_hash does not match the stored seed (test-sealed day?); skipped.`);
      return;
    }
    if (!onchain.revealed) {
      const sig = await chain.revealDay(day, d.seed);
      log(`[reveal] day ${day} revealed on-chain: ${chain.explorerTx ? chain.explorerTx(sig) : sig}`);
    } else log(`[reveal] day ${day} was already revealed on-chain`);
    await store.markRevealed(day);
    done.add(day);
    log(`[reveal] day ${day} marked revealed; move logs are public at /api/runs/<id>/replay`);
  }

  /** Reveal the previous UTC day if it is due. Never throws; a failure is retried on the next tick. */
  function tick(): Promise<void> {
    if (running) return running;
    const day = dayToReveal(now(), graceMs);
    running = revealOnce(day)
      .catch((e) => warn(`[reveal] day ${day} failed (will retry): ${(e as Error).message}`))
      .finally(() => { running = null; });
    return running;
  }

  return { tick, dayToReveal: () => dayToReveal(now(), graceMs) };
}
