// Storage interface. The API only talks to this, so the in-memory store (local dev, tests)
// can be swapped for Supabase Postgres later without touching game or HTTP code.
import type { Run } from "../engine/engine.js";
import type { Door } from "../engine/rules.js";
import type { Session, SessionRecord } from "../engine/session.js";

export type DayRecord = {
  day: number; // e.g. 20261128 (UTC date)
  seed: string; // secret until revealed
  seed_hash: string; // sha256(seed bytes), committed on-chain before play (step 3)
  revealed: boolean;
};

export type RunRecord = {
  run: Run;
  token_hash: string; // sha256 of the play token; the raw token is only ever sent to the player once
};

export type VoterStats = { right: number; total: number };

export interface Store {
  /** Create the day if missing (first caller wins) and return it. */
  getOrCreateDay(day: number, make: () => DayRecord): Promise<DayRecord>;
  getDay(day: number): Promise<DayRecord | null>;
  /** After the day: the seed is public (and checked on-chain by reveal_day). */
  markRevealed(day: number): Promise<void>;

  createRun(rec: RunRecord): Promise<void>;
  getRun(runId: string): Promise<RunRecord | null>;
  /** Compare-and-set: saves only if the stored run is still at `prevTurn`. Returns false if someone moved first. */
  saveRun(run: Run, prevTurn: number): Promise<boolean>;

  /** Byte marathon sessions (engine/session.ts). Same compare-and-set idea as runs, on session.version. */
  createSession(rec: SessionRecord): Promise<void>;
  getSession(sessionId: string): Promise<SessionRecord | null>;
  /** Saves only if the stored session is still at `prevVersion`. Returns false if someone saved first. */
  saveSession(session: Session, prevVersion: number): Promise<boolean>;

  /** One vote per voter per floor; a later vote replaces the earlier one. */
  putVote(runId: string, floor: number, voter: string, door: Door): Promise<void>;
  getVotes(runId: string, floor: number): Promise<Map<string, Door>>;
  getVoterStats(voters: string[]): Promise<Map<string, VoterStats>>;
  /** Add judged results: voter -> was their vote right. */
  addVoterResults(results: Map<string, boolean>): Promise<void>;
}
