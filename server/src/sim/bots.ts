// Simple bots that only see the PUBLIC state (same info a human or Byte gets).
import { RULES, DOORS, type Door } from "../engine/rules.js";
import type { Move, publicState } from "../engine/engine.js";

type State = ReturnType<typeof publicState>;
export type Bot = (s: State, rand: () => number) => Move;

const pick = <T>(xs: T[], rand: () => number) => xs[Math.floor(rand() * xs.length)];
const unknownDoors = (s: State) => s.doors.filter((d) => d.revealed === null).map((d) => d.door as Door);
const revealedGuard = (s: State) => s.doors.find((d) => d.revealed === "guard")?.door as Door | undefined;

/** Picks a random door every floor. Never scans, never cashes out. */
export const randomBot: Bot = (_s, rand) => ({ move: "open_door", door: pick([...DOORS], rand) });

/** "In danger" = one more trap would bust us, or one more guard would kill us. */
const inDanger = (s: State) => s.alarm + RULES.alarmPerTrap >= s.alarm_limit || (s.hp === 1 && !s.key);

/** Saves scans for dangerous floors, avoids revealed hazards, uses the key on a known guard when in danger. */
export const carefulBot: Bot = (s, rand) => {
  if (inDanger(s) && s.legal_moves.includes("scan")) return { move: "scan" };
  const unknown = unknownDoors(s);
  const guard = revealedGuard(s);
  if (inDanger(s) && s.key && guard) return { move: "open_door", door: guard };
  return { move: "open_door", door: pick(unknown, rand) };
};

/** Careful, but cashes out when in danger with no scans left (and has something to lose). */
export const cashoutBot: Bot = (s, rand) => {
  if (inDanger(s) && !s.legal_moves.includes("scan") && unknownDoors(s).length > 1 && s.loot > 0)
    return { move: "cash_out" };
  return carefulBot(s, rand);
};

export const BOTS = { random: randomBot, careful: carefulBot, cashout: cashoutBot };
