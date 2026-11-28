// Supabase (Postgres) Store: runs, days and votes survive server restarts and redeploys.
// Tables are in supabase/schema.sql. Uses the secret/service key, so it must only ever run on the server.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Run } from "../engine/engine.js";
import type { Door } from "../engine/rules.js";
import type { DayRecord, RunRecord, Store, VoterStats } from "./store.js";

/** Throw a readable error for a failed Supabase call. */
function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Supabase ${what} failed: ${res.error.message}`);
  return res.data;
}

const runRow = (run: Run) => ({
  run_id: run.run_id,
  day: run.day,
  player: run.player,
  mode: run.mode,
  status: run.status,
  turn: run.turn,
  score: run.score,
  run,
  updated_at: new Date().toISOString(),
});

export class SupabaseStore implements Store {
  private db: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  /** Fails fast at boot if the tables are missing or the key is wrong. */
  async ping() {
    check(await this.db.from("runs").select("run_id").limit(1), "ping (did you run supabase/schema.sql?)");
  }

  async getOrCreateDay(day: number, make: () => DayRecord) {
    const existing = await this.getDay(day);
    if (existing) return existing;
    // First caller wins: ignore the insert if another server instance created the day meanwhile.
    const d = make();
    check(await this.db.from("days").upsert(d, { onConflict: "day", ignoreDuplicates: true }), "create day");
    return (await this.getDay(day))!;
  }

  async getDay(day: number) {
    const row = check(await this.db.from("days").select("day, seed, seed_hash, revealed").eq("day", day).maybeSingle(), "get day");
    return (row as DayRecord | null) ?? null;
  }

  async markRevealed(day: number) {
    check(await this.db.from("days").update({ revealed: true }).eq("day", day), "mark revealed");
  }

  async createRun(rec: RunRecord) {
    check(await this.db.from("runs").insert({ ...runRow(rec.run), token_hash: rec.token_hash }), "create run");
  }

  async getRun(runId: string) {
    const row = check(await this.db.from("runs").select("run, token_hash").eq("run_id", runId).maybeSingle(), "get run");
    return row ? ({ run: row.run as Run, token_hash: row.token_hash as string } satisfies RunRecord) : null;
  }

  async saveRun(run: Run, prevTurn: number) {
    // Compare-and-set: only update if nobody else moved since we read it.
    const rows = check(
      await this.db.from("runs").update(runRow(run)).eq("run_id", run.run_id).eq("turn", prevTurn).select("run_id"),
      "save run",
    );
    return (rows?.length ?? 0) === 1;
  }

  async putVote(runId: string, floor: number, voter: string, door: Door) {
    check(await this.db.from("votes").upsert({ run_id: runId, floor, voter, door }, { onConflict: "run_id,floor,voter" }), "put vote");
  }

  async getVotes(runId: string, floor: number) {
    const rows = check(await this.db.from("votes").select("voter, door").eq("run_id", runId).eq("floor", floor), "get votes");
    return new Map((rows ?? []).map((r) => [r.voter as string, r.door as Door]));
  }

  async getVoterStats(voters: string[]) {
    const out = new Map<string, VoterStats>(voters.map((v) => [v, { right: 0, total: 0 }]));
    if (!voters.length) return out;
    const rows = check(await this.db.from("voter_stats").select("voter, right_count, total").in("voter", voters), "get voter stats");
    for (const r of rows ?? []) out.set(r.voter, { right: r.right_count, total: r.total });
    return out;
  }

  async addVoterResults(results: Map<string, boolean>) {
    if (!results.size) return;
    check(await this.db.rpc("add_voter_results", { results: Object.fromEntries(results) }), "add voter results");
  }
}
