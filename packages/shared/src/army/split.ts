import { UNIT_IDS, type UnitId } from '../config/units.ts';
import { unitTotal, type UnitCounts } from './march.ts';

/** Troops left standing in a region the army passes on its road. */
export interface GarrisonDrop {
  readonly regionId: string;
  readonly units: UnitCounts;
}

export type SplitProblem =
  'bad_request' | 'not_enough_units' | 'no_army' | 'drop_not_on_route' | 'drop_not_yours';

export type SplitResult =
  | { ok: true; main: UnitCounts; dropped: number }
  | { ok: false; error: SplitProblem; need?: Record<string, number>; have?: Record<string, number> };

const sub = (
  a: UnitCounts,
  b: UnitCounts,
): { left: Partial<Record<UnitId, number>>; over: UnitId | null } => {
  const left: Partial<Record<UnitId, number>> = {};
  for (const id of UNIT_IDS) {
    const rest = (a[id] ?? 0) - (b[id] ?? 0);
    if (rest < 0) return { left, over: id };
    if (rest > 0) left[id] = rest;
  }
  return { left, over: null };
};

/**
 * Splits the troops that leave a region into the column that marches on and the garrisons it drops on the
 * way. `onRoute` is the road without its first and last region; every drop region must be on it and owned.
 */
export function splitMarch(
  units: UnitCounts,
  drops: readonly GarrisonDrop[],
  onRoute: readonly string[],
  owned: ReadonlySet<string>,
): SplitResult {
  let main: UnitCounts = units;
  let dropped = 0;
  const seen = new Set<string>();
  for (const drop of drops) {
    if (seen.has(drop.regionId) || unitTotal(drop.units) === 0) return { ok: false, error: 'bad_request' };
    seen.add(drop.regionId);
    if (!onRoute.includes(drop.regionId)) return { ok: false, error: 'drop_not_on_route' };
    if (!owned.has(drop.regionId)) return { ok: false, error: 'drop_not_yours' };
    const { left, over } = sub(main, drop.units);
    if (over) {
      return {
        ok: false,
        error: 'not_enough_units',
        need: { [over]: drop.units[over] ?? 0 },
        have: { [over]: main[over] ?? 0 },
      };
    }
    main = left;
    dropped += unitTotal(drop.units);
  }
  if (unitTotal(main) === 0) return { ok: false, error: 'no_army' };
  return { ok: true, main, dropped };
}

/** Parses `spearman:10,archer:5` into counts. Returns null on a bad unit, count or format. */
export function parseUnitList(text: string): Partial<Record<UnitId, number>> | null {
  const out: Partial<Record<UnitId, number>> = {};
  for (const part of text.split(',')) {
    const [name, count, ...rest] = part.trim().split(':');
    const n = Number(count);
    const id = UNIT_IDS.find((u) => u === name);
    if (!id || rest.length > 0 || !Number.isInteger(n) || n < 1) return null;
    out[id] = (out[id] ?? 0) + n;
  }
  return Object.keys(out).length ? out : null;
}

/** The units that march when `leave` stays behind. Null when a unit is not in the army or all of it stays. */
export function unitsAfterLeaving(army: UnitCounts, leave: UnitCounts): UnitCounts | null {
  const { left, over } = sub(army, leave);
  return over || unitTotal(left) === 0 ? null : left;
}
