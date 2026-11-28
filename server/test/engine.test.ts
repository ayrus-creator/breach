import { describe, it, expect } from "vitest";
import { newRun, applyMove, publicState, replay, legalMoves, danger, advice, type Run } from "../src/engine/engine.js";
import { simulate } from "../src/sim/sim.js";
import { floorLayout, vaultLayout, newSeed, seedHash } from "../src/engine/layout.js";
import { RULES, DOORS, type Door, type Content } from "../src/engine/rules.js";

const SEED = "ab".repeat(32);
const opts = { run_id: "r1", player: "tester", mode: "human" as const, day: 1, seed: SEED };
const doorWith = (run: Run, c: Content) => DOORS.find((d) => run.layout[run.floor - 1].doors[d] === c);
const ok = (run: Run, move: any) => {
  const res = applyMove(run, move, run.turn);
  expect(res.error).toBeNull();
  return res.run;
};
/** Find a seed whose floor 1 has the given content (for testing specific doors). */
const seedWhere = (pred: (doors: Record<Door, Content>) => boolean) => {
  for (let i = 0; i < 10000; i++) {
    const s = i.toString(16).padStart(64, "0");
    if (pred(floorLayout(s, 1).doors)) return s;
  }
  throw new Error("no seed found");
};

describe("layout", () => {
  it("is deterministic per seed and differs across seeds", () => {
    expect(vaultLayout(SEED)).toEqual(vaultLayout(SEED));
    expect(vaultLayout(SEED)).not.toEqual(vaultLayout(newSeed()));
  });
  it("every floor has exactly one guard, one trap and one cash-or-key", () => {
    for (let i = 0; i < 200; i++) {
      for (const f of vaultLayout(newSeed())) {
        const c = Object.values(f.doors).sort();
        expect(c.filter((x) => x === "guard")).toHaveLength(1);
        expect(c.filter((x) => x === "trap")).toHaveLength(1);
        expect(c.filter((x) => x === "cash" || x === "key")).toHaveLength(1);
      }
    }
  });
  it("key floors are roughly 20%", () => {
    let keys = 0, total = 0;
    for (let i = 0; i < 1000; i++) for (const f of vaultLayout(newSeed())) { total++; if (Object.values(f.doors).includes("key")) keys++; }
    expect(keys / total).toBeGreaterThan(0.17);
    expect(keys / total).toBeLessThan(0.23);
  });
  it("seed hash is sha256 of the seed bytes", () => {
    expect(seedHash("00".repeat(32))).toBe("66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925");
  });
});

describe("moves", () => {
  it("starts with the design's numbers", () => {
    const s = publicState(newRun(opts));
    expect(s).toMatchObject({ status: "playing", done: false, turn: 0, floor: 1, hp: RULES.start.hp, energy: RULES.start.energy, alarm: 0, key: false, loot: 0, score: 0, result: null });
    expect(s.legal_moves).toEqual(["open_door", "scan", "cash_out"]);
  });

  it("cash gives 100 x floor, then next floor adds the per-floor alarm", () => {
    const run = newRun({ ...opts, seed: seedWhere((d) => Object.values(d).includes("cash")) });
    const r = ok(run, { move: "open_door", door: doorWith(run, "cash") });
    expect(r).toMatchObject({ loot: 100, floor: 2, alarm: RULES.alarmPerFloorEntered, turn: 1 });
  });

  it("alarmReliefPerCash lowers alarm on cash, never below 0", () => {
    const saved = RULES.alarmReliefPerCash;
    (RULES as any).alarmReliefPerCash = 5;
    try {
      const run = newRun({ ...opts, seed: seedWhere((d) => Object.values(d).includes("cash")) });
      const hot = ok({ ...run, alarm: 40 }, { move: "open_door", door: doorWith(run, "cash") });
      expect(hot.alarm).toBe(40 - 5 + RULES.alarmPerFloorEntered);
      const cold = ok(run, { move: "open_door", door: doorWith(run, "cash") });
      expect(cold.alarm).toBe(RULES.alarmPerFloorEntered);
    } finally {
      (RULES as any).alarmReliefPerCash = saved;
    }
  });

  it("guard costs 1 hp without a key; key absorbs one guard", () => {
    const run = newRun(opts);
    const r = ok(run, { move: "open_door", door: doorWith(run, "guard") });
    expect(r.hp).toBe(RULES.start.hp - 1);
    const withKey = { ...r, key: true };
    const r2 = ok(withKey, { move: "open_door", door: doorWith(withKey, "guard") });
    expect(r2).toMatchObject({ hp: RULES.start.hp - 1, key: false });
  });

  it("key door sets key = true", () => {
    const run = newRun({ ...opts, seed: seedWhere((d) => Object.values(d).includes("key")) });
    expect(ok(run, { move: "open_door", door: doorWith(run, "key") }).key).toBe(true);
  });

  it("trap adds alarm; alarm >= limit busts with score 0", () => {
    const run = newRun(opts);
    const r = ok(run, { move: "open_door", door: doorWith(run, "trap") });
    expect(r.alarm).toBe(RULES.alarmPerTrap + RULES.alarmPerFloorEntered);
    const hot = { ...r, alarm: RULES.alarmLimit - RULES.alarmPerTrap, loot: 500 };
    const r2 = ok(hot, { move: "open_door", door: doorWith(hot, "trap") });
    expect(r2).toMatchObject({ status: "busted", score: 0 });
  });

  it("hp 0 busts", () => {
    const run = { ...newRun(opts), hp: 1 };
    expect(ok(run, { move: "open_door", door: doorWith(run, "guard") }).status).toBe("busted");
  });

  it("scan costs 1 energy, reveals a hazard, and two scans reveal both hazards", () => {
    let run = ok(newRun(opts), { move: "scan" });
    expect(run.energy).toBe(RULES.start.energy - RULES.scanCost);
    let s = publicState(run);
    const r1 = s.doors.filter((d) => d.revealed);
    expect(r1).toHaveLength(1);
    expect(run.layout[0].doors[r1[0].door]).toBe(r1[0].revealed);
    run = ok(run, { move: "scan" });
    s = publicState(run);
    expect(s.doors.filter((d) => d.revealed)).toHaveLength(2);
    expect(s.legal_moves).not.toContain("scan"); // nothing left to scan
  });

  it("scan is not allowed at energy 0", () => {
    const run = { ...newRun(opts), energy: 0 };
    expect(legalMoves(run)).not.toContain("scan");
    expect(applyMove(run, { move: "scan" }).error).toMatch(/Illegal move/);
  });

  it("cash_out ends with score = loot", () => {
    const run = ok({ ...newRun(opts), loot: 700 }, { move: "cash_out" });
    expect(publicState(run)).toMatchObject({ status: "cashed_out", done: true, score: 700, legal_moves: [] });
  });

  it("clearing floor 10 escapes with loot x 1.5; floors 8-10 pay double", () => {
    let run: Run = { ...newRun(opts), floor: 10, loot: 1001 };
    const door = doorWith(run, "cash") ?? doorWith(run, "key")!;
    const isCash = run.layout[9].doors[door] === "cash";
    run = ok(run, { move: "open_door", door });
    const loot = 1001 + (isCash ? 100 * 10 * 2 : 0);
    expect(run).toMatchObject({ status: "escaped", loot, score: Math.round(loot * 1.5) });
  });
});

describe("api-safety rules", () => {
  it("rejects stale turns in words and keeps state", () => {
    const run = newRun(opts);
    const res = applyMove(run, { move: "scan" }, 5);
    expect(res.error).toMatch(/Stale move.*turn 5.*current turn is 0/);
    expect(res.run).toBe(run);
  });
  it("finished state is sticky", () => {
    const run = ok(newRun(opts), { move: "cash_out" });
    const res = applyMove(run, { move: "open_door", door: "left" });
    expect(res.error).toMatch(/run is over/);
    expect(res.run).toBe(run);
  });
  it("rejects unknown moves and doors", () => {
    expect(applyMove(newRun(opts), { move: "dance" } as any).error).toMatch(/Illegal move/);
    expect(applyMove(newRun(opts), { move: "open_door", door: "up" } as any).error).toMatch(/Unknown door/);
  });
  it("public state never leaks the seed or unscanned doors", () => {
    const json = JSON.stringify(publicState(newRun(opts)));
    expect(json).not.toContain(SEED);
    expect(json).not.toMatch(/:"(cash|key|guard|trap)"/); // door contents as values (not "cash_out" or the "key" field)
  });
  it("public state is well under the 64 KB Byte limit", () => {
    expect(JSON.stringify(publicState(newRun(opts))).length).toBeLessThan(4000);
  });
});

describe("replay", () => {
  it("replaying the move log reproduces the same final run and moves_hash", () => {
    let run = newRun(opts);
    const doorsSeq: Door[] = ["left", "middle", "right"];
    let i = 0;
    while (run.status === "playing") {
      const move = run.energy > 0 && i % 3 === 0 ? { move: "scan" as const } : { move: "open_door" as const, door: doorsSeq[i % 3] };
      run = ok(run, move);
      i++;
    }
    const again = replay(opts, run.moves);
    expect(publicState(again)).toEqual(publicState(run));
  });
});

describe("danger read-out (next_floor_alarm, continuing_busts_you, warning)", () => {
  const at = (patch: Partial<Run>) => ({ ...newRun(opts), ...patch });

  it("calm start: no warning, next floor alarm = alarm + per-floor", () => {
    const d = danger(newRun(opts));
    expect(d).toEqual({ next_floor_alarm: RULES.alarmPerFloorEntered, continuing_busts_you: false, warning: null });
    expect(publicState(newRun(opts))).toMatchObject(d);
  });

  it("a trap that would bust (after the +3 entry) sets the flag and says to scan", () => {
    const alarm = RULES.alarmLimit - RULES.alarmPerTrap - RULES.alarmPerFloorEntered; // trap + entry = exactly the limit
    const d = danger(at({ alarm }));
    expect(d.continuing_busts_you).toBe(true);
    expect(d.warning).toMatch(/trap would bust you/i);
    expect(d.warning).toMatch(/scan/i);
    expect(danger(at({ alarm: alarm - 1 })).continuing_busts_you).toBe(false);
  });

  it("scanning the deadly trap rules it out: flag off, warning names the door to avoid", () => {
    const run = at({ alarm: 80 });
    const trap = doorWith(run, "trap")!;
    const d = danger({ ...run, revealed: { [trap]: "trap" } });
    expect(d.continuing_busts_you).toBe(false);
    expect(d.warning).toContain(`Do not open the ${trap} door`);
  });

  it("no energy left: tells you to cash out", () => {
    expect(danger(at({ alarm: 80, energy: 0 })).warning).toMatch(/No scan left: cash out/);
  });

  it("guard at 1 hp busts unless you hold a key", () => {
    expect(danger(at({ hp: 1 })).continuing_busts_you).toBe(true);
    expect(danger(at({ hp: 1 })).warning).toMatch(/guard would bust you/i);
    expect(danger(at({ hp: 1, key: true })).continuing_busts_you).toBe(false);
  });

  it("when entering the next floor alone busts you, every door is deadly", () => {
    const d = danger(at({ alarm: RULES.alarmLimit - RULES.alarmPerFloorEntered }));
    expect(d.continuing_busts_you).toBe(true);
    expect(d.warning).toMatch(/every door busts you\. Cash out now/);
  });

  it("last floor: no next floor (null), no entry alarm, only the trap itself counts", () => {
    const f = RULES.maxFloors;
    expect(danger(at({ floor: f, alarm: 74 })).next_floor_alarm).toBeNull();
    expect(danger(at({ floor: f, alarm: 74 })).continuing_busts_you).toBe(false); // 74 + 25 = 99
    expect(danger(at({ floor: f, alarm: 75 })).continuing_busts_you).toBe(true);  // 75 + 25 = 100
  });

  it("one hit away: warns to scan first while you still have energy", () => {
    expect(danger(at({ hp: 2 })).warning).toMatch(/one hit from busting\. Scan first/);
    expect(danger(at({ hp: 2, energy: 0 })).warning).toBeNull();
  });

  it("the flag matches reality: whenever it is false, no unrevealed door busts you", () => {
    for (let i = 0; i < 300; i++) {
      let run = newRun({ ...opts, seed: newSeed() });
      while (run.status === "playing") {
        const d = danger(run);
        if (!d.continuing_busts_you)
          for (const door of DOORS) if (!run.revealed[door])
            expect(applyMove(run, { move: "open_door", door }).run.status).not.toBe("busted");
        const moves = legalMoves(run);
        const pick = Math.random();
        run = applyMove(run, moves.includes("scan") && pick < 0.3 ? { move: "scan" }
          : { move: "open_door", door: DOORS[Math.floor(Math.random() * 3)] }).run;
      }
      expect(danger(run)).toEqual({ next_floor_alarm: null, continuing_busts_you: false, warning: null });
    }
  });
});

describe("advice (the BREACH.md strategy in one line)", () => {
  const at = (patch: Partial<Run>) => ({ ...newRun(opts), ...patch });
  const trapEdge = RULES.alarmLimit - RULES.alarmPerTrap - RULES.alarmPerFloorEntered; // a trap here busts you

  it("floors 1-4 are cheap: just pick a door (the old too-cautious spot: floor 2, alarm 3)", () => {
    expect(advice(at({ floor: 2, alarm: 3, loot: 100 }))).toBe("safe floor — just pick a door");
    expect(publicState(at({ floor: 2, alarm: 3 })).advice).toBe("safe floor — just pick a door");
  });
  it("danger with a scan left: scan before choosing (even on early floors at hp 1 / high alarm)", () => {
    expect(advice(at({ floor: 2, hp: 1 }))).toBe("one more hit busts you — scan before choosing");
    expect(advice(at({ floor: 6, alarm: trapEdge }))).toBe("one more hit busts you — scan before choosing");
  });
  it("no scans: cash out on floor 8+ or when two doors could bust you; one deadly door on 5-7 = keep climbing", () => {
    expect(advice(at({ floor: 8, alarm: trapEdge, energy: 0 }))).toMatch(/cash out/);
    expect(advice(at({ floor: 6, alarm: trapEdge, hp: 1, energy: 0 }))).toMatch(/cash out/);
    expect(advice(at({ floor: 6, alarm: trapEdge, energy: 0 }))).toMatch(/keep climbing/);
  });
  it("every door busts you: cash out now; finished runs get no advice", () => {
    expect(advice(at({ floor: 5, alarm: RULES.alarmLimit - 1 }))).toMatch(/cash out now/);
    expect(advice({ ...newRun(opts), status: "escaped" })).toBeNull();
  });
  it("calm late floors: pick a door and save scans (never cash out while safe)", () => {
    expect(advice(at({ floor: 6, alarm: 20 }))).toBe("no deadly door yet — pick a door, save scans for danger");
  });
  it("a bot that only follows advice escapes ~30-40% of random vaults and rarely busts", () => {
    const r = simulate("strategy", 3000, 7);
    const esc = parseFloat(r.escaped), bust = parseFloat(r.busted);
    expect(esc).toBeGreaterThanOrEqual(27);
    expect(esc).toBeLessThanOrEqual(42);
    expect(bust).toBeLessThan(10);
  });
});
