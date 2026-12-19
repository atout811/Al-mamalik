import { ALL_STORED_UNITS } from '../config/v6Units.ts';
import type { StoredCounts } from '../training/training.ts';
import { ARMY_RULES } from '../config/army.ts';
import { afterFight, armyMarchSpeed, armyTotal } from '../march/march.ts';
import { realHoursMs, type SeasonClock } from '../time/clock.ts';

export const ROYAL_ARMY_NAME = 'الجيش الملكي';
export const DEFAULT_ARMY_NAME = 'جيش';

export function armyName(raw: string): string | null {
  const clean = raw
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(clean) && [...clean].length <= 32 ? clean : null;
}

export function canRaiseArmy(_count: number): boolean {
  return true;
}

export function addArmyCounts(...groups: readonly StoredCounts[]): StoredCounts {
  const total: StoredCounts = {};
  for (const unit of ALL_STORED_UNITS) {
    const n = groups.reduce((sum, group) => sum + (group[unit] ?? 0), 0);
    if (n) total[unit] = n;
  }
  return total;
}

export function splitArmyCounts(available: StoredCounts, requested: StoredCounts) {
  const remaining: StoredCounts = {};
  const detached: StoredCounts = {};
  for (const unit of ALL_STORED_UNITS) {
    const n = requested[unit] ?? 0;
    const have = available[unit] ?? 0;
    if (!Number.isSafeInteger(n) || n < 0 || n > have) return null;
    if (n) detached[unit] = n;
    if (have > n) remaining[unit] = have - n;
  }
  return armyTotal(detached) && armyTotal(remaining) ? { detached, remaining } : null;
}

/** Unweighted shortest path, traversing only the caller's territory. */
export function ownLandPath(
  owned: ReadonlySet<string>,
  roads: readonly { a: string; b: string }[],
  from: string,
  to: string,
): string[] | null {
  if (from === to || !owned.has(from) || !owned.has(to)) return null;
  const neighbors = new Map<string, string[]>();
  for (const id of owned) neighbors.set(id, []);
  for (const { a, b } of roads) {
    if (!owned.has(a) || !owned.has(b)) continue;
    neighbors.get(a)?.push(b);
    neighbors.get(b)?.push(a);
  }
  const previous = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  for (const id of queue) {
    if (id === to) {
      const path = [];
      for (let node: string | null = to; node !== null; node = previous.get(node) ?? null) path.push(node);
      return path.reverse();
    }
    for (const next of neighbors.get(id)?.sort() ?? []) {
      if (previous.has(next)) continue;
      previous.set(next, id);
      queue.push(next);
    }
  }
  return null;
}

export function ownLandMoveMs(roads: number, units: StoredCounts, clock: SeasonClock): number | null {
  const speed = armyMarchSpeed(units);
  return speed && roads > 0
    ? Math.round(realHoursMs(clock, (roads * ARMY_RULES.ownLandHoursPerRoad) / speed))
    : null;
}

/** Allocate survivors by unit type with largest remainders, ties in input order. */
export function distributeSurvivors(
  groups: readonly StoredCounts[],
  survivors: StoredCounts,
): StoredCounts[] {
  const total = addArmyCounts(...groups);
  const result: StoredCounts[] = groups.map(() => ({}));
  for (const unit of ALL_STORED_UNITS) {
    const n = total[unit] ?? 0;
    if (!n) continue;
    const remaining = Math.min(n, survivors[unit] ?? 0);
    const quotas = groups.map((group, index) => {
      const numerator = (group[unit] ?? 0) * remaining;
      return { index, share: Math.floor(numerator / n), remainder: numerator % n };
    });
    const extra = remaining - quotas.reduce((sum, quota) => sum + quota.share, 0);
    quotas.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    for (const [i, { index, share }] of quotas.entries()) {
      const count = share + Number(i < extra);
      const group = result[index];
      if (count && group) group[unit] = count;
    }
  }
  return result;
}

/** Remove free guard from the battle tally before charging paid troops for losses. */
export function paidDefenceSurvivors(
  all: StoredCounts,
  fought: StoredCounts,
  survivors: StoredCounts,
  guard: number,
): StoredCounts {
  if (!guard) return afterFight(all, fought, survivors);
  const paid = Math.max(0, (fought.levy ?? 0) - guard);
  const [, paidLeft] = distributeSurvivors([{ levy: guard }, { levy: paid }], survivors);
  return afterFight(all, { ...fought, levy: paid }, { ...survivors, levy: paidLeft?.levy ?? 0 });
}
