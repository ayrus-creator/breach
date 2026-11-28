// Terminal play: `npm run play` (random vault) or `npm run play -- <64-hex seed>` (replay a vault).
// Type: left / middle / right (or l m r, 1 2 3), scan, cashout, new, quit.
// Uses the rules engine directly, so no server is needed.
import * as readline from "node:readline";
import { stdin, stdout } from "node:process";
import { newRun, applyMove, publicState, type Move, type Run } from "./engine/engine.js";
import { newSeed } from "./engine/layout.js";

const ALIASES: Record<string, Move> = {
  l: { move: "open_door", door: "left" }, left: { move: "open_door", door: "left" }, "1": { move: "open_door", door: "left" },
  m: { move: "open_door", door: "middle" }, middle: { move: "open_door", door: "middle" }, "2": { move: "open_door", door: "middle" },
  r: { move: "open_door", door: "right" }, right: { move: "open_door", door: "right" }, "3": { move: "open_door", door: "right" },
  s: { move: "scan" }, scan: { move: "scan" },
  c: { move: "cash_out" }, cashout: { move: "cash_out" }, cash_out: { move: "cash_out" },
};

const argSeed = process.argv[2];
const start = (seed = newSeed()) => newRun({ run_id: "local", player: "you", mode: "human", day: 0, seed });

function show(run: Run, error: string | null = null) {
  const s = publicState(run, { error });
  console.log("\n" + JSON.stringify(s, null, 2));
  const bar = "#".repeat(Math.round(s.alarm / 5)).padEnd(20, ".");
  console.log("─".repeat(60));
  if (s.last_event) console.log(`>> ${s.last_event.effect}`);
  if (error) console.log(`!! ${error}`);
  console.log(
    `Floor ${s.floor}/${s.max_floors} | hp ${s.hp}/${s.max_hp} | energy ${s.energy} | key ${s.key ? "yes" : "no"} | loot ${s.loot}`,
  );
  console.log(`Alarm [${bar}] ${s.alarm}/${s.alarm_limit}`);
  console.log("Doors: " + s.doors.map((d) => `${d.door}${d.revealed ? ` (${d.revealed}!)` : ""}`).join("   "));
  if (s.done && !error) {
    console.log(`\n*** ${s.status.toUpperCase()} – score ${s.score} ***`);
    console.log("Vault was:");
    run.layout.forEach((f, i) => console.log(`  floor ${String(i + 1).padStart(2)}: L ${f.doors.left.padEnd(5)} M ${f.doors.middle.padEnd(5)} R ${f.doors.right}`));
    console.log(`Seed (replay with: npm run play -- ${run.seed})`);
  }
}

const rl = readline.createInterface({ input: stdin, output: stdout });
let run = start(argSeed);
const promptText = () => (run.status === "playing" ? `\nturn ${run.turn} > ` : "\n'new' for another run, 'quit' to exit > ");
console.log("BREACH – terminal. Commands: left/middle/right (l m r), scan (s), cashout (c), new, quit (q)");
show(run);
rl.setPrompt(promptText());
rl.prompt();
for await (const line of rl) {
  const input = line.trim().toLowerCase();
  if (input === "q" || input === "quit" || input === "exit") break;
  if (input === "new" || input === "n") {
    run = start();
    show(run);
  } else if (ALIASES[input]) {
    const res = applyMove(run, ALIASES[input], run.turn);
    run = res.run;
    show(run, res.error);
  } else if (input) console.log("?? Type left, middle, right, scan, cashout, new or quit.");
  rl.setPrompt(promptText());
  rl.prompt();
}
rl.close();
