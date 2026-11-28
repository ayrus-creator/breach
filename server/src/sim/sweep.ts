// Try alternative rule numbers and see how the bots do. Usage: npx tsx src/sim/sweep.ts
import { RULES } from "../engine/rules.js";
import { simulate } from "./sim.js";

const base = structuredClone(RULES);
const variants: Record<string, any>[] = [
  {},
  { alarmPerTrap: 30 },
  { alarmPerTrap: 25 },
  { start: { ...base.start, energy: 5 } },
  { alarmPerTrap: 30, start: { ...base.start, energy: 4 } },
  { alarmPerTrap: 30, start: { ...base.start, energy: 5 } },
  { alarmPerTrap: 25, start: { ...base.start, energy: 4 } },
  { alarmPerTrap: 25, start: { ...base.start, energy: 5 } },
  { alarmPerTrap: 20, start: { ...base.start, energy: 4 } },
];

const rows = [];
for (const v of variants) {
  Object.assign(RULES as any, structuredClone(base), v);
  const label = Object.keys(v).length ? JSON.stringify(v).replace(/"hp":3,|"loot":0,|"alarm":0,|"key":false,?/g, "") : "current";
  for (const bot of ["random", "careful", "cashout"] as const) rows.push({ variant: label, ...simulate(bot, 10000) });
}
console.table(rows);
