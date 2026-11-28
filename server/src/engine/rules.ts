// Every balance number for BREACH lives here (BREACH_DESIGN.md: "all numbers live in one rules file").
export const RULES = {
  maxFloors: 10,
  doorsPerFloor: 3,
  start: { hp: 4, energy: 5, loot: 0, alarm: 0, key: false },
  alarmLimit: 100,
  alarmPerFloorEntered: 3,
  alarmPerTrap: 25,
  alarmReliefPerCash: 0, // opening a cash door lowers alarm by this much (never below 0)
  keyChancePercent: 20, // chance a floor's cash door is a key instead
  cashPerFloor: 100, // loot += cashPerFloor * floor
  bonusFloorsFrom: 8, // floors >= this pay x bonusMultiplier
  bonusMultiplier: 2,
  scanCost: 1,
  escapeMultiplier: 1.5,
  crowd: {
    trustedAccuracy: 0.6, // voters right >= 60% of the time count as "trusted"
    trustedMinVotes: 3, // ...once they have at least this many judged votes
  },
} as const;

export const DOORS = ["left", "middle", "right"] as const;
export type Door = (typeof DOORS)[number];
export type Content = "cash" | "key" | "guard" | "trap";
