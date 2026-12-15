// BREACH HTTP API (BREACH_DESIGN.md "HTTP API"). Built on Hono so the same app runs on Node locally
// and on Vercel later. All storage goes through the Store interface.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { randomBytes } from "node:crypto";
import { newRun, vaultKindFor, applyMove, publicState, movesHash, type Move, type Run } from "../engine/engine.js";
import { newSeed, seedHash, sha256Hex } from "../engine/layout.js";
import { RULES, DOORS, type Door } from "../engine/rules.js";
import type { DayRecord, Store } from "../store/store.js";
import {
  SESSION, newSession, finishRun, startNextRun, sessionState, sessionTurn, subRunTokenHash,
  type Session, type SessionRecord,
} from "../engine/session.js";
import type { ChainRun } from "../chain/solana.js";
import { homePage, playPage, votePage, watchPage } from "./pages.js";

/** https://host as the visitor sees it (Render terminates TLS and forwards http). */
export function publicOrigin(req: Request) {
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host;
  return `${proto}://${host}`;
}

export type AppOptions = {
  store: Store;
  /** Today's vault number. Default: UTC date as YYYYMMDD. Tests override it. */
  today?: () => number;
  /** Seed maker for new days. Tests override it for repeatable vaults. */
  makeSeed?: (day: number) => string;
  /** Shown on /health so you can check which store a deploy is using. */
  storeKind?: "supabase" | "memory";
  /** Solana writer (chain/solana.ts BreachChain). Optional: without it the game runs off-chain. */
  chain?: ChainWriter | null;
  /** Clock in ms. Tests override it to skip through intermissions and idle time. */
  now?: () => number;
  /** Byte pacing gap (default BYTE_MIN_MOVE_GAP_MS). Tests pass 0. */
  byteMinMoveGapMs?: number;
  /** Server-side sleep used for pacing. Tests swap in a fake that just moves their clock. */
  sleep?: (ms: number) => Promise<void>;
};

/**
 * Byte pacing: a move in a Byte session is answered no sooner than this long after the previous move in that
 * session, so viewers can follow and vote. The server just holds the response (sleeps), it never rejects.
 */
export const BYTE_MIN_MOVE_GAP_MS = 12_000;
/**
 * Most we hold one response. Byte gives up on a call after 12 s, and a call it gave up on still lands here:
 * Byte sends no turn number, so a retry would play the move twice. 9 s leaves room for the network and the database.
 * If Byte moves again within ~3 s of an answer, the gap comes out under 12 s rather than risk that.
 */
export const BYTE_MAX_HOLD_MS = 9_000;

/** What the API needs from the chain. BreachChain implements it; tests pass a fake. */
export type ChainWriter = {
  commitDay(day: number, seedHashHex: string): Promise<string | null>;
  recordRun(r: ChainRun): Promise<string | null>;
  info?(day: number): Promise<Record<string, unknown>>;
};

export const utcDay = (d = new Date()) =>
  d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();

/** The CSP header Byte needs to embed the watch page in its iframe. */
export const WATCH_CSP = "frame-ancestors https://app.bytearena.fun";

const MOVE_ALIASES: Record<string, string> = { cashout: "cash_out", open: "open_door" };
const isDoor = (d: unknown): d is Door => typeof d === "string" && (DOORS as readonly string[]).includes(d);
const cleanName = (s: unknown) =>
  typeof s === "string" ? s.replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().slice(0, 32) : "";

export function createApp(opts: AppOptions) {
  const { store } = opts;
  const today = opts.today ?? (() => utcDay());
  const makeSeed = opts.makeSeed ?? (() => newSeed());
  const clock = opts.now ?? (() => Date.now());
  const moveGap = opts.byteMinMoveGapMs ?? BYTE_MIN_MOVE_GAP_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** Byte session id -> when its last move was answered (ms). In memory: after a restart the first move just isn't held. */
  const lastByteMove = new Map<string, number>();
  /** Hold a Byte move until BYTE_MIN_MOVE_GAP_MS after the previous one (capped at BYTE_MAX_HOLD_MS per response). */
  async function paceByteMove(sessionId: string) {
    if (moveGap <= 0) return;
    const now = clock();
    const prev = lastByteMove.get(sessionId);
    const hold = prev === undefined ? 0 : Math.min(Math.max(0, prev + moveGap - now), BYTE_MAX_HOLD_MS);
    lastByteMove.set(sessionId, now + hold); // set before sleeping, so a move arriving meanwhile queues behind this one
    if (hold > 0) await sleep(hold);
  }
  const app = new Hono();

  // CORS on the JSON API so the watch page (inside Byte's iframe) and phones can call it.
  app.use("/api/*", cors({ origin: "*", allowHeaders: ["Content-Type", "Authorization"], allowMethods: ["GET", "POST", "OPTIONS"] }));

  const getDay = (day: number) =>
    store.getOrCreateDay(day, () => {
      const seed = makeSeed(day);
      return { day, seed, seed_hash: seedHash(seed), revealed: false };
    });

  /** Crowd block for Byte runs: vote counts for the current floor, split into all vs trusted voters. */
  async function crowdFor(run: Run) {
    if (run.mode !== "byte") return null;
    const votes = await store.getVotes(run.run_id, run.floor);
    const stats = await store.getVoterStats([...votes.keys()]);
    const zero = () => ({ left: 0, middle: 0, right: 0 });
    const all = zero(), trusted = zero();
    for (const [voter, door] of votes) {
      all[door]++;
      const s = stats.get(voter)!;
      if (s.total >= RULES.crowd.trustedMinVotes && s.right / s.total >= RULES.crowd.trustedAccuracy) trusted[door]++;
    }
    return { floor: run.floor, votes: all, trusted_votes: trusted };
  }

  const stateJson = async (run: Run, error: string | null = null) =>
    publicState(run, { crowd: await crowdFor(run), error, receipt_tx: run.receipt_tx ?? null });

  const loadRun = async (id: string) => store.getRun(id);

  // ---- Solana: seal each day before play, write a receipt for each finished run ----
  const chain = opts.chain ?? null;
  const committed = new Set<number>();
  /** Commit the day's seed hash on-chain before its first run (once per day per server). Never blocks play on failure. */
  async function ensureCommitted(d: DayRecord) {
    if (!chain || committed.has(d.day)) return;
    try {
      const sig = await chain.commitDay(d.day, d.seed_hash);
      committed.add(d.day);
      if (sig) console.log(`[chain] day ${d.day} committed: ${sig}`);
    } catch (e) {
      console.error(`[chain] commit_day ${d.day} failed (play continues):`, (e as Error).message);
    }
  }
  const receiptsInFlight = new Set<string>();
  /** Write a run receipt in the background, retrying a few times; then store its tx in the run. */
  function recordReceipt(run: Run, attempt = 1) {
    if (!chain || run.status === "playing" || run.receipt_tx || receiptsInFlight.has(run.run_id)) return;
    receiptsInFlight.add(run.run_id);
    (async () => {
      try {
        const day = await store.getDay(run.day);
        if (day) await ensureCommitted(day); // a receipt needs its day on-chain
        const sig = await chain.recordRun({
          run_id: run.run_id, day: run.day, mode: run.mode, player: run.player, moves_hash: movesHash(run.moves),
          score: run.score, status: run.status as ChainRun["status"], floors_cleared: run.floors_cleared,
        });
        if (sig) {
          const rec = await store.getRun(run.run_id);
          if (rec) await store.saveRun({ ...rec.run, receipt_tx: sig }, rec.run.turn);
          console.log(`[chain] receipt ${run.run_id}: ${sig}`);
        }
        receiptsInFlight.delete(run.run_id);
      } catch (e) {
        receiptsInFlight.delete(run.run_id);
        console.error(`[chain] record_run ${run.run_id} attempt ${attempt} failed:`, (e as Error).message);
        if (attempt < 5) setTimeout(() => recordReceipt(run, attempt + 1), 3000 * attempt).unref?.();
      }
    })();
  }

  app.get("/", (c) => c.html(homePage()));
  app.get("/health", (c) => c.json({
    ok: true, store: opts.storeKind ?? "memory",
    // Only shown when Supabase is on but its sessions table is missing (re-run supabase/schema.sql).
    ...((store as { sessionsInMemory?: boolean }).sessionsInMemory ? { sessions: "memory" } : {}),
  }));

  app.get("/api/days/today", async (c) => {
    const d = await getDay(today());
    await ensureCommitted(d);
    const onchain = chain?.info ? await chain.info(d.day).catch(() => null) : null;
    return c.json({ day: d.day, seed_hash: d.seed_hash, revealed: d.revealed, seed: d.revealed ? d.seed : null, onchain });
  });

  /** A new run on today's sealed vault. Every run gets its own vault from the day seed + run id (vaultKindFor). */
  async function createRun(player: string, mode: "human" | "byte", token_hash: (run_id: string) => string) {
    const day = await getDay(today());
    await ensureCommitted(day); // the vault is sealed on Solana before the first door opens
    const run_id = randomBytes(6).toString("hex");
    const run = newRun({ run_id, player, mode, day: day.day, seed: day.seed, vault: vaultKindFor(mode, day.day) });
    await store.createRun({ run, token_hash: token_hash(run_id) });
    return run;
  }

  // ---- Byte marathon sessions (engine/session.ts) ----
  type Live = { rec: SessionRecord; run: Run };
  /**
   * Load a session and bring it up to date with the clock: idle for 10 min -> session_over; current run
   * finished -> intermission; intermission over -> the next run starts (fresh vault, floor 1).
   * `touch` = this request came from the agent (valid play token): it counts as activity.
   * Saves with compare-and-set, so concurrent requests (Byte + the watch page) start the next run only once.
   */
  async function syncSession(id: string, touch = false): Promise<Live | null> {
    let live: Live | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const rec = await store.getSession(id);
      if (!rec) return null;
      const s = rec.session;
      let run = (await store.getRun(s.current_run_id))!.run;
      const next: Session = structuredClone(s);
      const now = clock();
      let changed = false;
      if (next.status !== "session_over" && now - next.last_activity >= SESSION.idleMs) {
        next.status = "session_over"; next.ended_reason = "idle"; next.intermission_until = null; changed = true;
      }
      if (next.status === "session_over") { live = { rec: { ...rec, session: next }, run }; if (!changed) return live; }
      else {
        if (touch && now - next.last_activity >= SESSION.touchMs) { next.last_activity = now; changed = true; }
        if (next.status === "playing" && run.status !== "playing") { finishRun(next, run, now); changed = true; }
        if (next.status === "intermission" && now >= (next.intermission_until ?? 0)) {
          const fresh = await createRun(next.player, "byte", () => subRunTokenHash(next.session_id));
          startNextRun(next, run, fresh);
          run = fresh;
          changed = true;
        }
        live = { rec: { ...rec, session: next }, run };
        if (!changed) return live;
      }
      next.version = s.version + 1;
      if (await store.saveSession(next, s.version)) return live;
      // Someone else saved first: read again and redo.
    }
    return live;
  }

  const sessionJson = async (live: Live, error: string | null = null) =>
    sessionState(live.rec.session, live.run, clock(), {
      crowd: await crowdFor(live.run), error, receipt_tx: live.run.receipt_tx ?? null,
    });

  const tokenOk = (header: string | undefined, hash: string) => {
    const token = (header ?? "").replace(/^Bearer\s+/i, "");
    return !!token && sha256Hex(token) === hash;
  };

  // Start a run: one call returns the full state plus the play token.
  // mode "byte" starts a marathon SESSION: same run_id + play token for the whole stream, runs back to back.
  app.post("/api/runs", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const mode = body.mode === "byte" ? "byte" : "human";
    const player = cleanName(body.player) || (mode === "byte" ? "Byte" : "anon");
    const play_token = randomBytes(24).toString("hex");
    if (mode === "human") {
      const run = await createRun(player, "human", () => sha256Hex(play_token));
      return c.json({ ...(await stateJson(run)), play_token }, 201);
    }
    const session_id = randomBytes(6).toString("hex");
    const run = await createRun(player, "byte", () => subRunTokenHash(session_id));
    const session = newSession({ session_id, player, first_run_id: run.run_id, now: clock() });
    await store.createSession({ session, token_hash: sha256Hex(play_token) });
    return c.json({ ...(await sessionJson({ rec: { session, token_hash: "" }, run })), play_token }, 201);
  });

  // Read state. No side effects from the request itself; finished runs (and ended sessions) keep answering
  // with the final state. A session moves on with the clock (intermission -> next run), whoever asks.
  app.get("/api/runs/:id", async (c) => {
    const id = c.req.param("id");
    const peek = await store.getSession(id);
    if (peek) {
      const live = await syncSession(id, tokenOk(c.req.header("Authorization"), peek.token_hash));
      return c.json(await sessionJson(live!));
    }
    const rec = await loadRun(id);
    if (!rec) return c.json({ error: "No run with that id." }, 404);
    return c.json(await stateJson(rec.run));
  });

  /** Body -> engine move, or a sentence saying what is wrong. */
  function parseMove(body: any): { move: Move; turn: number | undefined } | { error: string; status: 200 | 400 } {
    if (!body || typeof body !== "object") return { error: "Body must be JSON like {\"move\":\"open_door\",\"door\":\"left\",\"turn\":0}.", status: 400 };
    const name = MOVE_ALIASES[body.move] ?? body.move;
    let move: Move;
    if (name === "open_door") {
      if (!isDoor(body.door)) return { error: `open_door needs "door": one of ${DOORS.join(", ")}.`, status: 200 };
      move = { move: "open_door", door: body.door };
    } else move = { move: name } as Move;
    // `turn` is optional (Byte can't template it from state), but if sent it must match: stale moves are rejected.
    const turn = body.turn === undefined || body.turn === null || body.turn === "" ? undefined : Number(body.turn);
    if (turn !== undefined && !Number.isInteger(turn)) return { error: "turn must be an integer.", status: 200 };
    return { move, turn };
  }

  /** Apply a move to a stored run (compare-and-set), judge crowd votes, write the receipt if it ended. */
  async function playMove(before: Run, move: Move, turn: number | undefined): Promise<{ run: Run; error: string | null }> {
    const res = applyMove(before, move, turn);
    if (res.error) return { run: before, error: res.error };
    if (!(await store.saveRun(res.run, before.turn))) {
      const fresh = (await loadRun(before.run_id))!;
      return { run: fresh.run, error: "Another move landed first. Read the state and try again." };
    }
    // Judge crowd votes for the floor that was just resolved: a vote is "right" if that door was safe.
    if (before.mode === "byte" && move.move === "open_door") {
      const votes = await store.getVotes(before.run_id, before.floor);
      const doors = before.layout[before.floor - 1].doors;
      const results = new Map<string, boolean>();
      for (const [voter, door] of votes) results.set(voter, doors[door] === "cash" || doors[door] === "key");
      if (results.size) await store.addVoterResults(results);
    }
    if (res.run.status !== "playing") recordReceipt(res.run);
    return { run: res.run, error: null };
  }

  /** Moves on a Byte session: game moves go to the current run; plus "wait" and "end_session". */
  async function sessionMove(c: any, id: string, peek: SessionRecord) {
    if (!tokenOk(c.req.header("Authorization"), peek.token_hash)) {
      const live = await syncSession(id);
      return c.json(await sessionJson(live!, "Missing or wrong play token (Authorization: Bearer <play_token>)."), 401);
    }
    const body = await c.req.json().catch(() => null);
    const name = body && typeof body === "object" ? (MOVE_ALIASES[body.move] ?? body.move) : null;
    // Pace every move (game moves and wait), then read the session, so the answer reflects the time we held it.
    if (name !== "end_session") await paceByteMove(id);
    let live = (await syncSession(id, true))!;
    const s = live.rec.session;
    if (s.status === "session_over") return c.json(await sessionJson(live, "The live is over. No more moves are accepted."));
    if (name === "wait") return c.json(await sessionJson(live));
    if (name === "end_session") {
      for (let attempt = 0; attempt < 5; attempt++) {
        const cur = live.rec.session;
        const next: Session = { ...structuredClone(cur), status: "session_over", ended_reason: "end_session", intermission_until: null, version: cur.version + 1 };
        if (await store.saveSession(next, cur.version)) return c.json(await sessionJson({ ...live, rec: { ...live.rec, session: next } }));
        live = (await syncSession(id))!;
        if (live.rec.session.status === "session_over") break;
      }
      return c.json(await sessionJson(live));
    }
    if (s.status === "intermission") {
      const n = Math.max(0, Math.ceil(((s.intermission_until ?? 0) - clock()) / 1000));
      return c.json(await sessionJson(live, `Intermission, wait: the next vault opens in ${n}s. Recap the run, then use wait.`), 409);
    }
    const parsed = parseMove(body);
    if ("error" in parsed) return c.json(await sessionJson(live, parsed.error), parsed.status);
    // Turns are counted across the whole session, so a move from an earlier run is stale too.
    const now = sessionTurn(s, live.run);
    if (parsed.turn !== undefined && parsed.turn !== now)
      return c.json(await sessionJson(live, `Stale move: you sent turn ${parsed.turn} but the current turn is ${now}. Read the state and try again.`));
    const out = await playMove(live.run, parsed.move, undefined);
    if (out.error) return c.json(await sessionJson({ ...live, run: out.run }, out.error));
    // If that move ended the run, this starts the intermission (and counts the run once).
    live = (await syncSession(id))!;
    return c.json(await sessionJson(live));
  }

  // Make a move. Game-rule problems (stale turn, illegal move, run over) come back as 200 + state + `error`
  // sentence, so an agent always gets the full state to recover from. Auth/format problems are 4xx.
  // Byte sessions: a game move during the intermission is a 409 with the full state and a "wait" sentence.
  app.post("/api/runs/:id/moves", async (c) => {
    const id = c.req.param("id");
    const peek = await store.getSession(id);
    if (peek) return sessionMove(c, id, peek);
    const rec = await loadRun(id);
    if (!rec) return c.json({ error: "No run with that id." }, 404);
    if (!tokenOk(c.req.header("Authorization"), rec.token_hash))
      return c.json({ ...(await stateJson(rec.run, "Missing or wrong play token (Authorization: Bearer <play_token>).")) }, 401);
    const parsed = parseMove(await c.req.json().catch(() => null));
    if ("error" in parsed) return c.json(await stateJson(rec.run, parsed.error), parsed.status);
    const out = await playMove(rec.run, parsed.move, parsed.turn);
    return c.json(await stateJson(out.run, out.error));
  });

  // Move log for independent checking. Only after the run's day is revealed: earlier it would leak today's doors.
  app.get("/api/runs/:id/replay", async (c) => {
    const rec = await loadRun(c.req.param("id"));
    if (!rec) return c.json({ error: "No run with that id." }, 404);
    const day = await store.getDay(rec.run.day);
    if (!day?.revealed) return c.json({ error: "Moves are published after this vault's seed is revealed." }, 403);
    const r = rec.run;
    return c.json({ run_id: r.run_id, player: r.player, mode: r.mode, day: r.day, vault: r.vault ?? "daily", seed: day.seed, moves: r.moves,
      moves_hash: movesHash(r.moves), status: r.status, score: r.score, floors_cleared: r.floors_cleared, receipt_tx: r.receipt_tx ?? null });
  });

  // Viewer vote (Byte runs only). Votes change what Byte knows, never what is behind the doors.
  app.post("/api/runs/:id/votes", async (c) => {
    const id = c.req.param("id");
    let rec: { run: Run } | null;
    if (await store.getSession(id)) {
      const live = (await syncSession(id))!;
      if (live.rec.session.status === "intermission") return c.json({ error: "Between runs: voting opens when the next vault starts." }, 400);
      if (live.rec.session.status === "session_over") return c.json({ error: "The live is over." }, 400);
      rec = { run: live.run }; // votes belong to the run being played, so they reset every run
    } else rec = await loadRun(id);
    if (!rec) return c.json({ error: "No run with that id." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const voter = cleanName(body.voter);
    if (rec.run.mode !== "byte") return c.json({ error: "Votes are only open on Byte runs." }, 400);
    if (rec.run.status !== "playing") return c.json({ error: "The run is over." }, 400);
    if (!voter) return c.json({ error: "voter is required (1-32 letters/numbers)." }, 400);
    if (!isDoor(body.door)) return c.json({ error: `door must be one of ${DOORS.join(", ")}.` }, 400);
    await store.putVote(rec.run.run_id, rec.run.floor, voter, body.door);
    return c.json({ ok: true, crowd: await crowdFor(rec.run) });
  });

  // Pages. Plain HTML, served as text/html.
  app.get("/play", (c) => c.html(playPage()));
  app.get("/vote/:id", (c) => c.html(votePage(c.req.param("id"))));
  app.get("/watch/:id", (c) => {
    c.header("Content-Security-Policy", WATCH_CSP);
    return c.html(watchPage(c.req.param("id"), `${publicOrigin(c.req.raw)}/vote/${encodeURIComponent(c.req.param("id"))}`));
  });

  return app;
}
