// Turns a day seed into the vault layout. Deterministic: same seed -> same vault, on any machine.
// Uses only sha256 so the on-chain program (or anyone) can recompute it after the seed is revealed.
import { createHash, randomBytes } from "node:crypto";
import { RULES, DOORS, type Content, type Door } from "./rules.js";

export type Floor = {
  doors: Record<Door, Content>;
  scanOrder: [Door, Door]; // which hazard door a scan reveals first, then second
};

const PERMS: Content[][] = [
  ["cash", "guard", "trap"],
  ["cash", "trap", "guard"],
  ["guard", "cash", "trap"],
  ["guard", "trap", "cash"],
  ["trap", "cash", "guard"],
  ["trap", "guard", "cash"],
];

export const sha256Hex = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

/** New random day seed (64 hex chars). Keep secret until reveal. */
export const newSeed = () => randomBytes(32).toString("hex");

/** What gets committed on-chain before anyone plays. */
export const seedHash = (seedHex: string) => sha256Hex(Buffer.from(seedHex, "hex"));

export function floorLayout(seedHex: string, floor: number): Floor {
  const h = createHash("sha256").update(`${seedHex}:floor:${floor}`).digest();
  const perm = [...PERMS[h.readUInt32BE(0) % 6]];
  const isKeyFloor = h.readUInt32BE(4) % 100 < RULES.keyChancePercent;
  if (isKeyFloor) perm[perm.indexOf("cash")] = "key";

  const doors = { left: perm[0], middle: perm[1], right: perm[2] } as Record<Door, Content>;
  const hazards = DOORS.filter((d) => doors[d] === "guard" || doors[d] === "trap");
  const scanOrder = (h[8] % 2 === 0 ? [hazards[0], hazards[1]] : [hazards[1], hazards[0]]) as [Door, Door];
  return { doors, scanOrder };
}

/**
 * Seed for one run's own vault: a fresh set of doors per run, still fixed by the committed day seed.
 * Once the day seed is revealed, anyone can recompute it from the run id.
 */
export const runVaultSeed = (daySeedHex: string, runId: string) => sha256Hex(`${daySeedHex}:run:${runId}`);

export function vaultLayout(seedHex: string): Floor[] {
  return Array.from({ length: RULES.maxFloors }, (_, i) => floorLayout(seedHex, i + 1));
}
