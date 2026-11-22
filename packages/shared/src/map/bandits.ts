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
