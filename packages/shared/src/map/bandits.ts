import { BANDIT_REINFORCEMENTS, RING_RADIUS, WEDGE_TERRAIN } from '../config/map.ts';
import type { TerrainId } from '../config/terrain.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { unitTotal, type UnitCounts } from '../army/march.ts';
import { citadelGarrisonShare } from '../season/phases.ts';

/** The river on the frontier ring is the home camp. Other rivers are on the inner ring. */
export function isHomeCamp(region: { terrain: TerrainId; x: number; y: number }): boolean {
  if (region.terrain !== WEDGE_TERRAIN.homeCamp) return false;
  const radius = Math.hypot(region.x - 0.5, region.y - 0.5) * 2;
  return (
    radius > (RING_RADIUS.middle + RING_RADIUS.frontier) / 2 &&
    radius < (RING_RADIUS.frontier + RING_RADIUS.outer) / 2
  );
}

/** Neutral camps reinforce between battles, with a bounded number of recruitment intervals. */
export function banditsAt(units: UnitCounts, since: UtcMillis, now: UtcMillis): UnitCounts {
  if (!unitTotal(units)) return units;
  const { intervalHours, spearmen, maxIntervals } = BANDIT_REINFORCEMENTS;
  const intervals = Math.min(
    maxIntervals,
    Math.max(0, Math.floor((now - since) / (intervalHours * MS_PER_HOUR))),
  );
  return { ...units, spearman: (units.spearman ?? 0) + spearmen * intervals };
}

/**
 * Who stands in an unowned region now. Ordinary camps recruit a little and then level off; the Great
 * Citadel's garrison weakens from the day it opens, so it can be taken in the middle of the season.
 */
export function neutralGarrisonAt(
  terrain: TerrainId,
  units: UnitCounts,
  since: UtcMillis,
  now: UtcMillis,
  season: { readonly startsAt: UtcMillis; readonly endsAt: UtcMillis },
  homeCamp = false,
): UnitCounts {
  if (terrain !== 'great_citadel') {
    const recruitsFrom = homeCamp
      ? Math.max(since, season.startsAt + BANDIT_REINFORCEMENTS.homeCampGraceHours * MS_PER_HOUR)
      : since;
    return banditsAt(units, recruitsFrom, now);
  }
  const share = citadelGarrisonShare(season.startsAt, season.endsAt, now);
  if (share >= 1) return units;
  return Object.fromEntries(
    Object.entries(units).map(([unit, n]) => [unit, Math.max(1, Math.round((n ?? 0) * share))]),
  ) as UnitCounts;
}

/** Old bandit ids → the V6 role that does the same job (levy = front-line shield, healer = hakim). */
export const BANDIT_V6_ID: Readonly<Record<string, string>> = {
  levy: 'shieldbearer',
  swordsman: 'swordsman',
  spearman: 'halberdier',
  archer: 'archer',
  healer: 'hakim',
  cavalry: 'cavalry',
  catapult: 'sapper',
};

/** V6 neutral garrison: old squads of men become single fighters, about 1 per `BANDIT_V6_MEN_PER_FIGHTER` men, 6..18 total. */
export const BANDIT_V6_MEN_PER_FIGHTER = 2.5;
export const BANDIT_V6 = { min: 6, max: 18 } as const;

/**
 * Bandits for a V6 season. Maps old ids to V6 ids and scales the men down to single fighters, keeping the mix
 * (largest remainder) and at least one of every type present. Pure and deterministic.
 */
export function banditsToV6(old: Readonly<Record<string, number | undefined>>): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const [id, n] of Object.entries(old)) {
    const to = BANDIT_V6_ID[id];
    if (to && (n ?? 0) > 0) merged[to] = (merged[to] ?? 0) + (n ?? 0);
  }
  const ids = Object.keys(merged).sort();
  const men = ids.reduce((s, id) => s + (merged[id] ?? 0), 0);
  if (!men) return {};
  const target = Math.min(BANDIT_V6.max, Math.max(BANDIT_V6.min, Math.round(men / BANDIT_V6_MEN_PER_FIGHTER)));
  const exact = ids.map((id) => ({ id, q: ((merged[id] ?? 0) / men) * target }));
  const out: Record<string, number> = {};
  for (const e of exact) out[e.id] = Math.max(1, Math.floor(e.q));
  let left = target - Object.values(out).reduce((a, b) => a + b, 0);
  const order = [...exact].sort((a, b) => b.q - Math.floor(b.q) - (a.q - Math.floor(a.q)) || a.id.localeCompare(b.id));
  for (let i = 0; left > 0 && order.length; i = (i + 1) % order.length) {
    out[order[i]!.id]! += 1;
    left -= 1;
  }
  return out;
}
