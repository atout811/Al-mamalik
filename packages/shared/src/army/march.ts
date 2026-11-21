import { MARCH_BASE_HOURS_PER_HOP } from '../config/army.ts';
import { MIN_MARCH_HOURS } from '../config/season.ts';
import { RIVER_CROSSING_SPEED_MULTIPLIER, TERRAINS, type TerrainId } from '../config/terrain.ts';
import { UNITS, type UnitId } from '../config/units.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addAwakeTime } from '../time/truce.ts';

export type UnitCounts = Readonly<Partial<Record<UnitId, number>>>;

export interface MarchRegion {
  readonly id: string;
  readonly terrain: TerrainId;
}
export interface MarchEdge {
  readonly a: string;
  readonly b: string;
  readonly crossesRiver: boolean;
}

export interface FortifiedRegion extends MarchRegion {
  readonly ownerKingdomId: string | null;
  readonly fortLevel?: number;
  readonly isCapital: boolean;
}

export const hostileFort = (region: FortifiedRegion, kingdomId: string): boolean =>
  !!region.ownerKingdomId &&
  region.ownerKingdomId !== kingdomId &&
  !region.isCapital &&
  (region.fortLevel ?? 0) > 0;

/** Only intermediate forts divert the march. A fort at the destination is already the target. */
export function firstEnemyFort(
  path: readonly string[],
  regions: readonly FortifiedRegion[],
  kingdomId: string,
): string | undefined {
  const forts = new Set(regions.filter((r) => hostileFort(r, kingdomId)).map((r) => r.id));
  return path.slice(1, -1).find((id) => forts.has(id));
}

export function routeToFirstFight(
  regions: readonly FortifiedRegion[],
  edges: readonly MarchEdge[],
  from: string,
  to: string,
  kingdomId: string,
) {
  const route = findRoute(regions, edges, from, to);
  if (!route) return null;
  const blockedAt = firstEnemyFort(route.path, regions, kingdomId);
  if (!blockedAt) return { ...route, blockedAt: null };
  const path = route.path.slice(0, route.path.indexOf(blockedAt) + 1);
  const prefix = new Set(path);
  const hours =
    findRoute(
      regions.filter((r) => prefix.has(r.id)),
      edges,
      from,
      blockedAt,
    )?.hours ?? route.hours;
  return { path, hours, blockedAt };
}

/** Total head count. */
export function unitTotal(units: UnitCounts): number {
  return Object.values(units).reduce<number>((sum, n) => sum + (n ?? 0), 0);
}

/** An army moves at its slowest unit's pace (GDD). Null for an empty army. */
export function armySpeed(units: UnitCounts): number | null {
  let slowest: number | null = null;
  for (const [id, n] of Object.entries(units)) {
    if (!n || n <= 0) continue;
    const speed = UNITS[id as UnitId].speed;
    if (slowest === null || speed < slowest) slowest = speed;
  }
  return slowest;
}

/**
 * Cheapest route over the region graph, as region ids from `from` to `to` inclusive, with its length in
 * hours at speed 1. Entering a mountain or crossing a river edge costs more. Ties break on region id so
 * the answer never depends on input order. Null when `to` cannot be reached.
 */
export function findRoute(
  regions: readonly MarchRegion[],
  edges: readonly MarchEdge[],
  from: string,
  to: string,
): { path: string[]; hours: number } | null {
  const terrain = new Map(regions.map((r) => [r.id, r.terrain]));
  if (!terrain.has(from) || !terrain.has(to)) return null;
  const adj = new Map<string, { to: string; hours: number }[]>();
  const link = (x: string, y: string, crossesRiver: boolean) => {
    const t = terrain.get(y);
    if (!t) return;
    const speed = TERRAINS[t].marchSpeedMultiplier * (crossesRiver ? RIVER_CROSSING_SPEED_MULTIPLIER : 1);
    const list = adj.get(x) ?? [];
    list.push({ to: y, hours: MARCH_BASE_HOURS_PER_HOP / speed });
    adj.set(x, list);
  };
  for (const e of edges) {
    link(e.a, e.b, e.crossesRiver);
    link(e.b, e.a, e.crossesRiver);
  }

  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (;;) {
    let cur: string | undefined;
    for (const [id, d] of dist) {
      if (done.has(id)) continue;
      if (cur === undefined) cur = id;
      else {
        const best = dist.get(cur) ?? Infinity;
        if (d < best || (d === best && id < cur)) cur = id;
      }
    }
    if (cur === undefined) return null;
    if (cur === to) break;
    done.add(cur);
    const base = dist.get(cur) ?? 0;
    for (const n of adj.get(cur) ?? []) {
      const nd = base + n.hours;
      const old = dist.get(n.to);
      if (old === undefined || nd < old - 1e-9) {
        dist.set(n.to, nd);
        prev.set(n.to, cur);
      } else if (Math.abs(nd - old) <= 1e-9 && cur < (prev.get(n.to) ?? '')) {
        prev.set(n.to, cur);
      }
    }
  }
  const path = [to];
  for (let at = to; at !== from;) {
    const p = prev.get(at);
    if (p === undefined) return null;
    path.unshift(p);
    at = p;
  }
  return { path, hours: dist.get(to) ?? 0 };
}

/** Travel time in hours for an army of `units` over a route of `routeHours` (at speed 1); never under the minimum. */
export function marchHours(routeHours: number, units: UnitCounts): number {
  const speed = armySpeed(units);
  if (speed === null) throw new RangeError('marchHours: empty army');
  return Math.max(MIN_MARCH_HOURS, routeHours / speed);
}

/** When an army leaving at `departAt` arrives, with the night truce stopping the clock. */
export function marchArrival(departAt: UtcMillis, routeHours: number, units: UnitCounts): UtcMillis {
  return addAwakeTime(departAt, Math.round(marchHours(routeHours, units) * 3_600_000));
}
