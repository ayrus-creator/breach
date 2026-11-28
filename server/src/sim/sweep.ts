// Try alternative rule numbers and see how the bots do. Usage: npx tsx src/sim/sweep.ts
import { RULES } from "../engine/rules.js";
import { simulate } from "./sim.js";

const base = structuredClone(RULES);
const variants: Record<string, any>[] = [
  {},
  { alarmPerFloorEntered: 3 },
  { alarmPerFloorEntered: 2 },
  { alarmReliefPerCash: 5 },
  { alarmReliefPerCash: 10 },
  { alarmPerFloorEntered: 3, alarmReliefPerCash: 5 },
  { alarmPerFloorEntered: 4, alarmReliefPerCash: 5 },
  { alarmPerFloorEntered: 3, alarmPerTrap: 30 },
  { alarmPerFloorEntered: 3, alarmReliefPerCash: 5, alarmPerTrap: 30 },
  { alarmPerFloorEntered: 3, alarmReliefPerCash: 5, start: { ...base.start, hp: 3 } },
];

const rows = [];
for (const v of variants) {
  Object.assign(RULES as any, structuredClone(base), v);
  const label = Object.keys(v).length ? JSON.stringify(v).replace(/"energy":\d+,"loot":0,"alarm":0,"key":false/g, "").replace(/alarm|PerFloorEntered|ReliefPerCash|PerTrap/g, (m) => ({ alarm: "", PerFloorEntered: "floor", ReliefPerCash: "relief", PerTrap: "trap" } as any)[m]) : "current";
  for (const bot of ["random", "careful", "cashout"] as const) rows.push({ variant: label, ...simulate(bot, 10000) });
}
console.table(rows.map(({ avg_moves, ...r }) => r));
