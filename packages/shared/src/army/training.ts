import { ACTIVE_MILESTONE } from '../buildings/plan.ts';
import { MAX_TRAIN_BATCH, TRAINING_SPEED_PER_LEVEL } from '../config/army.ts';
import {
  RESOURCE_IDS,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
} from '../config/resources.ts';
import {
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  ARMY_ABROAD_UPKEEP_RESOURCES,
  UNIT_IDS,
  UNITS,
  type UnitId,
} from '../config/units.ts';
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
  /** Multiplies the price: 0.85 for the bottom group (GDD catch-up). Default 1. */
  readonly costFactor?: number;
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
    if (each) cost[r] = Math.ceil(each * input.count * (input.costFactor ?? 1));
  }
  const speed = 1 + TRAINING_SPEED_PER_LEVEL * (input.buildingLevel - 1);
  const seconds = Math.max(1, Math.round((def.trainSeconds * input.count) / speed));
  return { ok: true, unit: def.id, count: input.count, building: def.trainedAt, cost, seconds };
}

/**
 * Hourly bill of an army. While it is outside the kingdom's own land the food bill is multiplied (GDD: it
 * eats double); salaries are not (ARMY_ABROAD_UPKEEP_RESOURCES).
 */
export function armyUpkeep(units: UnitCounts, abroad: boolean, abroadMultiplier: number): ResourceAmounts {
  const out = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 } as Record<ResourceId, number>;
  for (const [id, n] of Object.entries(units)) {
    if (!n) continue;
    for (const r of RESOURCE_IDS) {
      const k = abroad && ARMY_ABROAD_UPKEEP_RESOURCES.includes(r) ? abroadMultiplier : 1;
      out[r] += (UNITS[id as UnitId].upkeepPerHour[r] ?? 0) * n * k;
    }
  }
  return out;
}

/** Extra hourly cost of standing outside own land: abroad bill minus home bill, per resource. */
export function abroadSurcharge(units: UnitCounts, abroadMultiplier: number): ResourceAmounts {
  const home = armyUpkeep(units, false, abroadMultiplier);
  const abroad = armyUpkeep(units, true, abroadMultiplier);
  return Object.fromEntries(RESOURCE_IDS.map((r) => [r, abroad[r] - home[r]])) as ResourceAmounts;
}

export interface IncomeWarning {
  readonly resource: ResourceId;
  readonly before: number;
  readonly after: number;
  /** True when this order is what turns a zero or positive income negative. */
  readonly newlyNegative: boolean;
}

/**
 * Resources whose net income per hour would be negative after `extra` more is paid every hour. Only
 * resources with a negative result are listed; `newlyNegative` tells a fresh problem from an old one.
 */
export function incomeWarnings(
  ratesPerHour: Readonly<Record<ResourceId, number>>,
  extra: ResourceAmounts,
): IncomeWarning[] {
  return RESOURCE_IDS.flatMap((resource) => {
    const before = ratesPerHour[resource];
    const after = before - extra[resource];
    return extra[resource] > 0 && after < 0 ? [{ resource, before, after, newlyNegative: before >= 0 }] : [];
  });
}

export interface TrainingPreview {
  readonly plan: TrainPlan;
  /** Hourly upkeep these troops add while they stand in your own land. */
  readonly upkeepPerHour: ResourceAmounts;
  /** What the orders lack: population space and resources. */
  readonly populationShortfall: number;
  readonly populationNeeded: number;
  readonly missing: ResourceId[];
  readonly warnings: IncomeWarning[];
}

/** Everything the train screen and the bot show before you commit: cost, upkeep, shortfalls, warnings. */
export function previewTraining(
  input: TrainInput & {
    readonly stock: Readonly<Record<ResourceId, number>>;
    readonly ratesPerHour: Readonly<Record<ResourceId, number>>;
  },
): TrainingPreview {
  const plan = planTraining(input);
  const def = isUnitId(input.unit) ? UNITS[input.unit] : undefined;
  const populationNeeded = def ? input.count * def.populationCost : 0;
  const populationShortfall = Math.max(0, populationNeeded - input.populationHeadroom);
  const upkeepPerHour = def
    ? armyUpkeep({ [def.id]: input.count }, false, ARMY_ABROAD_UPKEEP_MULTIPLIER)
    : armyUpkeep({}, false, ARMY_ABROAD_UPKEEP_MULTIPLIER);
  const cost = plan.ok ? plan.cost : {};
  const missing = RESOURCE_IDS.filter((r) => (cost[r] ?? 0) > input.stock[r]);
  return {
    plan,
    upkeepPerHour,
    populationShortfall,
    populationNeeded,
    missing,
    warnings: incomeWarnings(input.ratesPerHour, upkeepPerHour),
  };
}
