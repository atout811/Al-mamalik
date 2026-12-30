import { MARCH_BASE_HOURS_PER_HOP } from '../config/army.ts';
import { RIVER_CROSSING_SPEED_MULTIPLIER, TERRAINS, type TerrainId } from '../config/terrain.ts';
import { type UtcMillis } from '../resources/currentAmount.ts';
import { awakeTimeBetween } from '../time/truce.ts';

export interface MarchRegion {
  readonly id: string;
  readonly terrain: TerrainId;
}
export interface MarchEdge {
  readonly a: string;
  readonly b: string;
  readonly crossesRiver: boolean;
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
