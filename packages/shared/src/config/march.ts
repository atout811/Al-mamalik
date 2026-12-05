/**
 * v2 march and battle outcome rules (GDD §3, §7, §8). First-pass balance values; logic lives in
 * `march/march.ts`, so balance changes never touch it.
 */
import type { SimUnit } from './battleSim.ts';

export const MARCH_RULES = {
  /** Relative pace per unit; the army walks at its slowest unit's pace (GDD §7). 1 = normal infantry. */
  unitSpeed: { levy: 1, spearman: 0.9, swordsman: 1, archer: 1, healer: 0.8, catapult: 0.6 } as Readonly<
    Record<SimUnit, number>
  >,
  /** What one soldier carries home when a raid loots (total over all resources). */
  carryPerUnit: { levy: 8, spearman: 12, swordsman: 12, archer: 8, healer: 4, catapult: 2 } as Readonly<
    Record<SimUnit, number>
  >,
  /** Raid loot: at most this share of each resource in the defender's stockpile (GDD §8: ≤ 20%). */
  lootShare: 0.2,
  /** After an occupation the region makes only `stabilizingFactor` of its output for this long. */
  stabilizingHours: 12,
  stabilizingFactor: 0.5,
  /** Armies a kingdom may have on the road at once (marching or returning). */
  maxArmies: 6,
  /** A recalled army needs at least this long to get home. */
  recallMinMinutes: 1,
  /** Rough size shown to others: up to `small` soldiers = small, up to `medium` = medium, more = large. */
  sizeBuckets: { small: 30, medium: 80 },
  /** The warning names the unit types only if the target region has a watchtower of at least this level. */
  watchtowerDetailLevel: 2,
  /** A burned site or slot smokes on the map this long after the raid (GDD §8: the result stays visible). */
  smokeHours: 24,
  /** The warning rounds the army's size to the nearest multiple of this. */
  warningRound: 5,
} as const;

export type ArmySizeBucket = 'small' | 'medium' | 'large';
