// Balance check: run each bot on N random vaults and print outcome rates.
// Usage: npx tsx src/sim/sim.ts [N]
import { newRun, applyMove, publicState } from "../engine/engine.js";
import { newSeed } from "../engine/layout.js";
import { BOTS } from "./bots.js";

// Small seeded PRNG (mulberry32) so a sim run is repeatable.
function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(botName: keyof typeof BOTS, n: number, rngSeed = 42) {
  const bot = BOTS[botName];
  const rand = mulberry32(rngSeed);
  const counts = { escaped: 0, busted: 0, cashed_out: 0, playing: 0 };
  let totalScore = 0;
  let totalMoves = 0;
  let reached7 = 0;
  let totalFloor = 0;
  for (let i = 0; i < n; i++) {
    let run = newRun({ run_id: `sim${i}`, player: botName, mode: "human", day: 0, seed: newSeed() });
    while (run.status === "playing") {
      const res = applyMove(run, bot(publicState(run), rand), run.turn);
      if (res.error) throw new Error(res.error);
      run = res.run;
    }
    counts[run.status]++;
    if (run.floor >= 7) reached7++;
    totalFloor += run.floor;
    totalScore += run.score;
    totalMoves += run.moves.length;
  }
  const pct = (x: number) => `${((100 * x) / n).toFixed(1)}%`;
  return {
    bot: botName,
    escaped: pct(counts.escaped),
    busted: pct(counts.busted),
    cashed_out: pct(counts.cashed_out),
    reach_f7: pct(reached7),
    avg_floor: +(totalFloor / n).toFixed(1),
    avg_score: Math.round(totalScore / n),
    avg_moves: +(totalMoves / n).toFixed(1),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] ?? 20000);
  console.table((Object.keys(BOTS) as (keyof typeof BOTS)[]).map((b) => simulate(b, n)));
}
