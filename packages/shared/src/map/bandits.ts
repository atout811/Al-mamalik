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

/**
 * Tactical Ranks neutral garrison (owner decision 2026-12-21): scales neutral regions to 35..90 soldiers
 * across 3–6 squads by region richness/stars (`poor` ~35–45, `normal` ~55–70, `rich` ~75–90).
 */
export const BANDIT_RANKS_SCALE = 1.65;
export const BANDIT_V6 = { min: 35, max: 90 } as const;

/**
 * Bandits for a Tactical Ranks season. Maps mapgen ids to active unit ids and scales to 35..90 soldiers,
 * keeping the mix (largest remainder) with at least 5 soldiers per present type whenever the target allows.
 */
export function banditsToV6(
  old: Readonly<Record<string, number | undefined>>,
  /** Exact head count instead of the scaled one (landmark guards). */
  size?: number,
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const [id, n] of Object.entries(old)) {
    const to = BANDIT_V6_ID[id];
    if (to && (n ?? 0) > 0) merged[to] = (merged[to] ?? 0) + (n ?? 0);
  }
  const ids = Object.keys(merged).sort();
  const men = ids.reduce((s, id) => s + (merged[id] ?? 0), 0);
  if (!men) return {};
  const target =
    size ?? Math.min(BANDIT_V6.max, Math.max(BANDIT_V6.min, Math.round(men * BANDIT_RANKS_SCALE)));
  const floorPerType = target >= ids.length * 5 ? 5 : 1;
  const exact = ids.map((id) => ({ id, q: ((merged[id] ?? 0) / men) * target }));
  const out: Record<string, number> = {};
  for (const e of exact) out[e.id] = Math.max(floorPerType, Math.floor(e.q));
  let diff = target - Object.values(out).reduce((a, b) => a + b, 0);
  if (diff > 0) {
    const order = [...exact].sort(
      (a, b) => b.q - Math.floor(b.q) - (a.q - Math.floor(a.q)) || a.id.localeCompare(b.id),
    );
    for (let i = 0; diff > 0 && order.length; i = (i + 1) % order.length) {
      const { id } = order[i] as { id: string; q: number };
      out[id] = (out[id] ?? 0) + 1;
      diff -= 1;
    }
  } else if (diff < 0) {
    const order = [...ids].sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0) || a.localeCompare(b));
    for (let i = 0; diff < 0 && order.length; i = (i + 1) % order.length) {
      const id = order[i] as string;
      if ((out[id] ?? 0) > floorPerType) {
        out[id] = (out[id] ?? 0) - 1;
        diff += 1;
      }
    }
  }
  return out;
}
