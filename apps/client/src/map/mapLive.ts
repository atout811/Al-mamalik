/** Pure helpers that turn the kingdom view + map into what the map draws and what the region card says. */
import {
  armySpeed,
  BUILDINGS,
  routeToFirstFight,
  roadEntrySide,
  isRareRegion,
  marchArrival,
  POINTS,
  RESOURCES,
  unitTotal,
  type ResourceId,
  type ApproachSide,
  type UnitCounts,
} from '@mamalik/shared';
import type { KingdomView, MapRegion, MapView } from '../api.ts';

export const RECENT_BATTLE_MS = 6 * 3_600_000;

export interface LiveMarch {
  id: string;
  path: readonly string[];
  departsAt: number;
  arrivesAt: number;
  troops: number;
}

export interface LiveLayer {
  marches: LiveMarch[];
  /** Troops standing in each of my regions (all stationed armies). */
  garrison: Map<string, number>;
  /** Regions under a starvation siege (either role). */
  sieged: Set<string>;
  /** Region name -> did I win the last recent fight there. */
  battles: Map<string, 'won' | 'lost'>;
  /** My regions linked to my capital through my own regions. */
  supplied: Set<string>;
  /** Enemy armies on their way to my land (size unknown). */
  incoming: { armyId: string; targetRegionId: string; arrivesAt: number }[];
}

/** Region ids reachable from my capital walking only through regions I own (the supply line). */
export function suppliedRegions(
  map: Pick<MapView, 'regions' | 'edges' | 'myKingdomId'>,
  capitalId: string | null,
) {
  const mine = new Set(map.regions.filter((r) => r.ownerKingdomId === map.myKingdomId).map((r) => r.id));
  const seen = new Set<string>();
  if (!capitalId || !mine.has(capitalId)) return seen;
  const stack = [capitalId];
  seen.add(capitalId);
  while (stack.length) {
    const at = stack.pop() as string;
    for (const { a, b } of map.edges) {
      const next = a === at ? b : b === at ? a : null;
      if (next && mine.has(next) && !seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

export function buildLive(kingdom: KingdomView | null, map: MapView, now: number): LiveLayer {
  const live: LiveLayer = {
    marches: [],
    garrison: new Map(),
    sieged: new Set(),
    battles: new Map(),
    supplied: suppliedRegions(map, kingdom?.capitalRegionId ?? null),
    incoming: [],
  };
  if (!kingdom) return live;
  for (const a of kingdom.armies) {
    if (a.status === 'stationed' && a.regionId) {
      live.garrison.set(a.regionId, (live.garrison.get(a.regionId) ?? 0) + unitTotal(a.units));
    } else if (a.status === 'marching' && a.path && a.path.length > 1 && a.departsAt && a.arrivesAt) {
      live.marches.push({
        id: a.id,
        path: a.path,
        departsAt: a.departsAt,
        arrivesAt: a.arrivesAt,
        troops: unitTotal(a.units),
      });
    }
  }
  for (const s of kingdom.sieges) live.sieged.add(s.regionId);
  for (const b of kingdom.battles) {
    if (now - b.foughtAt > RECENT_BATTLE_MS || live.battles.has(b.regionName)) continue;
    live.battles.set(
      b.regionName,
      (b.role === 'attacker') === (b.result === 'attacker_won') ? 'won' : 'lost',
    );
  }
  live.incoming = kingdom.incoming.map(({ armyId, targetRegionId, arrivesAt }) => ({
    armyId,
    targetRegionId,
    arrivesAt,
  }));
  return live;
}

/** What a region produces (resource id) given what could be built there, or null. */
export function producedResource(region: Pick<MapRegion, 'terrain' | 'hasIron'>): ResourceId | null {
  for (const def of Object.values(BUILDINGS)) {
    for (const rule of def.production ?? []) {
      if (rule.terrain !== region.terrain) continue;
      if (rule.requiresIron && !region.hasIron) continue;
      return rule.resource;
    }
  }
  return null;
}

export const resourceName = (id: ResourceId) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;

/** Points a region is worth at the season's end (the capital counts as part of its own 100). */
export function regionPoints(region: Pick<MapRegion, 'terrain' | 'hasIron' | 'isCapital'>): number {
  if (region.isCapital) return POINTS.independentCapital;
  return isRareRegion(region) ? POINTS.rareRegion : POINTS.ordinaryRegion;
}

/** Bandit strength as the player sees it: a rounded range, never the exact number. */
export function banditEstimate(troops: number): string {
  if (troops <= 0) return '0';
  const step = troops < 30 ? 5 : 10;
  const low = Math.max(step, Math.floor((troops * 0.75) / step) * step);
  const high = Math.ceil((troops * 1.25) / step) * step;
  return `${low}–${high}`;
}

export interface RoutePreview {
  path: string[];
  hours: number;
  arrivesAt: number | null;
  /** Real travel time for this army, truce included (falls back to the route length). */
  travelMs: number;
  blockedAt: string | null;
  entrySide: ApproachSide | null;
  /** Regions walked through after the start, with what is in them. */
  stops: { id: string; name: string; label: string; hostile: boolean }[];
}

export function routePreview(
  map: Pick<MapView, 'regions' | 'edges' | 'myKingdomId'>,
  from: string,
  to: string,
  units: UnitCounts,
  now: number,
): RoutePreview | null {
  if (from === to) return null;
  const route = routeToFirstFight(map.regions, map.edges, from, to, map.myKingdomId);
  if (!route) return null;
  const byId = new Map(map.regions.map((r) => [r.id, r]));
  const entry = byId.get(route.path.at(-2) ?? '');
  const target = byId.get(route.path.at(-1) ?? '');
  const stops = route.path.slice(1).map((id) => {
    const r = byId.get(id);
    const mine = r?.ownerKingdomId === map.myKingdomId;
    const label =
      id === route.blockedAt
        ? 'حصن بيوقف الجيش'
        : !r
          ? '؟'
          : mine
            ? 'أرضك'
            : r.ownerKingdomId
              ? `ملك ${r.ownerName ?? ''}`
              : r.banditTroops > 0
                ? `قطاع طرق (~${banditEstimate(r.banditTroops)})`
                : 'أرض فاضية';
    return {
      id,
      name: r?.name ?? '؟',
      label,
      hostile: !mine && !!r && (!!r.ownerKingdomId || r.banditTroops > 0),
    };
  });
  const arrivesAt = armySpeed(units) !== null ? marchArrival(now, route.hours, units) : null;
  const travelMs = arrivesAt !== null ? arrivesAt - now : Math.max(3, route.hours) * 3_600_000;
  return {
    path: route.path,
    hours: route.hours,
    arrivesAt,
    travelMs,
    stops,
    blockedAt: route.blockedAt,
    entrySide: entry && target && !target.isCapital ? roadEntrySide(entry, target) : null,
  };
}
