// BREACH rules engine. Pure: no network, no database, no clock. (seed, moves) -> state.
import { RULES, DOORS, type Content, type Door } from "./rules.js";
import { vaultLayout, runVaultSeed, sha256Hex, type Floor } from "./layout.js";

export type Status = "playing" | "cashed_out" | "busted" | "escaped";
export type Move = { move: "open_door"; door: Door } | { move: "scan" } | { move: "cash_out" };
export type MoveName = Move["move"];
export type VaultKind = "daily" | "fresh";

/** First UTC day on which Byte runs each get their own vault. */
export const FRESH_BYTE_VAULTS_FROM_DAY = 20261211;
/** First UTC day on which human runs each get their own vault (so replays can't be used to memorize doors). */
export const FRESH_HUMAN_VAULTS_FROM_DAY = 20261212;
/**
 * The vault kind follows from public facts only (mode + day), so the server can't pick it per run.
 * "fresh" (own vault from day seed + run id): Byte from FRESH_BYTE_VAULTS_FROM_DAY, humans from
 * FRESH_HUMAN_VAULTS_FROM_DAY. Earlier runs used the shared "daily" vault.
 */
export const vaultKindFor = (mode: "human" | "byte", day: number): VaultKind =>
  (mode === "byte" && day >= FRESH_BYTE_VAULTS_FROM_DAY) || (mode === "human" && day >= FRESH_HUMAN_VAULTS_FROM_DAY)
    ? "fresh"
    : "daily";

export type LastEvent =
  | { floor: number; door: Door; found: Content; effect: string }
  | { floor: number; door: Door; found: "scan"; effect: string }
  | { floor: number; door: null; found: "cash_out"; effect: string };

export type Run = {
  run_id: string;
  player: string;
  mode: "human" | "byte";
  day: number;
  /** "fresh": this run's own vault from runVaultSeed(seed, run_id). Missing = "daily". */
  vault?: VaultKind;
  seed: string; // secret until the day is revealed; never put in public state
  layout: Floor[];
  status: Status;
  turn: number;
  floor: number;
  hp: number;
  energy: number;
  alarm: number;
  key: boolean;
  loot: number;
  score: number;
  revealed: Partial<Record<Door, "guard" | "trap">>; // scan results on the current floor
  last_event: LastEvent | null;
  moves: string[]; // canonical move log, e.g. "scan", "open_door:left"
  floors_cleared: number;
  /** Solana tx of this run's on-chain receipt, once written (after the run ends). */
  receipt_tx?: string | null;
};

export function newRun(opts: {
  run_id: string; player: string; mode: "human" | "byte"; day: number; seed: string; vault?: VaultKind;
}): Run {
  const vault = opts.vault ?? "daily";
  return {
    ...opts,
    vault,
    layout: vaultLayout(vault === "fresh" ? runVaultSeed(opts.seed, opts.run_id) : opts.seed),
    status: "playing",
    turn: 0,
    floor: 1,
    hp: RULES.start.hp,
    energy: RULES.start.energy,
    alarm: RULES.start.alarm,
    key: RULES.start.key,
    loot: RULES.start.loot,
    score: 0,
    revealed: {},
    last_event: null,
    moves: [],
    floors_cleared: 0,
  };
}

const hazardsLeftToScan = (run: Run) =>
  run.layout[run.floor - 1].scanOrder.filter((d) => !run.revealed[d]);

export function legalMoves(run: Run): MoveName[] {
  if (run.status !== "playing") return [];
  const moves: MoveName[] = ["open_door"];
  if (run.energy >= RULES.scanCost && hazardsLeftToScan(run).length > 0) moves.push("scan");
  moves.push("cash_out");
  return moves;
}

export type Danger = { next_floor_alarm: number | null; continuing_busts_you: boolean; warning: string | null };

/**
 * Danger read-out for the current floor, from what the player already knows (scan results, key).
 * continuing_busts_you = some door you have not ruled out would bust you (by alarm or hp) if you open it.
 * Scanning the deadly door rules it out, so the flag can go back to false after a scan.
 */
export function danger(run: Run): Danger {
  if (run.status !== "playing") return { next_floor_alarm: null, continuing_busts_you: false, warning: null };
  const limit = RULES.alarmLimit;
  const last = run.floor === RULES.maxFloors;
  const entry = last ? 0 : RULES.alarmPerFloorEntered; // alarm added when you step onto the next floor
  const next_floor_alarm = last ? null : run.alarm + entry;
  const afterTrap = run.alarm + RULES.alarmPerTrap + entry;

  const cashBusts = !last && run.alarm + entry >= limit;
  const trapBusts = afterTrap >= limit;
  const guardBusts = cashBusts || (!run.key && run.hp <= 1);
  const known = (c: "guard" | "trap") => DOORS.find((d) => run.revealed[d] === c) ?? null;
  const trapDoor = known("trap"), guardDoor = known("guard");
  const continuing_busts_you = cashBusts || (trapBusts && !trapDoor) || (guardBusts && !guardDoor);
  const canScan = legalMoves(run).includes("scan");

  const parts: string[] = [];
  if (cashBusts) {
    parts.push(`Entering floor ${run.floor + 1} puts the alarm at ${run.alarm + entry}: every door busts you. Cash out now.`);
  } else if (continuing_busts_you) {
    if (trapBusts && !trapDoor) parts.push(`A trap would bust you (alarm ${run.alarm} -> ${afterTrap}).`);
    if (guardBusts && !guardDoor) parts.push(`A guard would bust you (${run.hp} hp, no key).`);
    parts.push(canScan ? "Scan to find the deadly door, or cash out." : "No scan left: cash out to keep your loot.");
  } else {
    if (trapBusts && trapDoor) parts.push(`Do not open the ${trapDoor} door: that trap would bust you.`);
    if (guardBusts && guardDoor) parts.push(`Do not open the ${guardDoor} door: that guard would bust you.`);
    // One hit away: surviving this hazard would leave you a single trap/guard from busting next floor.
    if (!parts.length && !last && canScan) {
      const trapClose = !trapDoor && afterTrap + RULES.alarmPerTrap + RULES.alarmPerFloorEntered >= limit;
      const guardClose = !guardDoor && !run.key && run.hp === 2;
      if (trapClose || guardClose)
        parts.push(`Careful: a ${trapClose ? "trap" : "guard"} here would leave you one hit from busting. Scan first.`);
    }
  }
  return { next_floor_alarm, continuing_busts_you, warning: parts.length ? parts.join(" ") : null };
}

/**
 * One short line of advice for the current floor, in plain words, following the BREACH.md strategy:
 * floors 1-4 are cheap (just pick a door), scans are for danger, cash out only when a door you can't rule out
 * would bust you, no scan is left, and either two doors could bust you or you are on floor 8+.
 * The "strategy" sim bot plays by this line alone (escapes ~31% of random vaults).
 */
export function advice(run: Run): string | null {
  if (run.status !== "playing") return null;
  const last = run.floor === RULES.maxFloors;
  const entry = last ? 0 : RULES.alarmPerFloorEntered;
  if (!last && run.alarm + entry >= RULES.alarmLimit) return "every door busts you — cash out now";
  const canScan = legalMoves(run).includes("scan");
  const known = (c: Content) => DOORS.some((x) => run.revealed[x] === c);
  const trapDeadly = run.alarm + RULES.alarmPerTrap + entry >= RULES.alarmLimit && !known("trap");
  const guardDeadly = run.hp <= 1 && !run.key && !known("guard");
  const deadly = (trapDeadly ? 1 : 0) + (guardDeadly ? 1 : 0);
  if (deadly) {
    if (canScan) return "one more hit busts you — scan before choosing";
    if (deadly >= 2 || run.floor >= RULES.bonusFloorsFrom) return "one more hit busts you and no scans left — cash out";
    return "only one door here can bust you (1 in 3) and no scans left — keep climbing";
  }
  const bad = DOORS.find((x) => run.revealed[x] === "trap" || (run.revealed[x] === "guard" && !run.key));
  if (run.floor <= 4) return bad ? `safe floor — just avoid the ${bad} door` : "safe floor — just pick a door";
  if (bad) return `the ${bad} door is a known hazard — pick one of the other two`;
  if (last) return "last floor — pick a door and escape for loot x" + RULES.escapeMultiplier;
  return canScan ? "no deadly door yet — pick a door, save scans for danger" : "no scans left — pick a door and keep climbing";
}

export const movesHash = (moves: string[]) => sha256Hex(moves.join(","));

/** Apply one move. Never throws for bad input: returns the unchanged run plus an error sentence. */
export function applyMove(run: Run, move: Move, expectedTurn?: number): { run: Run; error: string | null } {
  const fail = (error: string) => ({ run, error });
  if (run.status !== "playing") return fail(`The run is over (${run.status}). No more moves are accepted.`);
  if (expectedTurn !== undefined && expectedTurn !== run.turn)
    return fail(`Stale move: you sent turn ${expectedTurn} but the current turn is ${run.turn}. Read the state and try again.`);

  const legal = legalMoves(run);
  if (!move || !legal.includes(move.move as MoveName))
    return fail(`Illegal move "${(move as any)?.move}". Legal moves now: ${legal.join(", ")}.`);

  const r: Run = { ...run, revealed: { ...run.revealed }, moves: [...run.moves] };
  const floor = r.layout[r.floor - 1];

  if (move.move === "scan") {
    const door = hazardsLeftToScan(r)[0];
    const found = floor.doors[door] as "guard" | "trap";
    r.energy -= RULES.scanCost;
    r.revealed[door] = found;
    r.last_event = { floor: r.floor, door, found: "scan", effect: `Scan: the ${door} door hides a ${found}.` };
    r.moves.push("scan");
  } else if (move.move === "cash_out") {
    r.status = "cashed_out";
    r.score = r.loot;
    r.last_event = { floor: r.floor, door: null, found: "cash_out", effect: `Cashed out with ${r.loot} loot.` };
    r.moves.push("cash_out");
  } else {
    const door = move.door;
    if (!DOORS.includes(door)) return fail(`Unknown door "${door}". Pick one of: ${DOORS.join(", ")}.`);
    const found = floor.doors[door];
    let effect: string;
    if (found === "cash") {
      const mult = r.floor >= RULES.bonusFloorsFrom ? RULES.bonusMultiplier : 1;
      const gain = RULES.cashPerFloor * r.floor * mult;
      r.loot += gain;
      const relief = Math.min(r.alarm, RULES.alarmReliefPerCash);
      r.alarm -= relief;
      effect = `Cash! +${gain} loot.` + (relief ? ` Alarm -${relief}.` : "");
    } else if (found === "key") {
      r.key = true;
      effect = "Found a key. The next guard is bypassed.";
    } else if (found === "guard") {
      if (r.key) {
        r.key = false;
        effect = "Guard! The key got you past (key used).";
      } else {
        r.hp -= 1;
        effect = "Guard! -1 hp.";
      }
    } else {
      r.alarm += RULES.alarmPerTrap;
      effect = `Trap! Alarm +${RULES.alarmPerTrap}.`;
    }
    r.last_event = { floor: r.floor, door, found, effect };
    r.moves.push(`open_door:${door}`);
    r.floors_cleared += 1;

    if (r.hp <= 0 || r.alarm >= RULES.alarmLimit) {
      r.status = "busted";
    } else if (r.floor === RULES.maxFloors) {
      r.status = "escaped";
      r.score = Math.round(r.loot * RULES.escapeMultiplier);
    } else {
      r.floor += 1;
      r.alarm += RULES.alarmPerFloorEntered;
      r.revealed = {};
      if (r.alarm >= RULES.alarmLimit) r.status = "busted";
    }
    if (r.status === "busted") {
      r.score = 0;
      r.last_event.effect += " BUSTED.";
    }
  }

  r.turn += 1;
  return { run: r, error: null };
}

/** Full public state JSON (BREACH_DESIGN.md "State JSON"). Never contains the seed or unrevealed doors. */
export function publicState(run: Run, extra: { crowd?: unknown; receipt_tx?: string | null; error?: string | null } = {}) {
  const done = run.status !== "playing";
  return {
    run_id: run.run_id,
    player: run.player,
    mode: run.mode,
    day: run.day,
    vault: run.vault ?? "daily",
    status: run.status,
    done,
    turn: run.turn,
    floor: run.floor,
    max_floors: RULES.maxFloors,
    hp: run.hp,
    max_hp: RULES.start.hp,
    energy: run.energy,
    alarm: run.alarm,
    alarm_limit: RULES.alarmLimit,
    ...danger(run),
    advice: advice(run),
    key: run.key,
    loot: run.loot,
    score: run.score,
    doors: DOORS.map((door) => ({ door, revealed: done ? null : (run.revealed[door] ?? null) })),
    legal_moves: legalMoves(run),
    last_event: run.last_event,
    crowd: extra.crowd ?? null,
    result: done
      ? {
          outcome: run.status,
          score: run.score,
          floors_cleared: run.floors_cleared,
          moves_hash: movesHash(run.moves),
          receipt_tx: extra.receipt_tx ?? null,
        }
      : null,
    error: extra.error ?? null,
  };
}

/** Replay a move log from scratch. Used by tests now and the verify script after reveal. */
export function replay(opts: Parameters<typeof newRun>[0], moves: string[]): Run {
  let run = newRun(opts);
  for (const m of moves) {
    const [name, door] = m.split(":");
    const res = applyMove(run, (name === "open_door" ? { move: name, door } : { move: name }) as Move);
    if (res.error) throw new Error(`Replay failed at "${m}": ${res.error}`);
    run = res.run;
  }
  return run;
}
