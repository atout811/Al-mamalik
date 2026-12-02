import { MARCH_BASE_HOURS_PER_HOP } from '../config/army.ts';
import { CAPITAL_SIEGE } from '../config/siege.ts';
import { MIN_MARCH_HOURS } from '../config/season.ts';
import { RIVER_CROSSING_SPEED_MULTIPLIER, TERRAINS, type TerrainId } from '../config/terrain.ts';
import { UNITS, type UnitId } from '../config/units.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { addAwakeTime, awakeTimeBetween, truceHoursBetween } from '../time/truce.ts';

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
    const list = adj.get(x) ?? [];
    list.push({ to: y, hours: marchLegHours(t, crossesRiver) });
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

export function marchLegHours(terrain: TerrainId, crossesRiver: boolean): number {
  const speed = TERRAINS[terrain].marchSpeedMultiplier * (crossesRiver ? RIVER_CROSSING_SPEED_MULTIPLIER : 1);
  return MARCH_BASE_HOURS_PER_HOP / speed;
}

export function marchProgress(
  departsAt: UtcMillis,
  arrivesAt: UtcMillis,
  now: UtcMillis,
  clock: { readonly truce: boolean } = { truce: true },
): number {
  if (now <= departsAt || arrivesAt <= departsAt) return 0;
  if (now >= arrivesAt) return 1;
  const between = (a: UtcMillis, b: UtcMillis): number => (clock.truce ? awakeTimeBetween(a, b) : b - a);
  const duration = between(departsAt, arrivesAt);
  return duration ? Math.min(1, between(departsAt, Math.min(arrivesAt, now)) / duration) : 0;
}

/** Turn around on the current leg, then retrace each traversed edge in reverse order. */
export function recallRoute(
  path: readonly string[],
  outboundHours: readonly number[],
  inboundHours: readonly number[],
  units: UnitCounts,
  departsAt: UtcMillis,
  arrivesAt: UtcMillis,
  now: UtcMillis,
) {
  let travelled = marchProgress(departsAt, arrivesAt, now) * outboundHours.reduce((sum, n) => sum + n, 0);
  let hours = 0;
  for (const [i, leg] of outboundHours.entries()) {
    const reverse = inboundHours[i] ?? leg;
    if (travelled <= leg) {
      const fraction = travelled / leg;
      const active = fraction > 0;
      hours += reverse * fraction;
      const duration = Math.round((hours / (armySpeed(units) ?? 1)) * MS_PER_HOUR);
      return {
        path: path.slice(0, i + (active ? 2 : 1)).reverse(),
        startFraction: active ? 1 - fraction : 0,
        arrivesAt: duration > 0 ? addAwakeTime(now, duration) : now,
      };
    }
    travelled -= leg;
    hours += reverse;
  }
  return { path: path.slice(0, 1), startFraction: 0, arrivesAt: now };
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

/** The warning is elapsed time, so the defender can react even if the army's road crosses truce. */
export function capitalWarningAt(warnedAt: UtcMillis): UtcMillis {
  return addAwakeTime(warnedAt + CAPITAL_SIEGE.warningHours * MS_PER_HOUR, 0);
}

export interface MarchTimeline {
  /** Hours on the road: slowest unit, terrain, and the 3 h minimum. */
  readonly travelHours: number;
  /** Hours the night truce (01:00 to 09:00 Cairo) adds because the army stands still. */
  readonly truceDelayHours: number;
  readonly capitalWarningDelayHours: number;
  readonly arrivesAt: UtcMillis;
}

/** The arrival split into travel and truce, so a changed ETA ("8.8 h, later 15.6 h") can be explained. */
export function marchTimeline(
  departAt: UtcMillis,
  routeHours: number,
  units: UnitCounts,
  hostileCapital = false,
): MarchTimeline {
  const roadEnd = addAwakeTime(marchArrival(departAt, routeHours, units), 0);
  const arrivesAt = hostileCapital ? Math.max(roadEnd, capitalWarningAt(departAt)) : roadEnd;
  return {
    travelHours: marchHours(routeHours, units),
    truceDelayHours: truceHoursBetween(departAt, roadEnd),
    capitalWarningDelayHours: (arrivesAt - roadEnd) / MS_PER_HOUR,
    arrivesAt,
  };
}

/** Pairs of region ids and the hours (speed 1) it takes to reach each from the start along `path`. */
export function pathHours(
  regions: readonly MarchRegion[],
  edges: readonly MarchEdge[],
  path: readonly string[],
): number[] {
  const terrain = new Map(regions.map((r) => [r.id, r.terrain]));
  const hours: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const t = to ? terrain.get(to) : undefined;
    const edge = edges.find((e) => (e.a === from && e.b === to) || (e.b === from && e.a === to));
    hours.push((hours[i - 1] ?? 0) + (t && edge ? marchLegHours(t, edge.crossesRiver) : 0));
  }
  return hours;
}
