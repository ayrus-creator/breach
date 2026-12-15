// In-memory Store: everything lives in Maps and is lost on restart. Good for local play and tests.
import type { Run } from "../engine/engine.js";
import type { Door } from "../engine/rules.js";
import type { Session, SessionRecord } from "../engine/session.js";
import type { DayRecord, RunRecord, Store, VoterStats } from "./store.js";

export class MemoryStore implements Store {
  private days = new Map<number, DayRecord>();
  private runs = new Map<string, RunRecord>();
  private sessions = new Map<string, SessionRecord>();
  private votes = new Map<string, Map<string, Door>>(); // `${runId}:${floor}` -> voter -> door
  private voters = new Map<string, VoterStats>();

  async getOrCreateDay(day: number, make: () => DayRecord) {
    if (!this.days.has(day)) this.days.set(day, make());
    return structuredClone(this.days.get(day)!);
  }
  async getDay(day: number) {
    const d = this.days.get(day);
    return d ? structuredClone(d) : null;
  }

  async markRevealed(day: number) {
    const d = this.days.get(day);
    if (d) d.revealed = true;
  }

  async createRun(rec: RunRecord) {
    if (this.runs.has(rec.run.run_id)) throw new Error("run id already exists");
    this.runs.set(rec.run.run_id, structuredClone(rec));
  }
  async getRun(runId: string) {
    const r = this.runs.get(runId);
    return r ? structuredClone(r) : null; // copies, so callers can't mutate stored state by accident
  }
  async saveRun(run: Run, prevTurn: number) {
    const rec = this.runs.get(run.run_id);
    if (!rec || rec.run.turn !== prevTurn) return false;
    rec.run = structuredClone(run);
    return true;
  }

  async createSession(rec: SessionRecord) {
    if (this.sessions.has(rec.session.session_id)) throw new Error("session id already exists");
    this.sessions.set(rec.session.session_id, structuredClone(rec));
  }
  async getSession(sessionId: string) {
    const r = this.sessions.get(sessionId);
    return r ? structuredClone(r) : null;
  }
  async saveSession(session: Session, prevVersion: number) {
    const rec = this.sessions.get(session.session_id);
    if (!rec || rec.session.version !== prevVersion) return false;
    rec.session = structuredClone(session);
    return true;
  }

  async putVote(runId: string, floor: number, voter: string, door: Door) {
    const k = `${runId}:${floor}`;
    if (!this.votes.has(k)) this.votes.set(k, new Map());
    this.votes.get(k)!.set(voter, door);
  }
  async getVotes(runId: string, floor: number) {
    return new Map(this.votes.get(`${runId}:${floor}`) ?? []);
  }
  async getVoterStats(voters: string[]) {
    const out = new Map<string, VoterStats>();
    for (const v of voters) out.set(v, { ...(this.voters.get(v) ?? { right: 0, total: 0 }) });
    return out;
  }
  async addVoterResults(results: Map<string, boolean>) {
    for (const [v, right] of results) {
      const s = this.voters.get(v) ?? { right: 0, total: 0 };
      s.total += 1;
      if (right) s.right += 1;
      this.voters.set(v, s);
    }
  }
}
