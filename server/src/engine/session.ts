// Byte "marathon" sessions. One Byte stream = one session with a fixed id + play token. Inside it the server
// plays runs back to back: each run is a normal Run (own run id, own fresh vault, own on-chain receipt, own
// replay/verify), and between runs there is a short intermission that shows the result.
// This file is pure (no store, no clock): the API passes `now` in, so tests can move time.
import { publicState, type Run, type Status } from "./engine.js";

export const SESSION = {
  /** Break between runs: the result card stays up this long, then a fresh vault starts by itself. */
  intermissionMs: 8_000,
  /** No authenticated request for this long = the host ended the live: the session is over. */
  idleMs: 10 * 60_000,
  /** last_activity is only written when it is at least this old, to save database writes. */
  touchMs: 30_000,
} as const;

export type SessionStatus = "playing" | "intermission" | "session_over";

export type LastResult = { run_id: string; status: Status; score: number; floor: number };

export type Session = {
  session_id: string;
  player: string;
  status: SessionStatus;
  /** Bumped on every save: compare-and-set, so two requests never both start the next run. */
  version: number;
  /** 1-based number of the current run. */
  run_number: number;
  current_run_id: string;
  runs_completed: number;
  total_loot: number;
  best_score: number;
  escapes: number;
  /** Highest floor reached by a finished run (the live run is added when building the state). */
  best_floor: number;
  /** Session turn = turn_base + current run's turn. Keeps turns rising across runs, so stale moves stay stale. */
  turn_base: number;
  /** ms epoch when the next run starts (intermission only). */
  intermission_until: number | null;
  last_result: LastResult | null;
  /** ms epoch of the last authenticated request (the agent's moves / state reads). */
  last_activity: number;
  ended_reason: "idle" | "end_session" | null;
  created_at: number;
};

export type SessionRecord = { session: Session; token_hash: string };

/** Sub-runs can't be moved directly: their token hash matches no token. Moves go through the session. */
export const subRunTokenHash = (sessionId: string) => `session:${sessionId}`;

export function newSession(o: { session_id: string; player: string; first_run_id: string; now: number }): Session {
  return {
    session_id: o.session_id, player: o.player, status: "playing", version: 0,
    run_number: 1, current_run_id: o.first_run_id,
    runs_completed: 0, total_loot: 0, best_score: 0, escapes: 0, best_floor: 0,
    turn_base: 0, intermission_until: null, last_result: null,
    last_activity: o.now, ended_reason: null, created_at: o.now,
  };
}

/** A run just ended: count it and start the intermission. Mutates `s`. */
export function finishRun(s: Session, run: Run, now: number) {
  s.status = "intermission";
  s.intermission_until = now + SESSION.intermissionMs;
  s.runs_completed += 1;
  s.total_loot += run.score;
  s.best_score = Math.max(s.best_score, run.score);
  if (run.status === "escaped") s.escapes += 1;
  s.best_floor = Math.max(s.best_floor, run.floor);
  s.last_result = { run_id: run.run_id, status: run.status, score: run.score, floor: run.floor };
}

/** The intermission is over: point the session at its next run. Mutates `s`. */
export function startNextRun(s: Session, prev: Run, next: Run) {
  s.status = "playing";
  s.intermission_until = null;
  s.turn_base += prev.turn + 1; // the intermission itself counts as one turn
  s.run_number += 1;
  s.current_run_id = next.run_id;
}

export const sessionTurn = (s: Session, run: Run) => s.turn_base + run.turn;

/**
 * Full state for a session: the current run's normal state, with the session on top.
 * run_id is the session id (what Byte saved at start); current_run_id is the run being played (for verify).
 * Flat copies of the scoreboard (total_loot, best_floor, escaped_once) are there for Byte's result/bets paths.
 */
export function sessionState(
  s: Session, run: Run, now: number,
  extra: { crowd?: unknown; receipt_tx?: string | null; error?: string | null } = {},
) {
  const inter = s.status === "intermission", over = s.status === "session_over";
  const base = publicState(run, { ...extra, crowd: s.status === "playing" ? extra.crowd : null });
  const next_run_in = inter ? Math.max(0, Math.ceil(((s.intermission_until ?? now) - now) / 1000)) : null;
  const best_floor = Math.max(s.best_floor, over ? 0 : run.floor);
  const scoreboard = {
    run_number: s.run_number, runs_completed: s.runs_completed, total_loot: s.total_loot,
    best_score: s.best_score, escapes: s.escapes, best_floor,
  };
  return {
    ...base,
    run_id: s.session_id,
    current_run_id: run.run_id,
    status: inter ? "intermission" : over ? "session_over" : base.status,
    done: over,
    turn: sessionTurn(s, run),
    legal_moves: inter ? ["wait"] : over ? [] : base.legal_moves,
    advice: inter
      ? `Run over: recap it for chat; a fresh vault starts in ${next_run_in}s`
      : over ? "The live is over. Thanks for watching." : base.advice,
    next_run_in,
    last_result: s.last_result,
    total_loot: s.total_loot,
    best_floor,
    escaped_once: s.escapes > 0,
    session: scoreboard,
  };
}
