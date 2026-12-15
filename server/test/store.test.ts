// Store tests. The contract suite runs against the in-memory store always, and against Supabase when
// SUPABASE_URL + SUPABASE_SERVICE_KEY are set (e.g. `set -a; . ./.env; set +a; npm test`).
// The restart test starts the real server process, makes a run, kills the server, starts it again
// and checks the run is still there and still playable.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { newRun } from "../src/engine/engine.js";
import { MemoryStore } from "../src/store/memory.js";
import { SupabaseStore } from "../src/store/supabase.js";
import { pickStore } from "../src/store/pick.js";
import type { Store } from "../src/store/store.js";

const URL_ = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_KEY;
const haveSupabase = Boolean(URL_ && KEY);
const TEST_DAY = 19990101; // a fake day, far from real vaults
const tag = "t" + Math.random().toString(36).slice(2, 8);

const stores: [string, () => Store, boolean][] = [
  ["memory", () => new MemoryStore(), true],
  ["supabase", () => new SupabaseStore(URL_!, KEY!), haveSupabase],
];

for (const [name, make, enabled] of stores) {
  describe.skipIf(!enabled)(`${name} store contract`, () => {
    let store: Store;
    beforeAll(() => { store = make(); });
    const id = `${tag}-${name}-1`;

    it("days: first caller wins", async () => {
      const a = await store.getOrCreateDay(TEST_DAY, () => ({ day: TEST_DAY, seed: "s1", seed_hash: "h1", revealed: false }));
      const b = await store.getOrCreateDay(TEST_DAY, () => ({ day: TEST_DAY, seed: "s2", seed_hash: "h2", revealed: false }));
      expect(b).toEqual(a);
      expect(await store.getDay(TEST_DAY)).toEqual(a);
    });

    it("runs: create, read, compare-and-set save", async () => {
      const run = newRun({ run_id: id, player: "store-test", mode: "byte", day: TEST_DAY, seed: "seed-" + tag });
      await store.createRun({ run, token_hash: "th" });
      const got = await store.getRun(id);
      expect(got).toEqual({ run, token_hash: "th" });
      expect(await store.getRun(id + "-missing")).toBeNull();

      const next = { ...run, turn: 1, floor: 2, loot: 100 };
      expect(await store.saveRun(next, 0)).toBe(true);
      expect(await store.saveRun({ ...next, loot: 999 }, 0)).toBe(false); // stale: someone already moved
      expect((await store.getRun(id))!.run).toEqual(next);
    });

    it("votes and voter stats", async () => {
      await store.putVote(id, 1, `${tag}a`, "left");
      await store.putVote(id, 1, `${tag}a`, "right"); // replaces
      await store.putVote(id, 1, `${tag}b`, "middle");
      expect(Object.fromEntries(await store.getVotes(id, 1))).toEqual({ [`${tag}a`]: "right", [`${tag}b`]: "middle" });
      await store.addVoterResults(new Map([[`${tag}a`, true], [`${tag}b`, false]]));
      await store.addVoterResults(new Map([[`${tag}a`, true]]));
      const st = await store.getVoterStats([`${tag}a`, `${tag}b`, `${tag}c`]);
      expect(st.get(`${tag}a`)).toEqual({ right: 2, total: 2 });
      expect(st.get(`${tag}b`)).toEqual({ right: 0, total: 1 });
      expect(st.get(`${tag}c`)).toEqual({ right: 0, total: 0 });
    });
  });
}

it("without Supabase env vars the server falls back to the in-memory store", async () => {
  const { kind, store } = await pickStore({});
  expect(kind).toBe("memory");
  expect(store).toBeInstanceOf(MemoryStore);
});

describe.skipIf(!haveSupabase)("restart", () => {
  let proc: ChildProcess | null = null;
  const port = 4100 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  const created: string[] = [];

  const boot = async () => {
    proc = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" }, stdio: "pipe" });
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base + "/health")).ok) return; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("server did not start");
  };
  const kill = async () => {
    const p = proc!;
    proc = null;
    await new Promise<void>((r) => { p.once("exit", () => r()); p.kill("SIGTERM"); });
  };

  afterAll(async () => {
    if (proc) await kill();
    const db = createClient(URL_!, KEY!, { auth: { persistSession: false } });
    await db.from("votes").delete().like("run_id", `${tag}%`);
    await db.from("voter_stats").delete().like("voter", `${tag}%`);
    if (created.length) await db.from("runs").delete().in("run_id", created);
    await db.from("runs").delete().like("run_id", `${tag}-%`);
    await db.from("days").delete().eq("day", TEST_DAY);
    if (created.length) await db.from("sessions").delete().in("session_id", created);
  });

  it("a Byte session (and its run) survives a server restart and can keep playing", { timeout: 60_000 }, async () => {
    await boot();
    expect(await (await fetch(base + "/health")).json()).toEqual({ ok: true, store: "supabase" });
    const s = await (await fetch(base + "/api/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ player: "restart-test", mode: "byte" }) })).json();
    created.push(s.run_id, s.current_run_id);
    const auth = { "Content-Type": "application/json", Authorization: "Bearer " + s.play_token };
    const moved = await (await fetch(`${base}/api/runs/${s.run_id}/moves`, { method: "POST", headers: auth, body: JSON.stringify({ move: "scan" }) })).json();
    expect(moved.turn).toBe(1);

    await kill();
    await boot(); // brand-new process: nothing left in memory

    const after = await (await fetch(`${base}/api/runs/${s.run_id}`)).json();
    expect(after).toEqual(moved);
    const out = await (await fetch(`${base}/api/runs/${s.run_id}/moves`, { method: "POST", headers: auth, body: JSON.stringify({ move: "cash_out" }) })).json();
    expect(out.error).toBeNull();
    expect(out.status).toBe("intermission"); // marathon: the run ended, the session goes on
    expect(out.last_result).toMatchObject({ run_id: s.current_run_id, status: "cashed_out" });
    await kill();
  });
});
