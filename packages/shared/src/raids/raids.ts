/** Raids, damage and repair as pure functions (M5 step 8). No I/O; numbers live in config/raids.ts. */
import { BURN, DAMAGE, PLUNDER, REPAIR, type DamageLevel } from '../config/raids.ts';
import type { ResourceAmounts, ResourceCost, ResourceId } from '../config/resources.ts';

/** Clamp anything to a legal damage level. */
export function damageLevel(n: unknown): DamageLevel {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 0;
  return (v <= 0 ? 0 : v >= 2 ? 2 : 1) as DamageLevel;
}

/** Output multiplier of a damaged building or site. Always above zero. */
export const damageFactor = (level: unknown): number => DAMAGE.outputFactor[damageLevel(level)] ?? 1;

/** What a plunder takes from the owner's stock and what the attacker's army can carry. */
export interface PlunderOutcome {
  readonly taken: Partial<Record<ResourceId, number>>;
  readonly total: number;
}

/**
 * A won plunder. Takes a share of each stored resource, but the owner keeps `keepHours` of production, and the
 * attacker takes no more than its survivors can carry or its storage has room for.
 */
export function plunderEffect(input: {
  readonly ownerStock: ResourceAmounts;
  readonly ownerRates: ResourceAmounts;
  readonly attackerRoom: ResourceAmounts;
  readonly survivors: number;
  readonly isCapital: boolean;
}): PlunderOutcome {
  const share = input.isCapital ? PLUNDER.capitalShare : PLUNDER.regionShare;
  const taken: Partial<Record<ResourceId, number>> = {};
  let carry = Math.max(0, input.survivors) * PLUNDER.loadPerTroop;
  let total = 0;
  for (const r of PLUNDER.resources) {
    const keep = Math.max(0, input.ownerRates[r]) * PLUNDER.keepHours;
    const spare = Math.max(0, input.ownerStock[r] - keep);
    const want = Math.min(spare, input.ownerStock[r] * share, Math.max(0, input.attackerRoom[r]), carry);
    const amount = Math.floor(want);
    if (amount <= 0) continue;
    taken[r] = amount;
    carry -= amount;
    total += amount;
  }
  return { taken, total };
}

/** The damage a burn leaves: a big surviving army burns it to the ground, a battered one only scorches it. */
export function burnLevel(survivors: number, sent: number): DamageLevel {
  if (sent <= 0) return 1;
  return survivors / sent >= BURN.fullShare ? 2 : 1;
}

export interface RepairQuote {
  readonly cost: ResourceCost;
  readonly hours: number;
  /** The same repair for a kingdom outside the bottom group. */
  readonly fullCost: ResourceCost;
}

const scale = (c: ResourceCost, k: number): ResourceCost => {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const [r, n] of Object.entries(c) as [ResourceId, number][]) out[r] = Math.max(1, Math.ceil(n * k));
  return out;
};

/** Repair of a building or a site by damage level (1 or 2). */
export function repairQuote(level: unknown, bottomGroup: boolean): RepairQuote {
  const l = damageLevel(level);
  const full = scale(REPAIR.cost, l);
  return {
    cost: bottomGroup ? scale(full, REPAIR.bottomGroupCostShare) : full,
    fullCost: full,
    hours: Math.max(
      REPAIR.minHours,
      REPAIR.hoursPerLevel * l * (bottomGroup ? REPAIR.bottomGroupTimeShare : 1),
    ),
  };
}

/** Repair of a wall, gate or tower by how much of its hp is gone. */
export function fortRepairQuote(hp: number, maxHp: number, bottomGroup: boolean): RepairQuote {
  const lostTenths = Math.max(0, Math.ceil(((maxHp - Math.max(0, hp)) * 10) / Math.max(1, maxHp)));
  const full = scale(REPAIR.fortCostPerTenth, lostTenths);
  return {
    cost: bottomGroup ? scale(full, REPAIR.bottomGroupCostShare) : full,
    fullCost: full,
    hours: Math.max(
      REPAIR.minHours,
      REPAIR.fortHoursPerTenth * lostTenths * (bottomGroup ? REPAIR.bottomGroupTimeShare : 1),
    ),
  };
}
