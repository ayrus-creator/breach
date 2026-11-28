// BREACH rules engine. Pure: no network, no database, no clock. (seed, moves) -> state.
import { RULES, DOORS, type Content, type Door } from "./rules.js";
import { vaultLayout, sha256Hex, type Floor } from "./layout.js";

export type Status = "playing" | "cashed_out" | "busted" | "escaped";
export type Move = { move: "open_door"; door: Door } | { move: "scan" } | { move: "cash_out" };
export type MoveName = Move["move"];

export type LastEvent =
  | { floor: number; door: Door; found: Content; effect: string }
  | { floor: number; door: Door; found: "scan"; effect: string }
  | { floor: number; door: null; found: "cash_out"; effect: string };

export type Run = {
  run_id: string;
  player: string;
  mode: "human" | "byte";
  day: number;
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
};

export function newRun(opts: { run_id: string; player: string; mode: "human" | "byte"; day: number; seed: string }): Run {
  return {
    ...opts,
    layout: vaultLayout(opts.seed),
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
