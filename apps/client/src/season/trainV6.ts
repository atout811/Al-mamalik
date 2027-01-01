/**
 * Combat V6 training and upgrade rules as the client sees them (pure, tested). The server stays the judge: these only
 * mirror its refusals (`garrison_full`, `queue_full`, `not_enough_resources`, `upgrade_in_progress`, `max_level`) so a
 * button can say why it is off before the tap.
 */
import {
  BATTLE_SIM_RANKS,
  FORMATION_V6,
  TRAIN_QUEUE_WAITING,
  V6_LEVELS,
  V6_UNITS,
  WAR_MAX_ORDER,
  maxBatch,
  planUpgrade,
  upgradeOpensAt,
  trainCost,
  trainDef,
  trainMs,
  type KingdomEconomyView,
  type MapViewRegion,
  type SeasonMapView,
  type SimCounts,
  type StockCost,
  type StockResource,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { seasonActive, seasonEras, seasonWarRules } from './seasonClock.ts';
import type { RunningUpgradeV6, UnitLevelsV6 } from '../formation/levelsV6.ts';

export const BARRACKS_MAX = FORMATION_V6.garrisonMax; // 150
export const FIGHT_MAX = FORMATION_V6.maxFighters; // 100

/** One line each, from the approved roles in `docs/characters/README.md`. */
export const V6_ROLE: Readonly<Record<V6Unit, string>> = {
  shieldbearer: 'حامل الدرع · قدام · بيصد السهام',
  swordsman: 'صاحب الفأس · قدام · بيكسر الدروع',
  halberdier: 'الرمّاح · قدام · بيوقف الفرسان',
  cavalry: 'الفارس · جنب · بيلف على اللي ورا',
  archer: 'الرامي · ورا · ضرر من بعيد',
  sapper: 'النفّاط · ورا · نار على الصف المتجمع',
  hakim: 'الحكيم · ورا · بيعالج',
};

/** Fighters of any V6 type in a record (the garrison view may also carry old ids; they do not count here). */
export const v6Total = (c: Readonly<Record<string, number | undefined>> | null | undefined): number =>
  V6_UNITS.reduce((n, u) => n + (c?.[u] ?? 0), 0);

export interface BarracksLoad {
  readonly garrison: number;
  readonly queued: number;
  readonly incoming: number;
  /** What the server counts against the 150. */
  readonly total: number;
}

/** Same sum the server checks (`regionLoadV6`): stationed + queued/running training + troops walking in
 * and the places of an expedition. */
export function barracksLoad(
  r: Pick<MapViewRegion, 'id' | 'garrison'>,
  e: Pick<KingdomEconomyView, 'training' | 'moves' | 'reserved'>,
): BarracksLoad {
  const garrison = v6Total(r.garrison as Record<string, number> | null);
  const queued = e.training.filter((t) => t.regionId === r.id).reduce((n, t) => n + t.count, 0);
  const incoming = e.moves
    .filter((m) => m.toRegionId === r.id)
    .reduce((n, m) => n + v6Total(m.units as Record<string, number>), e.reserved?.[r.id] ?? 0);
  return { garrison, queued, incoming, total: garrison + queued + incoming };
}

/** How many more fit if the barracks should hold `target` (100 = fighting line, 150 = full). */
export const roomTo = (load: BarracksLoad, target: number): number =>
  Math.max(0, Math.min(target, BARRACKS_MAX) - load.total);

/** Room left in one of my regions for soldiers walking in, by the server's own sum. */
export function regionRoom(map: Pick<SeasonMapView, 'regions' | 'economy'>, regionId: string) {
  const r = map.regions.find((x) => x.id === regionId);
  const load = barracksLoad(
    { id: regionId, garrison: r?.garrison ?? null },
    map.economy ?? { training: [], moves: [] },
  );
  return { load, room: roomTo(load, BARRACKS_MAX) };
}

/** `counts` cut down to `room` soldiers, keeping the mix of types (largest remainders get the spare places). */
export function fitCounts(counts: SimCounts, room: number): SimCounts {
  const have = counts as Readonly<Record<string, number | undefined>>;
  const all = V6_UNITS.map((u) => ({ u, n: have[u] ?? 0 })).filter((x) => x.n > 0);
  const total = all.reduce((n, x) => n + x.n, 0);
  if (total <= room) return { ...counts };
  const cut = all.map((x) => {
    const n = Math.floor((x.n * room) / total);
    return { u: x.u, n, rest: (x.n * room) % total };
  });
  let spare = room - cut.reduce((n, x) => n + x.n, 0);
  for (const x of [...cut].sort((a, b) => b.rest - a.rest)) if (spare-- > 0) x.n++;
  return Object.fromEntries(cut.filter((x) => x.n > 0).map((x) => [x.u, x.n]));
}

/** The most one order may be: the barracks level's batch, or a whole region in a season with the war rules. */
export const orderCap = (barracksLevel: number): number =>
  barracksLevel < 1 ? 0 : seasonWarRules() ? WAR_MAX_ORDER : maxBatch(barracksLevel, true);

/** The most one order can add now: the room in the barracks, the batch size, and what the stock pays for. */
export function maxOrder(load: BarracksLoad, barracksLevel: number, affordable: number): number {
  return Math.max(0, Math.min(roomTo(load, BARRACKS_MAX), orderCap(barracksLevel), affordable));
}

/** Most fighters of `unit` the given stock pays for (no cap). */
export function affordableV6(
  unit: V6Unit,
  have: Readonly<Record<StockResource, number>>,
  cap: number = BARRACKS_MAX,
): number {
  let n = cap;
  for (const [r, each] of Object.entries(trainDef(unit, true).cost))
    if (each) n = Math.min(n, Math.floor((have[r as StockResource] ?? 0) / each));
  return Math.max(0, n);
}

export type TrainRefusalV6 =
  'no_barracks' | 'garrison_full' | 'queue_full' | 'not_enough' | 'batch_too_big' | null;

export function trainBlockerV6(o: {
  barracksLevel: number;
  load: BarracksLoad;
  waiting: number;
  running: boolean;
  count: number;
  /** Resources missing for `count` (empty = affordable). */
  short: readonly unknown[];
}): TrainRefusalV6 {
  if (o.barracksLevel < 1) return 'no_barracks';
  if (o.running && o.waiting >= TRAIN_QUEUE_WAITING) return 'queue_full';
  if (o.load.total + o.count > BARRACKS_MAX) return 'garrison_full';
  if (o.count > orderCap(o.barracksLevel)) return 'batch_too_big';
  if (o.short.length) return 'not_enough';
  return null;
}

export const REFUSAL_TEXT_V6: Readonly<Record<Exclude<TrainRefusalV6, null>, string>> = {
  no_barracks: 'ابني ثكنة في الإقليم ده الأول',
  garrison_full: `الثكنة كاملة (${arDigits(BARRACKS_MAX)} مقاتل بالتدريب والجنود الجايين)`,
  queue_full: 'طابور الثكنة مليان: استنى أو الغي دفعة مستنية',
  not_enough: 'الموارد مش كفاية',
  batch_too_big: 'الدفعة أكبر من اللي الثكنة تقدر تدربه',
};

/** What a batch costs and takes (real time: the season speed is applied by the caller via `realMs`). */
export function batchV6(
  unit: V6Unit,
  count: number,
  barracksLevel: number,
): { cost: StockCost; baseMs: number } {
  return { cost: trainCost(unit, count, true), baseMs: trainMs(unit, count, barracksLevel, true) };
}

// ------------------------------------------------------------------------------------------- upgrades

export type UpgradeRowState = 'available' | 'short' | 'running' | 'blocked' | 'locked' | 'max';

export interface UpgradeRow {
  readonly unit: V6Unit;
  readonly level: number;
  readonly state: UpgradeRowState;
  /** Next level (0 at max). */
  readonly toLevel: number;
  readonly cost: StockCost;
  /** Base ms before the season speed. */
  readonly baseMs: number;
  /** Only for `running`. */
  readonly completesAt: number | null;
  /** Only for `locked`: when its era opens. */
  readonly opensAt?: number;
}

/** One row per type. `have` is the stock now; a row is `short` when it is startable but too dear. */
export function upgradeRows(
  levels: UnitLevelsV6,
  running: RunningUpgradeV6 | null,
  have: Readonly<Record<StockResource, number>>,
  now: number,
): UpgradeRow[] {
  return V6_UNITS.map((unit) => {
    const level = Math.min(V6_LEVELS.max, Math.max(V6_LEVELS.min, levels[unit] ?? 1));
    const plan = planUpgrade({ combatV6: true, unit, level, running: false, active: seasonActive() });
    if (!plan.ok) return { unit, level, state: 'max', toLevel: 0, cost: {}, baseMs: 0, completesAt: null };
    const mine = running?.unit === unit;
    const opensAt = seasonActive() ? upgradeOpensAt(plan.toLevel, seasonEras(), now) : null;
    const pay = Object.entries(plan.cost).every(([r, n]) => (have[r as StockResource] ?? 0) >= (n ?? 0));
    const state: UpgradeRowState = mine
      ? 'running'
      : opensAt
        ? 'locked'
        : running
          ? 'blocked'
          : pay
            ? 'available'
            : 'short';
    return {
      unit,
      level,
      state,
      toLevel: plan.toLevel,
      cost: plan.cost,
      baseMs: plan.durationMs,
      completesAt: mine ? running.completesAt : null,
      ...(opensAt && !mine ? { opensAt } : {}),
    };
  });
}

/** Why a row's button is off (null = startable). */
export function upgradeBlocker(row: UpgradeRow, runningName: string | null): string | null {
  switch (row.state) {
    case 'max':
      return 'وصل لأعلى مستوى';
    case 'running':
      return 'بيتطور دلوقتي';
    case 'blocked':
      return `تطوير ${runningName ?? 'نوع تاني'} شغال: تطوير واحد في المرة`;
    case 'locked':
      return `مستوى ${arDigits(row.toLevel)} بيفتح مع ${row.toLevel >= 4 ? 'عصر القلعة' : 'عصر العهود'}`;
    case 'short':
      return 'الموارد مش كفاية';
    default:
      return null;
  }
}

/** What each level adds, read from the battle config so the sheet can never promise another number. */
export const UPGRADE_EFFECT_PCT = Math.round(BATTLE_SIM_RANKS.levels.hpDmgPerLevel * 100);
/** The Arabic percent sign (kept out of the source text: digits.test forbids it). */
export const PCT = String.fromCharCode(0x066a);

const plusPct = (levelsUp: number): string => `+${arDigits(levelsUp * UPGRADE_EFFECT_PCT)}${PCT}`;

/** The stats a level raises: health and damage, or healing for the healer. Speed and reach never change. */
const upgradeStats = (unit: V6Unit): string => (unit === 'hakim' ? 'صحة وعلاج' : 'صحة وضرب');

/** What the next level adds. */
export const upgradeGainText = (unit: V6Unit): string => `${plusPct(1)} ${upgradeStats(unit)}`;

/** The whole gain over level 1: now and after the next level, or only now at the top level. */
export function upgradeTotalText(row: Pick<UpgradeRow, 'unit' | 'level' | 'toLevel'>): string {
  const now = row.level - V6_LEVELS.min;
  if (!row.toLevel) return `الزيادة معاك: ${plusPct(now)} ${upgradeStats(row.unit)}`;
  const after = `بعد التطوير ${plusPct(row.toLevel - V6_LEVELS.min)}`;
  return now > 0 ? `دلوقتي ${plusPct(now)} ← ${after}` : `دلوقتي من غير زيادة ← ${after}`;
}

export const upgradeIntroText = (): string =>
  `كل مستوى بيزوّد صحة الجندي وضربه ${arDigits(UPGRADE_EFFECT_PCT)}${PCT}، وبلسم صحته وعلاجه. السرعة والمدى مش بيتغيروا.`;
