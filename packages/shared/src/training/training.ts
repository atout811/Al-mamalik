/**
 * v2 training, garrison moves and upkeep (GDD §5, §7). Pure rules over `config/training.ts`; the server persists.
 *
 * Upkeep is a negative part of the stockpile's lazy rate (CLAUDE.md rule 2): the stored rate is
 * production − upkeep, the cap still comes from production. Starvation is NOT lazy: when food is
 * projected to hit 0 the server schedules a `starvation` event that trims every garrison stack by
 * `STARVATION_HOURLY_LOSS` and repeats hourly while food stays at 0.
 */
import { ALL_SIM_UNITS, type SimUnit } from '../config/battleSim.ts';
import type { StockAmounts, StockCost } from '../config/economy.ts';
import {
  BARRACKS_LEVELS,
  V6_BARRACKS_LEVELS,
  DESERTION_HOURLY_LOSS,
  HOME_GUARD,
  STARVATION_HOURLY_LOSS,
  TRAIN_ABROAD_FOOD_MULTIPLIER,
  TRAIN_QUEUE_WAITING,
  TRAIN_REFUND,
  TRAIN_UNITS,
  V6_TRAIN_UNITS,
  type TrainUnitDef,
  type UpkeepPerHour,
} from '../config/training.ts';
import { ALL_STORED_UNITS, isV6Unit, type StoredUnitId } from '../config/v6Units.ts';
import { MS_PER_HOUR, type ResourceState, type UtcMillis } from '../resources/currentAmount.ts';

export type SimCounts = Partial<Record<SimUnit, number>>;
/** Counts by any stored unit id (garrisons, armies): the V2-V5 units plus the V6-only ones. */
export type StoredCounts = Partial<Record<StoredUnitId, number>>;

export const isSimUnit = (s: unknown): s is SimUnit => ALL_SIM_UNITS.includes(s as SimUnit);
export const simTotal = (u: SimCounts): number => ALL_SIM_UNITS.reduce((n, k) => n + (u[k] ?? 0), 0);

/** Level 1..3 of the barracks; undefined below 1. */
export const barracksDef = (level: number, combatV6 = false) => {
  const table = combatV6 ? V6_BARRACKS_LEVELS : BARRACKS_LEVELS;
  return table[Math.min(level, table.length) - 1];
};
export const maxBatch = (level: number, combatV6 = false): number =>
  barracksDef(level, combatV6)?.maxBatch ?? 0;
/** The def of `unit` in a season; a `combatV6` season uses the V6 table for the seven V6 types. */
export const trainDef = (unit: StoredUnitId, combatV6 = false): TrainUnitDef =>
  isV6Unit(unit) && (combatV6 || !(ALL_SIM_UNITS as readonly string[]).includes(unit))
    ? V6_TRAIN_UNITS[unit]
    : TRAIN_UNITS[unit as SimUnit];
export const unitUnlocked = (unit: StoredUnitId, level: number, combatV6 = false): boolean =>
  level >= trainDef(unit, combatV6).unlockLevel;

/** Milliseconds a batch takes in a barracks of `level`. */
export function trainMs(unit: StoredUnitId, count: number, level: number, combatV6 = false): number {
  const f = barracksDef(level, combatV6)?.speedFactor ?? 1;
  return Math.round(trainDef(unit, combatV6).seconds * count * f) * 1000;
}

export function trainCost(unit: StoredUnitId, count: number, combatV6 = false): StockCost {
  return Object.fromEntries(
    Object.entries(trainDef(unit, combatV6).cost).map(([r, n]) => [r, (n ?? 0) * count]),
  );
}

export type TrainRefusal =
  | 'not_your_region'
  | 'no_barracks'
  | 'unit_unavailable'
  | 'unit_locked'
  | 'bad_count'
  | 'batch_too_big'
  | 'queue_full';

export interface TrainRequest {
  readonly regionOwned: boolean;
  /** Level of the finished barracks in the region; 0 if none (or still being built). */
  readonly barracksLevel: number;
  readonly unit: string;
  /** The season fights with Combat V2: the catapult may be trained. */
  readonly combatV2?: boolean;
  /** The season fights with Combat V3: both catapult and cavalry may be trained. */
  readonly combatV3?: boolean;
  /** The season fights with Combat V4: both catapult and cavalry may be trained. */
  readonly combatV4?: boolean;
  /** The season fights with Combat V5: both catapult and cavalry may be trained. */
  readonly combatV5?: boolean;
  /** The season fights with Combat V6: only the seven V6 types may be trained. */
  readonly combatV6?: boolean;
  readonly count: number;
  readonly running: boolean;
  readonly waiting: number;
  /** The most one order may be; absent = the barracks level's batch size. */
  readonly maxCount?: number;
}

export type BatchPlan =
  | {
      readonly ok: true;
      readonly unit: StoredUnitId;
      readonly count: number;
      readonly cost: StockCost;
      readonly durationMs: number;
      readonly startsNow: boolean;
    }
  | { readonly ok: false; readonly error: TrainRefusal };

export function planTrain(r: TrainRequest): BatchPlan {
  if (!r.regionOwned) return { ok: false, error: 'not_your_region' };
  if (r.barracksLevel < 1) return { ok: false, error: 'no_barracks' };
  if (r.combatV6) {
    if (!isV6Unit(r.unit)) return { ok: false, error: 'unit_unavailable' };
  } else if (
    !isSimUnit(r.unit) ||
    (r.unit === 'catapult' && !r.combatV2 && !r.combatV3 && !r.combatV4 && !r.combatV5) ||
    (r.unit === 'cavalry' && !r.combatV3 && !r.combatV4 && !r.combatV5)
  )
    return { ok: false, error: 'unit_unavailable' };
  if (!unitUnlocked(r.unit, r.barracksLevel, r.combatV6)) return { ok: false, error: 'unit_locked' };
  if (!Number.isInteger(r.count) || r.count < 1) return { ok: false, error: 'bad_count' };
  if (r.count > (r.maxCount ?? maxBatch(r.barracksLevel, r.combatV6)))
    return { ok: false, error: 'batch_too_big' };
  if (r.running && r.waiting >= TRAIN_QUEUE_WAITING) return { ok: false, error: 'queue_full' };
  return {
    ok: true,
    unit: r.unit,
    count: r.count,
    cost: trainCost(r.unit, r.count, r.combatV6),
    durationMs: trainMs(r.unit, r.count, r.barracksLevel, r.combatV6),
    startsNow: !r.running,
  };
}

/** What a cancel gives back: all of a waiting batch, half (rounded down) of a running one. */
export function trainRefund(paid: StockCost, status: 'queued' | 'in_progress'): StockCost {
  const share = status === 'queued' ? TRAIN_REFUND.queued : TRAIN_REFUND.inProgress;
  return Object.fromEntries(Object.entries(paid).map(([k, n]) => [k, Math.floor((n ?? 0) * share)]));
}

// ----------------------------------------------------------------------------------------------
// Upkeep and starvation
// ----------------------------------------------------------------------------------------------

/**
 * Food and gold per hour for soldiers standing on own land, plus those `abroad` (food x 2). In a `combatV6`
 * season the seven V6 types use the V6 wage table (`V6_TRAIN`, PROPOSED numbers), not the old `TRAIN_UNITS` one.
 */
export function upkeepPerHour(
  home: StoredCounts,
  abroad: StoredCounts = {},
  combatV6 = false,
): UpkeepPerHour {
  let food = 0;
  let gold = 0;
  for (const u of ALL_STORED_UNITS) {
    const d = trainDef(u, combatV6).upkeep;
    const h = home[u] ?? 0;
    const a = abroad[u] ?? 0;
    food += d.food * (h + a * TRAIN_ABROAD_FOOD_MULTIPLIER);
    gold += d.gold * (h + a);
  }
  return { food, gold };
}

/** Production minus upkeep: the rate the lazy stockpile stores. */
export function netRate(production: StockAmounts, upkeep: UpkeepPerHour): StockAmounts {
  return { ...production, food: production.food - upkeep.food, gold: production.gold - upkeep.gold };
}

/** When a draining resource reaches 0 (UTC ms); null if it is not draining. `now` of an empty one is `now`. */
export function runsOutAt(state: ResourceState, now: UtcMillis): UtcMillis | null {
  if (state.ratePerHour >= 0) return null;
  const left = Math.max(
    0,
    state.amount + state.ratePerHour * (Math.max(0, now - state.updatedAt) / MS_PER_HOUR),
  );
  return now + (left / -state.ratePerHour) * MS_PER_HOUR;
}

/** Soldiers lost from one stack in one starving hour (at least 1 while any stand). */
export const starvationLoss = (count: number): number =>
  count <= 0 ? 0 : Math.min(count, Math.max(1, Math.ceil(count * STARVATION_HOURLY_LOSS)));

/** Soldiers lost from one stack in one hour of unpaid wages (at least 1 while any stand). */
export const desertionLoss = (count: number): number =>
  count <= 0 ? 0 : Math.min(count, Math.max(1, Math.ceil(count * DESERTION_HOURLY_LOSS)));

/** Size of the free home-guard militia for a region with this fort level. */
export const homeGuardSize = (fortLevel: number): number =>
  HOME_GUARD.base + HOME_GUARD.perFortLevel * Math.max(0, fortLevel);

/** Fills a garrison up to the militia size with levy. Returns the counts and how many levy are militia. */
export function withHomeGuard(
  garrison: SimCounts,
  fortLevel: number,
): { counts: SimCounts; militia: number } {
  const have = ALL_SIM_UNITS.reduce((n, u) => n + (garrison[u] ?? 0), 0);
  const militia = Math.max(0, homeGuardSize(fortLevel) - have);
  return militia
    ? { counts: { ...garrison, levy: (garrison.levy ?? 0) + militia }, militia }
    : { counts: garrison, militia: 0 };
}
