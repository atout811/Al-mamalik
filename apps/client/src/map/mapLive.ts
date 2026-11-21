/** Pure helpers that turn the kingdom view + map into what the map draws and what the region card says. */
import {
  armySpeed,
  banditEstimate,
  BUILDINGS,
  routeToFirstFight,
  roadEntrySide,
  isRareRegion,
  marchArrival,
  rangeText,
  POINTS,
  RESOURCES,
  suppliedRegions,
  unitTotal,
  type ResourceId,
  type ApproachSide,
  type UnitCounts,
} from '@mamalik/shared';
import type { KingdomView, MapRegion, MapView } from '../api.ts';

export { banditEstimate, suppliedRegions } from '@mamalik/shared';

export const RECENT_BATTLE_MS = 6 * 3_600_000;

export interface LiveMarch {
  id: string;
  path: readonly string[];
  departsAt: number;
  arrivesAt: number;
  troops: number;
  startFraction?: number | undefined;
}

export interface LiveLayer {
  bountyRegions?: Set<string>;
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

export function buildLive(kingdom: KingdomView | null, map: MapView, now: number): LiveLayer {
  const live: LiveLayer = {
    marches: [],
    bountyRegions: new Set(
      map.regions
        .filter((r) =>
          map.scores.some(
            (score) => score.leader && score.kingdomId === (r.occupiedById ?? r.ownerKingdomId),
          ),
        )
        .map((r) => r.id),
    ),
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
        startFraction: a.returnStartFraction,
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
  // The Great Citadel pays by the hour, not as land.
  if (region.terrain === 'great_citadel') return 0;
  return isRareRegion(region) ? POINTS.rareRegion : POINTS.ordinaryRegion;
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
        ? `حصن بيوقف الجيش · ملك ${r?.ownerName ?? ''}`
        : !r
          ? '؟'
          : mine
            ? 'أرضك'
            : r.ownerKingdomId
              ? `ملك ${r.ownerName ?? ''}`
              : r.banditTroops > 0
                ? `قطاع طرق (~${r.banditRange ? rangeText(r.banditRange) : banditEstimate(r.banditTroops)})`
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
