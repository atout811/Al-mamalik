/**
 * The collect beat (design review B3). A building that finished is "ready" until the player taps its region on the map:
 * the map shows a crate over the region, and the tap flies the production it earned since it finished out of it.
 * Resources themselves stay lazy on the server (no collect command); this is a client-side beat over real numbers.
 */
import { BUILDINGS, RESOURCES, STORAGE_HOURS, type BuildingId, type ResourceId } from '@mamalik/shared';
import type { KingdomView } from '../api.ts';
import { formatNum } from '../format.ts';

/** Finished work older than this is no longer offered. */
const READY_WINDOW_MS = 24 * 3_600_000;
const KEY = 'mamalik.collected.';
const KEEP = 120;

export type ReadyItem = {
  id: string;
  regionId: string;
  building: string;
  /** Flying numbers: "+65 خشب", or the building name when it makes nothing. */
  lines: string[];
};

export function readCollected(kingdomId: string): Set<string> {
  try {
    const raw = localStorage.getItem(KEY + kingdomId);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeCollected(kingdomId: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY + kingdomId, JSON.stringify([...ids].slice(-KEEP)));
  } catch {
    // Without storage the markers simply come back after a reload.
  }
}

/** Finished buildings the player has not collected yet, newest last. */
export function readyItems(kingdom: KingdomView, collected: ReadonlySet<string>, now: number): ReadyItem[] {
  return kingdom.results.flatMap((r): ReadyItem[] => {
    if (r.kind !== 'build' || collected.has(r.id) || r.at < now - READY_WINDOW_MS || r.at > now) return [];
    const hours = Math.min(STORAGE_HOURS, Math.max(0, (now - r.at) / 3_600_000));
    const lines: string[] = [];
    for (const res of RESOURCES) {
      const src = kingdom.resourceBreakdown[res.id as ResourceId].find(
        (s) => s.kind === 'building' && s.regionId === r.regionId && s.building === r.building,
      );
      const gain = src ? Math.floor(src.rate * hours) : 0;
      if (gain >= 1) lines.push(`+${formatNum(gain)} ${res.nameAr}`);
    }
    if (lines.length === 0) lines.push(BUILDINGS[r.building as BuildingId]?.nameAr ?? 'جاهز');
    return [{ id: r.id, regionId: r.regionId, building: r.building, lines }];
  });
}

/** Ready items grouped by region (what the map marks). */
export function readyByRegion(items: readonly ReadyItem[]): { regionId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.regionId, (counts.get(i.regionId) ?? 0) + 1);
  return [...counts].map(([regionId, count]) => ({ regionId, count }));
}
