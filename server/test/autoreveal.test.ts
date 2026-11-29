import { describe, expect, it } from "vitest";
import { createAutoRevealer, dayToReveal } from "../src/chain/autoreveal.js";
import { MemoryStore } from "../src/store/memory.js";
import { seedHash } from "../src/engine/layout.js";

const SEED = "ab".repeat(32);
const at = (iso: string) => () => new Date(iso);

function fakeChain(days: Record<number, { seed_hash: string; revealed: boolean }>) {
  const sent: number[] = [];
  return {
    sent,
    async readDay(day: number) { return days[day] ? { ...days[day] } : null; },
    async revealDay(day: number, seed: string) {
      if (days[day].revealed) throw new Error("AlreadyRevealed");
      if (seedHash(seed) !== days[day].seed_hash) throw new Error("SeedMismatch");
      days[day].revealed = true; sent.push(day); return `SIG${day}`;
    },
  };
}
const quiet = { log: () => {}, warn: () => {} };

describe("auto reveal", () => {
  it("targets the previous UTC day only after the grace period (05:45 IST with 15 min)", () => {
    const g = 15 * 60_000;
    expect(dayToReveal(new Date("2026-11-30T00:14:59Z"), g)).toBe(20261128);
    expect(dayToReveal(new Date("2026-11-30T00:15:00Z"), g)).toBe(20261129);
    expect(dayToReveal(new Date("2026-12-01T00:15:00Z"), g)).toBe(20261130); // month rollover
  });

  it("reveals a finished day once, then is a no-op", async () => {
    const store = new MemoryStore();
    await store.getOrCreateDay(20261129, () => ({ day: 20261129, seed: SEED, seed_hash: seedHash(SEED), revealed: false }));
    const chain = fakeChain({ 20261129: { seed_hash: seedHash(SEED), revealed: false } });
    const logs: string[] = [];
    const r = createAutoRevealer({ store, chain, now: at("2026-11-30T00:20:00Z"), log: (m) => logs.push(m), warn: () => {} });
    await Promise.all([r.tick(), r.tick()]); // concurrent ticks share one attempt
    await r.tick();
    expect(chain.sent).toEqual([20261129]);
    expect((await store.getDay(20261129))!.revealed).toBe(true);
    expect(logs.join("\n")).toContain("SIG20261129");
  });

  it("does nothing before the day is over", async () => {
    const store = new MemoryStore();
    await store.getOrCreateDay(20261129, () => ({ day: 20261129, seed: SEED, seed_hash: seedHash(SEED), revealed: false }));
    const chain = fakeChain({ 20261129: { seed_hash: seedHash(SEED), revealed: false } });
    await createAutoRevealer({ store, chain, now: at("2026-11-29T23:59:00Z"), ...quiet }).tick();
    expect(chain.sent).toEqual([]);
    expect((await store.getDay(20261129))!.revealed).toBe(false);
  });

  it("skips a day whose on-chain hash doesn't match the stored seed (20261128 test seal)", async () => {
    const store = new MemoryStore();
    await store.getOrCreateDay(20261128, () => ({ day: 20261128, seed: SEED, seed_hash: seedHash(SEED), revealed: false }));
    const chain = fakeChain({ 20261128: { seed_hash: "00".repeat(32), revealed: false } });
    const warns: string[] = [];
    const r = createAutoRevealer({ store, chain, now: at("2026-11-29T06:00:00Z"), log: () => {}, warn: (m) => warns.push(m) });
    await r.tick(); await r.tick();
    expect(chain.sent).toEqual([]);
    expect(warns).toHaveLength(1);
    expect((await store.getDay(20261128))!.revealed).toBe(false);
  });

  it("only marks the store when the chain was already revealed (e.g. by the manual script)", async () => {
    const store = new MemoryStore();
    await store.getOrCreateDay(20261129, () => ({ day: 20261129, seed: SEED, seed_hash: seedHash(SEED), revealed: false }));
    const chain = fakeChain({ 20261129: { seed_hash: seedHash(SEED), revealed: true } });
    await createAutoRevealer({ store, chain, now: at("2026-11-30T01:00:00Z"), ...quiet }).tick();
    expect(chain.sent).toEqual([]);
    expect((await store.getDay(20261129))!.revealed).toBe(true);
  });

  it("retries after an RPC failure", async () => {
    const store = new MemoryStore();
    await store.getOrCreateDay(20261129, () => ({ day: 20261129, seed: SEED, seed_hash: seedHash(SEED), revealed: false }));
    const chain = fakeChain({ 20261129: { seed_hash: seedHash(SEED), revealed: false } });
    let fail = true;
    const flaky = { ...chain, async readDay(d: number) { if (fail) { fail = false; throw new Error("rpc down"); } return chain.readDay(d); } };
    const r = createAutoRevealer({ store, chain: flaky, now: at("2026-11-30T00:30:00Z"), ...quiet });
    await r.tick();
    expect(chain.sent).toEqual([]);
    await r.tick();
    expect(chain.sent).toEqual([20261129]);
  });
});
