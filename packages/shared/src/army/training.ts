import { ACTIVE_MILESTONE } from '../buildings/plan.ts';
import { MAX_TRAIN_BATCH, TRAINING_SPEED_PER_LEVEL } from '../config/army.ts';
import {
  RESOURCE_IDS,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
} from '../config/resources.ts';
import { UNIT_IDS, UNITS, type UnitId } from '../config/units.ts';
import type { UnitCounts } from './march.ts';

export const isUnitId = (s: string): s is UnitId => (UNIT_IDS as readonly string[]).includes(s);

/** Population taken by a set of units. */
export function populationUsed(units: UnitCounts): number {
  let total = 0;
  for (const [id, n] of Object.entries(units)) total += (n ?? 0) * UNITS[id as UnitId].populationCost;
  return total;
}

export type TrainError = 'unit_unavailable' | 'bad_count' | 'no_training_building' | 'not_enough_population';

export interface TrainInput {
  readonly unit: string;
  readonly count: number;
  /** Level of the capital building that trains this unit (0 if not built). */
  readonly buildingLevel: number;
  /** Population cap minus civilians minus every soldier already trained or queued. */
  readonly populationHeadroom: number;
}

export type TrainPlan =
  | { ok: true; unit: UnitId; count: number; building: string; cost: ResourceCost; seconds: number }
  | { ok: false; error: TrainError };

/** Checks a training order (not affordability: that needs the settled stockpile). */
export function planTraining(input: TrainInput): TrainPlan {
  if (!isUnitId(input.unit) || UNITS[input.unit].milestone > ACTIVE_MILESTONE) {
    return { ok: false, error: 'unit_unavailable' };
  }
  const def = UNITS[input.unit];
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > MAX_TRAIN_BATCH) {
    return { ok: false, error: 'bad_count' };
  }
  if (input.buildingLevel < 1) return { ok: false, error: 'no_training_building' };
  if (input.count * def.populationCost > input.populationHeadroom) {
    return { ok: false, error: 'not_enough_population' };
  }
  const cost: Partial<Record<ResourceId, number>> = {};
  for (const r of RESOURCE_IDS) {
    const each = def.cost[r];
    if (each) cost[r] = each * input.count;
  }
  const speed = 1 + TRAINING_SPEED_PER_LEVEL * (input.buildingLevel - 1);
  const seconds = Math.max(1, Math.round((def.trainSeconds * input.count) / speed));
  return { ok: true, unit: def.id, count: input.count, building: def.trainedAt, cost, seconds };
}

/** Hourly bill of an army, multiplied while it is outside the kingdom's own land (GDD). */
export function armyUpkeep(units: UnitCounts, abroad: boolean, abroadMultiplier: number): ResourceAmounts {
  const out = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 } as Record<ResourceId, number>;
  const k = abroad ? abroadMultiplier : 1;
  for (const [id, n] of Object.entries(units)) {
    if (!n) continue;
    for (const r of RESOURCE_IDS) out[r] += (UNITS[id as UnitId].upkeepPerHour[r] ?? 0) * n * k;
  }
  return out;
}
