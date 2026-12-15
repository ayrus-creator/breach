// API tests over real HTTP: start the server on a random port, then bots play full runs with fetch.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { serve, type ServerType } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { createApp, WATCH_CSP } from "../src/api/app.js";
import { MemoryStore } from "../src/store/memory.js";
import { BOTS } from "../src/sim/bots.js";
import { replay, vaultKindFor } from "../src/engine/engine.js";
import { floorLayout } from "../src/engine/layout.js";
import { RULES } from "../src/engine/rules.js";
import { AVATAR_ZONE } from "../src/api/scene.js";

const SEED = "cd".repeat(32);
const DAY = 20261128;
let server: ServerType;
let base: string;

beforeAll(async () => {
  const app = createApp({ store: new MemoryStore(), today: () => DAY, makeSeed: () => SEED, byteMinMoveGapMs: 0 });
  await new Promise<void>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0 }, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const post = (path: string, body: unknown, token?: string) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
const startRun = async (mode: "human" | "byte" = "human", player = "bot") => {
  const res = await post("/api/runs", { player, mode });
  expect(res.status).toBe(201);
  return res.json();
};

/** Seeded PRNG so bot runs are repeatable. */
const rng = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("bots play full runs over HTTP", () => {
  for (const name of Object.keys(BOTS) as (keyof typeof BOTS)[]) {
    it(`${name} bot: every response is full state, run ends, final state is sticky and replayable`, async () => {
      const rand = rng(7);
      for (let game = 0; game < 5; game++) {
        const start = await startRun("human", name);
        const token = start.play_token;
        let s = start;
        let calls = 1;
        while (!s.done) {
          const move = BOTS[name](s, rand);
          const res = await post(`/api/runs/${s.run_id}/moves`, { ...move, turn: s.turn }, token);
          expect(res.status).toBe(200);
          const text = await res.text();
          expect(text.length).toBeLessThan(64 * 1024); // Byte response limit
          s = JSON.parse(text);
          expect(s.error).toBeNull();
          // full state keys on every response
          for (const k of ["run_id", "status", "done", "turn", "floor", "hp", "energy", "alarm", "loot", "score", "doors", "legal_moves", "last_event", "result"])
            expect(s).toHaveProperty(k);
          expect(text).not.toContain(SEED);
          calls += 2; // Byte does ~2 calls per move (action + state read)
        }
        expect(calls).toBeLessThan(400);
        expect(["escaped", "busted", "cashed_out"]).toContain(s.status);
        expect(s.result).toMatchObject({ outcome: s.status, score: s.score });

        // Sticky end: GET keeps answering with the final state; further moves are refused in words.
        const again = await (await fetch(`${base}/api/runs/${s.run_id}`)).json();
        expect(again).toEqual(s);
        const late = await (await post(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, token)).json();
        expect(late.error).toMatch(/run is over/);
        expect(late.status).toBe(s.status);

        // Score can be recomputed from the seed (what anyone can do after reveal).
        expect(s.result.moves_hash).toMatch(/^[0-9a-f]{64}$/);
      }
    });
  }
});

describe("API rules", () => {
  it("GET state has no side effects", async () => {
    const s = await startRun();
    const a = await (await fetch(`${base}/api/runs/${s.run_id}`)).json();
    const b = await (await fetch(`${base}/api/runs/${s.run_id}`)).json();
    expect(a).toEqual(b);
    expect(a.turn).toBe(0);
    expect(a).not.toHaveProperty("play_token");
  });

  it("rejects stale turns in words, and accepts moves without a turn", async () => {
    const s = await startRun();
    const t = s.play_token;
    const first = await (await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left", turn: 0 }, t)).json();
    expect(first.turn).toBe(1);
    const dup = await (await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left", turn: 0 }, t)).json();
    expect(dup.error).toMatch(/Stale move/);
    expect(dup.turn).toBe(1); // state unchanged
    const noTurn = await (await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "middle" }, t)).json();
    expect(noTurn.error).toBeNull();
    expect(noTurn.turn).toBe(2);
  });

  it("needs the play token", async () => {
    const s = await startRun();
    expect((await post(`/api/runs/${s.run_id}/moves`, { move: "scan" })).status).toBe(401);
    expect((await post(`/api/runs/${s.run_id}/moves`, { move: "scan" }, "wrong")).status).toBe(401);
  });

  it("explains bad moves and returns the state", async () => {
    const s = await startRun();
    const t = s.play_token;
    const bad = await (await post(`/api/runs/${s.run_id}/moves`, { move: "dance" }, t)).json();
    expect(bad.error).toMatch(/Illegal move/);
    const noDoor = await (await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "up" }, t)).json();
    expect(noDoor.error).toMatch(/door/);
    expect(noDoor.turn).toBe(0);
  });

  it("unknown run is 404", async () => {
    expect((await fetch(`${base}/api/runs/nope`)).status).toBe(404);
  });

  it("before the switch, human runs share the daily vault, and the API run replays to the same result", async () => {
    const layout1 = floorLayout(SEED, 1).doors;
    const cashDoor = (["left", "middle", "right"] as const).find((d) => layout1[d] === "cash" || layout1[d] === "key")!;
    const a = await startRun();
    const b = await startRun();
    const ra = await (await post(`/api/runs/${a.run_id}/moves`, { move: "open_door", door: cashDoor }, a.play_token)).json();
    const rb = await (await post(`/api/runs/${b.run_id}/moves`, { move: "open_door", door: cashDoor }, b.play_token)).json();
    expect(ra.last_event.found).toBe(layout1[cashDoor]);
    expect(rb.last_event.found).toBe(layout1[cashDoor]);
    const done = await (await post(`/api/runs/${a.run_id}/moves`, { move: "cash_out" }, a.play_token)).json();
    const re = replay({ run_id: a.run_id, player: "bot", mode: "human", day: DAY, seed: SEED }, [`open_door:${cashDoor}`, "cash_out"]);
    expect(done.score).toBe(re.score);
  });

  it("today's day exposes the seed hash but not the seed", async () => {
    const d = await (await fetch(`${base}/api/days/today`)).json();
    expect(d).toMatchObject({ day: DAY, revealed: false, seed: null });
    expect(d.seed_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("CORS header on the API", async () => {
    const res = await fetch(`${base}/api/days/today`, { headers: { Origin: "https://app.bytearena.fun" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});

describe("crowd votes (Byte runs)", () => {
  it("counts votes for the current floor and marks accurate voters as trusted", async () => {
    // Train a voter: 3 right votes on 3 floors of one Byte run.
    const s = await startRun("byte", "Byte");
    expect(s.crowd).toEqual({ floor: 1, votes: { left: 0, middle: 0, right: 0 }, trusted_votes: { left: 0, middle: 0, right: 0 } });
    let st = s;
    for (let f = 1; f <= 3; f++) {
      const doors = floorLayout(SEED, f).doors;
      const safe = (["left", "middle", "right"] as const).find((d) => doors[d] === "cash" || doors[d] === "key")!;
      const v = await (await post(`/api/runs/${s.run_id}/votes`, { voter: "honest", door: safe })).json();
      expect(v.ok).toBe(true);
      await post(`/api/runs/${s.run_id}/votes`, { voter: "liar", door: (["left", "middle", "right"] as const).find((d) => doors[d] === "trap") });
      st = await (await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: safe, turn: st.turn }, s.play_token)).json();
      expect(st.error).toBeNull();
    }
    // Floor 4: both vote; only the honest voter is trusted.
    await post(`/api/runs/${s.run_id}/votes`, { voter: "honest", door: "left" });
    await post(`/api/runs/${s.run_id}/votes`, { voter: "liar", door: "right" });
    const now = await (await fetch(`${base}/api/runs/${s.run_id}`)).json();
    expect(now.crowd.floor).toBe(4);
    expect(now.crowd.votes).toEqual({ left: 1, middle: 0, right: 1 });
    expect(now.crowd.trusted_votes).toEqual({ left: 1, middle: 0, right: 0 });
  });

  it("human runs have no crowd and refuse votes", async () => {
    const s = await startRun("human");
    expect(s.crowd).toBeNull();
    expect((await post(`/api/runs/${s.run_id}/votes`, { voter: "x", door: "left" })).status).toBe(400);
  });
});

describe("pages", () => {
  it("GET / is a 200 landing page (no redirect) linking to /play", async () => {
    const res = await fetch(`${base}/`, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await res.text()).toContain('href="/play"');
  });

  it("play and watch pages show the server's warning", async () => {
    for (const path of ["/play", "/watch/x"]) {
      const html = await (await fetch(base + path)).text();
      expect(html).toContain('id="warning"');
      expect(html).toContain("s.warning");
    }
  });

  it("watch page is a 16:9 pixel scene that keeps Byte's bottom-left 30% clear, crowd on the right, polls every 1s", async () => {
    const html = await (await fetch(`${base}/watch/x`)).text();
    expect(html).toContain('<canvas id="scene" width="640" height="360"');
    expect(html).toContain('side: "crowd"');
    expect(html).toContain('id="crowd"');
    expect(html).toContain("setInterval(tick, 1000)");
    // The avatar box is exactly the bottom-left 30% of width and height of the 640x360 scene.
    expect(AVATAR_ZONE).toEqual({ x: 0, y: 360 - 108, w: 192, h: 108 }); // 192 = 30% of 640, 108 = 30% of 360
    expect(html).toContain(JSON.stringify(AVATAR_ZONE));
  });

  it("watch page: text/html with the Byte frame-ancestors CSP header (GET)", async () => {
    const s = await startRun("byte");
    const res = await fetch(`${base}/watch/${s.run_id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(res.headers.get("content-security-policy")).toBe(WATCH_CSP);
    const html = await res.text();
    expect(html).toContain(JSON.stringify(s.run_id));
    expect(html).not.toMatch(/if\s*\(\s*!?document\.hidden|visibilitychange/);
  });

  it("watch page escapes the run id", async () => {
    const html = await (await fetch(`${base}/watch/${encodeURIComponent("</script><b>")}`)).text();
    expect(html).not.toContain("</script><b>");
  });

  it("sound on /play and /watch: Web Audio only (no audio files), remembered toggle, ?mute=1, quieter music on /watch", async () => {
    const play = await (await fetch(`${base}/play`)).text();
    const watch = await (await fetch(`${base}/watch/x`)).text();
    for (const html of [play, watch]) {
      expect(html).toContain("AudioContext");
      expect(html).toContain('id="snd"');
      expect(html).toContain("breach-sound");
      expect(html).toContain("mute=1");
      expect(html).not.toMatch(/\.(mp3|wav|ogg)\b/);
      expect(html).not.toMatch(/rain\.connect|rain sound/i);
    }
    expect(play).toContain("BreachSound.setMusic(0.15)");
    expect(watch).toContain("BreachSound.setMusic(0.08)");
  });

  it("play page is served as html", async () => {
    const res = await fetch(`${base}/play`);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toContain("BREACH");
    expect(html).toContain("Scan · costs 1 ⚡");
    expect(html).toContain("Play again");
    // how-to box uses the live rule numbers
    expect(html).toContain(`+${RULES.alarmPerTrap} alarm`);
    expect(html).toContain(`+${RULES.alarmPerFloorEntered} alarm`);
  });
});

describe("Byte manifest (BREACH.md)", () => {
  it("parses, and every action works against the real API", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync(new URL("../../BREACH.md", import.meta.url), "utf8");
    const json = JSON.parse(md.split("```json")[1].split("```")[0]);
    const api = json.api;
    const fill = (v: any, vars: Record<string, string>): any =>
      typeof v === "string" ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k]) : Array.isArray(v) ? v.map((x) => fill(x, vars)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, vars)])) : v;

    // Play it the way Byte would: start, save, then only manifest actions.
    const startRes = await post(api.start.path, fill(api.start.body, { callsign: "Byte" }));
    const started = await startRes.json();
    const vars: Record<string, string> = {};
    for (const [k, path] of Object.entries(api.start.save)) vars[k] = started[path as string];
    expect(vars.breachRun).toBeTruthy();
    expect(vars.playToken).toBeTruthy();
    // Byte sends no turn: the manifest must not ask for one (the server treats turn as optional).
    const call = async (name: string, params: Record<string, string> = {}) => {
      const a = api.actions.find((x: any) => x.name === name);
      expect(a.params.turn).toBeUndefined();
      expect(JSON.stringify(a.body)).not.toContain("turn");
      const v = { ...vars, ...params };
      const res = await fetch(base + fill(a.path, v), {
        method: a.method,
        headers: { "Content-Type": "application/json", [api.auth.header]: fill(api.auth.value, v) },
        body: JSON.stringify(fill(a.body, v)),
      });
      return await res.json();
    };
    expect((await call("scan")).error).toBeNull();
    expect((await call("open_door", { door: "left" })).error).toBeNull();
    const end = await call("cash_out");
    // Marathon: a run ending is NOT the end of Byte's game. It's an intermission, then the next run.
    expect(end.status).toBe("intermission");
    expect(api.finish.equals).toEqual(["session_over"]);
    expect(api.finish.equals).not.toContain(end.status);
    const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
    expect(typeof at(end, api.result.score.path)).toBe("number");
    expect(at(end, api.result.win.path)).toBe(false);
    for (const b of api.bets.filter((b: any) => b.type === "reach")) expect(typeof at(end, b.path)).toBe("number");
    const waited = await call("wait");
    expect(waited.error).toBeNull();
    expect(waited.status).toBe("intermission");
    const state = await (await fetch(base + fill(api.state.path, vars))).json();
    const noClock = ({ next_run_in, advice, ...rest }: any) => rest; // the countdown may tick between calls
    expect(noClock(state)).toEqual(noClock(waited));
    expect(api.actions.map((a: any) => a.name)).not.toContain("end_session"); // only the live ending ends it
    expect(api.watchUrl).toContain("/watch/{{breachRun}}");
    expect(api.result.score.label.length).toBeLessThanOrEqual(12);
    expect(md).not.toMatch(/send the current turn/i);
  });
});

describe("Solana wiring (fake chain)", () => {
  it("seals the day before the first run and writes a receipt when a run ends", async () => {
    const calls: string[] = [];
    const receipts: any[] = [];
    const chain = {
      async commitDay(day: number, hash: string) { calls.push(`commit:${day}:${hash.length}`); return "SIGDAY"; },
      async recordRun(r: any) { calls.push("record"); receipts.push(r); return "SIGRUN"; },
    };
    const app = createApp({ store: new MemoryStore(), today: () => 20261129, makeSeed: () => "ab".repeat(32), chain, byteMinMoveGapMs: 0 });
    const req = (path: string, body?: unknown, tok?: string) =>
      app.request(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const s = await (await req("/api/runs", { player: "chain-test", mode: "byte" })).json();
    expect(calls).toEqual(["commit:20261129:64"]); // committed before the run existed
    await req("/api/runs", { player: "second" });
    expect(calls).toHaveLength(1); // once per day
    await req(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left" }, s.play_token);
    const end = await (await req(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token)).json();
    for (let i = 0; i < 50 && !receipts.length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(receipts).toEqual([{ run_id: s.current_run_id, day: 20261129, mode: "byte", player: "chain-test", moves_hash: end.result.moves_hash,
      score: end.score, status: "cashed_out", floors_cleared: end.result.floors_cleared }]);
    let after: any;
    for (let i = 0; i < 50; i++) { after = await (await req(`/api/runs/${s.run_id}`)).json(); if (after.result.receipt_tx) break; await new Promise((r) => setTimeout(r, 10)); }
    expect(after.result.receipt_tx).toBe("SIGRUN");
  });

  it("keeps the game playable when the chain is down", async () => {
    const chain = { async commitDay(): Promise<string | null> { throw new Error("rpc down"); }, async recordRun(): Promise<string | null> { throw new Error("rpc down"); } };
    const app = createApp({ store: new MemoryStore(), chain, byteMinMoveGapMs: 0 });
    const err = console.error; console.error = () => {};
    try {
      const res = await app.request("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      expect(res.status).toBe(201);
    } finally { console.error = err; }
  });
});

describe("replay endpoint", () => {
  it("hides the move log until the day is revealed, then it replays to the same score", async () => {
    const store = new MemoryStore();
    const app = createApp({ store, today: () => 20261127, makeSeed: () => "cd".repeat(32), byteMinMoveGapMs: 0 });
    const post = (path: string, body: unknown, tok?: string) => app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) });
    const s = await (await post("/api/runs", { player: "v" })).json();
    await post(`/api/runs/${s.run_id}/moves`, { move: "scan" }, s.play_token);
    await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "middle" }, s.play_token);
    const end = await (await post(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token)).json();
    expect((await app.request(`/api/runs/${s.run_id}/replay`)).status).toBe(403);
    await store.markRevealed(20261127);
    const pub = await (await app.request(`/api/runs/${s.run_id}/replay`)).json();
    expect(pub.moves_hash).toBe(end.result.moves_hash);
    const again = replay({ run_id: s.run_id, player: "v", mode: "human", day: 20261127, seed: pub.seed }, pub.moves);
    expect([again.score, again.status]).toEqual([end.score, end.status]);
  });
});

describe("fresh vault per Byte run", () => {
  it("Byte runs each get their own vault, human runs share the daily one, and Byte runs replay", async () => {
    const store = new MemoryStore();
    const DAY2 = 20261211;
    const app = createApp({ store, today: () => DAY2, makeSeed: () => "ef".repeat(32), byteMinMoveGapMs: 0 });
    const post = (path: string, body: unknown, tok?: string) => app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) });

    const runs = [];
    for (let i = 0; i < 6; i++) runs.push(await (await post("/api/runs", { player: "Byte", mode: "byte" })).json());
    for (const r of runs) expect(r.vault).toBe("fresh");
    const layouts = runs.map((r) => JSON.stringify(replay({ run_id: r.current_run_id, player: "Byte", mode: "byte", day: DAY2, seed: "ef".repeat(32), vault: "fresh" }, []).layout));
    expect(new Set(layouts).size).toBeGreaterThan(1);
    const human = await (await post("/api/runs", { player: "h" })).json();
    expect(human.vault).toBe("daily");

    const s = runs[0];
    await post(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left" }, s.play_token);
    const end = await (await post(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token)).json();
    await store.markRevealed(DAY2);
    const pub = await (await app.request(`/api/runs/${s.current_run_id}/replay`)).json();
    expect(pub.vault).toBe("fresh");
    const again = replay({ run_id: s.current_run_id, player: pub.player, mode: "byte", day: DAY2, seed: pub.seed, vault: vaultKindFor("byte", DAY2) }, pub.moves);
    expect([again.score, again.status]).toEqual([end.last_result.score, end.last_result.status]);
  });

  it("vault kind follows only from mode and day, so old receipts still verify", () => {
    expect(vaultKindFor("byte", 20261210)).toBe("daily");
    expect(vaultKindFor("byte", 20261211)).toBe("fresh");
    expect(vaultKindFor("human", 20261211)).toBe("daily");
    expect(vaultKindFor("human", 20261212)).toBe("fresh");
  });
});

describe("fresh vault per human run", () => {
  it("human runs each get their own vault from 20261212 and replay to the same result", async () => {
    const store = new MemoryStore();
    const DAY3 = 20261213;
    const SEED3 = "a7".repeat(32);
    const app = createApp({ store, today: () => DAY3, makeSeed: () => SEED3, byteMinMoveGapMs: 0 });
    const post = (path: string, body: unknown, tok?: string) => app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) });

    const a = await (await post("/api/runs", { player: "h1" })).json();
    const b = await (await post("/api/runs", { player: "h2" })).json();
    expect(a.vault).toBe("fresh");
    expect(b.vault).toBe("fresh");

    await post(`/api/runs/${a.run_id}/moves`, { move: "open_door", door: "left" }, a.play_token);
    const end = await (await post(`/api/runs/${a.run_id}/moves`, { move: "cash_out" }, a.play_token)).json();
    await store.markRevealed(DAY3);
    const pub = await (await app.request(`/api/runs/${a.run_id}/replay`)).json();
    expect(pub.vault).toBe("fresh");
    const again = replay({ run_id: a.run_id, player: pub.player, mode: "human", day: DAY3, seed: pub.seed, vault: vaultKindFor("human", DAY3) }, pub.moves);
    expect([again.score, again.status]).toEqual([end.score, end.status]);
  });
});

describe("vote page + QR", () => {
  it("watch page carries a QR for the https vote link; /vote serves a phone page", async () => {
    const app = createApp({ store: new MemoryStore(), byteMinMoveGapMs: 0 });
    const html = await (await app.request("http://internal:10000/watch/abc123", { headers: { "x-forwarded-proto": "https", host: "breach.example.com" } })).text();
    const { qrRows } = await import("../src/api/pages.js");
    expect(html).toContain(JSON.stringify(qrRows("https://breach.example.com/vote/abc123")));
    const vote = await app.request("/vote/abc123");
    expect(vote.headers.get("content-type")).toMatch(/^text\/html/);
    const v = await vote.text();
    expect(v).toContain('data-door="left"');
    expect(v).toContain("/votes");
  });
});

describe("Byte marathon sessions", () => {
  const DAY4 = 20261215;
  const SEED4 = "b4".repeat(32);
  function setup(chain?: any) {
    const store = new MemoryStore();
    let t = 1_000_000;
    const app = createApp({ store, today: () => DAY4, makeSeed: () => SEED4, now: () => t, chain, byteMinMoveGapMs: 0 });
    const send = (path: string, body?: unknown, tok?: string) =>
      app.request(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = async (path: string, body?: unknown, tok?: string) => (await send(path, body, tok)).json();
    return { store, app, send, json, advance: (ms: number) => { t += ms; } };
  }
  const start = async (x: ReturnType<typeof setup>) => {
    const res = await x.send("/api/runs", { player: "Byte", mode: "byte" });
    expect(res.status).toBe(201);
    return res.json();
  };

  it("a finished run shows an 8 s intermission, then a fresh vault starts by itself", async () => {
    const x = setup();
    const s = await start(x);
    expect(s).toMatchObject({ status: "playing", done: false, floor: 1, session: { run_number: 1, runs_completed: 0, total_loot: 0, best_score: 0, escapes: 0 } });
    const run1 = s.current_run_id;
    expect(run1).not.toBe(s.run_id);
    await x.json(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left" }, s.play_token);
    const end = await x.json(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token);
    if (end.last_result.status !== "busted") expect(end.last_result.status).toBe("cashed_out");
    expect(end).toMatchObject({ run_id: s.run_id, current_run_id: run1, status: "intermission", done: false, next_run_in: 8, legal_moves: ["wait"] });
    expect(end.advice).toBe("Run over: recap it for chat; a fresh vault starts in 8s");
    expect(end.last_result).toMatchObject({ run_id: run1, score: end.score, floor: end.floor });
    expect(end.session).toMatchObject({ run_number: 1, runs_completed: 1, total_loot: end.score, best_score: end.score });

    x.advance(5_000);
    expect((await x.json(`/api/runs/${s.run_id}`)).next_run_in).toBe(3);
    x.advance(3_000);
    const next = await x.json(`/api/runs/${s.run_id}`);
    expect(next).toMatchObject({ run_id: s.run_id, status: "playing", floor: 1, loot: 0, hp: RULES.start.hp, next_run_in: null, session: { run_number: 2, runs_completed: 1 } });
    expect(next.current_run_id).not.toBe(run1);
    expect(next.turn).toBeGreaterThan(end.turn); // turns keep rising across runs
    // The same token keeps playing the new run.
    const m = await x.json(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "middle" }, s.play_token);
    expect(m.error).toBeNull();
    expect(m.current_run_id).toBe(next.current_run_id);
    // Racing readers start the next run only once.
    const again = await x.json(`/api/runs/${s.run_id}`);
    expect(again.session.run_number).toBe(2);
  });

  it("game moves during the intermission are a friendly 409 with the full state; wait is fine", async () => {
    const x = setup();
    const s = await start(x);
    await x.json(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token);
    const res = await x.send(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left" }, s.play_token);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/Intermission, wait/);
    expect(body.status).toBe("intermission");
    expect(body.legal_moves).toEqual(["wait"]);
    const w = await x.send(`/api/runs/${s.run_id}/moves`, { move: "wait" }, s.play_token);
    expect(w.status).toBe(200);
    expect((await w.json()).error).toBeNull();
    // Votes are closed between runs, and reset for the new run.
    expect((await x.send(`/api/runs/${s.run_id}/votes`, { voter: "v", door: "left" })).status).toBe(400);
    x.advance(8_000);
    const fresh = await x.json(`/api/runs/${s.run_id}`);
    expect(fresh.crowd).toEqual({ floor: 1, votes: { left: 0, middle: 0, right: 0 }, trusted_votes: { left: 0, middle: 0, right: 0 } });
    expect((await x.json(`/api/runs/${s.run_id}/votes`, { voter: "v", door: "left" })).ok).toBe(true);
  });

  it("never ends by itself while the agent keeps playing, across many runs and hours", async () => {
    const x = setup();
    const s = await start(x);
    let st = s;
    const rand = rng(3);
    for (let i = 0; i < 400; i++) {
      x.advance(9 * 60_000); // just under the idle limit between agent calls
      if (st.status === "intermission") st = await x.json(`/api/runs/${s.run_id}/moves`, { move: "wait" }, s.play_token);
      else st = await x.json(`/api/runs/${s.run_id}/moves`, BOTS.random(st, rand), s.play_token);
      expect(st.status).not.toBe("session_over");
      expect(st.done).toBe(false);
    }
    expect(st.session.run_number).toBeGreaterThan(5);
    expect(st.session.runs_completed).toBeGreaterThanOrEqual(st.session.run_number - 1);
  });

  it("10 minutes without the agent = session_over (sticky); the watch page polling doesn't keep it alive", async () => {
    const x = setup();
    const s = await start(x);
    for (let i = 0; i < 12; i++) { x.advance(60_000); await x.json(`/api/runs/${s.run_id}`); } // unauthenticated watch polls
    const over = await x.json(`/api/runs/${s.run_id}`);
    expect(over).toMatchObject({ status: "session_over", done: true, legal_moves: [] });
    const late = await x.json(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: "left" }, s.play_token);
    expect(late.status).toBe("session_over");
    expect(late.error).toMatch(/live is over/);
  });

  it("authenticated state reads count as activity", async () => {
    const x = setup();
    const s = await start(x);
    for (let i = 0; i < 4; i++) { x.advance(6 * 60_000); await x.json(`/api/runs/${s.run_id}`, undefined, s.play_token); }
    expect((await x.json(`/api/runs/${s.run_id}`)).status).toBe("playing");
  });

  it("end_session ends it at once", async () => {
    const x = setup();
    const s = await start(x);
    const out = await x.json(`/api/runs/${s.run_id}/moves`, { move: "end_session" }, s.play_token);
    expect(out).toMatchObject({ status: "session_over", done: true });
    expect((await x.json(`/api/runs/${s.run_id}`)).status).toBe("session_over");
    expect((await x.send(`/api/runs/${s.run_id}/moves`, { move: "end_session" })).status).toBe(401);
  });

  it("stale turns from an earlier run are rejected", async () => {
    const x = setup();
    const s = await start(x);
    await x.json(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token);
    x.advance(8_000);
    const now = await x.json(`/api/runs/${s.run_id}`);
    const stale = await x.json(`/api/runs/${s.run_id}/moves`, { move: "scan", turn: 0 }, s.play_token);
    expect(stale.error).toMatch(/Stale move/);
    const ok = await x.json(`/api/runs/${s.run_id}/moves`, { move: "scan", turn: now.turn }, s.play_token);
    expect(ok.error).toBeNull();
    expect(ok.turn).toBe(now.turn + 1);
  });

  it("each run gets its own receipt and replays on its own vault (verify works per run)", async () => {
    const receipts: any[] = [];
    const chain = { async commitDay() { return "SIGDAY"; }, async recordRun(r: any) { receipts.push(r); return "SIG" + receipts.length; } };
    const x = setup(chain);
    const s = await start(x);
    const played: { run_id: string; score: number; status: string; moves_hash: string }[] = [];
    let st = s;
    for (let r = 0; r < 3; r++) {
      st = await x.json(`/api/runs/${s.run_id}/moves`, { move: "open_door", door: (["left", "middle", "right"] as const)[r] }, s.play_token);
      if (st.status === "playing") st = await x.json(`/api/runs/${s.run_id}/moves`, { move: "cash_out" }, s.play_token);
      expect(st.status).toBe("intermission");
      played.push({ run_id: st.current_run_id, score: st.last_result.score, status: st.last_result.status, moves_hash: st.result.moves_hash });
      x.advance(8_000);
      st = await x.json(`/api/runs/${s.run_id}`);
    }
    for (let i = 0; i < 50 && receipts.length < 3; i++) await new Promise((r) => setTimeout(r, 10));
    expect(receipts.map((r) => r.run_id)).toEqual(played.map((p) => p.run_id));
    expect(new Set(played.map((p) => p.run_id)).size).toBe(3);
    expect(st.session.total_loot).toBe(played.reduce((a, p) => a + p.score, 0));
    await x.store.markRevealed(DAY4);
    for (const p of played) {
      const pub = await x.json(`/api/runs/${p.run_id}/replay`);
      expect(pub.moves_hash).toBe(p.moves_hash);
      const again = replay({ run_id: p.run_id, player: "Byte", mode: "byte", day: DAY4, seed: pub.seed, vault: vaultKindFor("byte", DAY4) }, pub.moves);
      expect([again.score, again.status]).toEqual([p.score, p.status]);
    }
    // A run inside a session can't be moved directly, only through the session.
    expect((await x.send(`/api/runs/${played[0].run_id}/moves`, { move: "scan" }, s.play_token)).status).toBe(401);
  });

  it("human mode is unchanged: one run, no session fields, sticky end", async () => {
    const x = setup();
    const h = await (await x.send("/api/runs", { player: "h", mode: "human" })).json();
    expect(h).not.toHaveProperty("session");
    expect(h).not.toHaveProperty("current_run_id");
    const end = await x.json(`/api/runs/${h.run_id}/moves`, { move: "cash_out" }, h.play_token);
    expect(end).toMatchObject({ status: "cashed_out", done: true });
    x.advance(60 * 60_000);
    expect((await x.json(`/api/runs/${h.run_id}`)).status).toBe("cashed_out");
  });
});

describe("Byte pacing", () => {
  it("holds each Byte move until 12 s after the previous one (never rejects); human runs are not held", async () => {
    const { BYTE_MIN_MOVE_GAP_MS, BYTE_MAX_HOLD_MS } = await import("../src/api/app.js");
    expect(BYTE_MIN_MOVE_GAP_MS).toBe(12_000);
    let t = 5_000_000;
    const slept: number[] = [];
    const app = createApp({ store: new MemoryStore(), today: () => 20261215, makeSeed: () => "c5".repeat(32), now: () => t,
      sleep: async (ms) => { slept.push(ms); t += ms; } });
    const send = async (body: unknown, id: string, tok: string) =>
      app.request(`/api/runs/${id}/moves`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok }, body: JSON.stringify(body) });
    const s = await (await app.request("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "byte" }) })).json();

    const first = await send({ move: "scan" }, s.run_id, s.play_token);
    expect(first.status).toBe(200);
    expect(slept).toEqual([]); // nothing to wait for yet
    t += 4_000; // Byte took 4 s to think
    const second = await (await send({ move: "open_door", door: "left" }, s.run_id, s.play_token)).json();
    expect(second.error).toBeNull(); // held, then answered normally
    expect(slept).toEqual([8_000]);
    t += 20_000; // a slow step: no hold
    await send({ move: "wait" }, s.run_id, s.play_token);
    expect(slept).toEqual([8_000]);
    // Back-to-back calls: each hold is capped below Byte's 12 s call timeout.
    await send({ move: "wait" }, s.run_id, s.play_token);
    expect(slept[slept.length - 1]).toBe(BYTE_MAX_HOLD_MS);
    expect(BYTE_MAX_HOLD_MS).toBeLessThan(12_000);
    // end_session is never held.
    const n = slept.length;
    await send({ move: "end_session" }, s.run_id, s.play_token);
    expect(slept.length).toBe(n);

    const h = await (await app.request("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json();
    await send({ move: "scan" }, h.run_id, h.play_token);
    await send({ move: "open_door", door: "left" }, h.run_id, h.play_token);
    expect(slept.length).toBe(n); // human mode unchanged
  });
});
