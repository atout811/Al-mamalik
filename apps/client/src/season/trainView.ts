/**
 * Pure helpers behind the train panel and the garrison card (step 7): what the barracks allows, what a batch
 * costs against the stock at "now", who beats whom, neighbours for moving troops, and the food warning.
 * The server re-checks every command with the same shared rules (`planTrain`, `planGarrisonMove`).
 */
import {
  TRAIN_UNITS,
  maxBatch,
  planTrain,
  runsOutAt,
  trainCost,
  trainMs,
  realMs,
  RANKS_COUNTERS,
  unitUnlocked,
  type KingdomEconomyView,
  type MapViewRegion,
  type SimCounts,
  type SimUnit,
  type StockResource,
  V6_TRAIN,
  V6_UNIT_NAMES,
  isV6Unit,
} from '@mamalik/shared';
import { allUnitsNow, isCombatV6 } from '../rules.ts';
import { seasonClock } from './seasonClock.ts';
import { arDigits } from '../digits.ts';
import { durationText, shortOf, stockNow, type Short } from './economyView.ts';

const UNIT_NAME_BASE: Record<SimUnit, string> = {
  levy: 'حشد',
  swordsman: 'سيّاف',
  spearman: 'رمّاح',
  archer: 'رامي',
  healer: 'حكيم',
  catapult: 'منجنيق',
  cavalry: 'فارس',
};
const UNIT_PLURAL_BASE: Record<SimUnit, string> = {
  levy: 'حشد',
  swordsman: 'سيافة',
  spearman: 'رماحة',
  archer: 'رماة',
  healer: 'حكماء',
  catapult: 'مجانيق',
  cavalry: 'فرسان',
};

/**
 * Names by unit id. In a Combat V6 season the seven V6 types read with their V6 names (the id `swordsman` is
 * Axe, هدّام, and `shieldbearer` etc. have no old name), so every card that indexes by id follows the season.
 */
const byId = (base: Record<SimUnit, string>, v6: (u: keyof typeof V6_UNIT_NAMES) => string) =>
  new Proxy(base, {
    get: (t, k) =>
      typeof k === 'string' && isCombatV6() && isV6Unit(k)
        ? v6(k)
        : (t as Record<string, string>)[k as string],
  });
export const UNIT_NAME: Record<SimUnit, string> = byId(UNIT_NAME_BASE, (u) => V6_UNIT_NAMES[u].nameAr);
export const UNIT_PLURAL: Record<SimUnit, string> = byId(UNIT_PLURAL_BASE, (u) => V6_UNIT_NAMES[u].pluralAr);

/** One line on what each unit is for (cards). */
export const UNIT_ROLE: Record<SimUnit, string> = {
  levy: 'رخيص، بيشيل أول ضربة',
  swordsman: 'بيكسر صف الرماة',
  spearman: 'بيمسك الخط قدام السيافة',
  archer: 'بيضرب من بعيد',
  healer: 'بيعالج اللي جنبه',
  catapult: 'بيكسر الأسوار من بعيد',
  cavalry: 'سريع، بيكسر الرماة والمجانيق',
};

/** Level of the finished barracks standing in the region (0 = none; an unfinished one does not count). */
export function barracksLevel(r: MapViewRegion): number {
  return (r.slots ?? []).find((s) => s.building === 'barracks')?.level ?? 0;
}

export function countersOf(
  u: SimUnit,
  _combatV3 = false,
): { beats: readonly SimUnit[]; beatenBy: readonly SimUnit[] } {
  const c = isV6Unit(u) ? RANKS_COUNTERS[u] : undefined;
  const ids = (list: readonly string[] = []) => list as readonly string[] as readonly SimUnit[];
  return { beats: ids(c?.beats), beatenBy: ids(c?.losesTo) };
}

export const unitLockedText = (u: SimUnit): string =>
  `يتفتح بثكنة مستوى ${arDigits(TRAIN_UNITS[u]?.unlockLevel ?? 1)}`;

export function trainSummary(
  economy: KingdomEconomyView,
  level: number,
  unit: SimUnit,
  count: number,
  now: number,
  durationMultiplier = 1,
) {
  const def = TRAIN_UNITS[unit];
  const cost = def
    ? trainCost(unit, count)
    : Object.fromEntries(
        Object.entries(isV6Unit(unit) ? V6_TRAIN[unit].cost : {}).map(([k, v]) => [k, (v ?? 0) * count]),
      );
  const ms = def
    ? trainMs(unit, count, level)
    : (isV6Unit(unit) ? V6_TRAIN[unit].seconds : 60) * 1000 * count;
  return {
    cost,
    durationMs: realMs(seasonClock(), ms * durationMultiplier),
    short: shortOf(economy, cost, now) as Short[],
  };
}

/** Most of `unit` the stock can pay for right now, up to the barracks' batch size. */
export function affordableCount(
  economy: KingdomEconomyView,
  level: number,
  unit: SimUnit,
  now: number,
): number {
  const have = Object.fromEntries(stockNow(economy, now).map((s) => [s.id, s.amount])) as Record<
    StockResource,
    number
  >;
  let n = maxBatch(level);
  const unitCost = TRAIN_UNITS[unit]?.cost ?? (isV6Unit(unit) ? V6_TRAIN[unit].cost : {});
  for (const [r, each] of Object.entries(unitCost)) {
    if (each) n = Math.min(n, Math.floor(have[r as StockResource] / each));
  }
  return Math.max(0, n);
}

/** Why training cannot start in this region now (the server's refusal, from the shared rules), or null. */
export function trainBlocker(
  economy: KingdomEconomyView,
  r: MapViewRegion,
  unit: SimUnit,
  count: number,
): string | null {
  const mine = economy.training.filter((t) => t.regionId === r.id);
  const plan = planTrain({
    regionOwned: true,
    barracksLevel: barracksLevel(r),
    unit,
    count,
    combatV2: false,
    combatV3: false,
    combatV4: false,
    combatV5: false,
    running: mine.some((t) => t.status === 'in_progress'),
    waiting: mine.filter((t) => t.status === 'queued').length,
  });
  if (plan.ok) return null;
  switch (plan.error) {
    case 'queue_full':
      return 'طابور الثكنة مليان: استنى أو الغي دفعة مستنية';
    case 'unit_locked':
      return unitLockedText(unit);
    case 'batch_too_big':
      return `أقصى دفعة ${arDigits(maxBatch(barracksLevel(r)))} جندي`;
    case 'no_barracks':
      return 'ابني ثكنة في الإقليم ده الأول';
    default:
      return 'مش متاح دلوقتي';
  }
}

export const unlocked = (level: number, unit: SimUnit): boolean => unitUnlocked(unit, level);

export const countTotal = (c: SimCounts): number => allUnitsNow().reduce((n, u) => n + (c[u] ?? 0), 0);

/** The food warning chip: food is draining and runs out soon (or already has). Null when all is well. */
export function foodWarning(e: KingdomEconomyView, now: number): string | null {
  if (e.upkeep.food <= 0) return null;
  const food = e.stock.food;
  const out = runsOutAt({ ...food, updatedAt: e.updatedAt }, now);
  if (out === null) return null;
  const left = out - now;
  if (left <= 0) return 'الأكل خلص: العساكر بتهرب';
  if (left > 3 * 3_600_000) return null;
  return `الأكل هيخلص بعد ${durationText(left)}`;
}

/** "زيادة 5" / "نقص 3" for a net per-hour rate (words, so no minus sign flips in RTL). */
export const netWords = (n: number): string => {
  const r = Math.round(Math.abs(n) * 10) / 10;
  if (r === 0) return 'صفر';
  return `${n > 0 ? 'زيادة' : 'نقص'} ${arDigits(r).replace('.', '٫')}`;
};
