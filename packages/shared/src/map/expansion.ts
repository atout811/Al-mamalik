import { marchHours, marchLegHours, type MarchEdge } from '../army/march.ts';
import { BUILDINGS } from '../config/buildings.ts';
import { ADMIN, BANDIT_LOOT, SETTLE } from '../config/expansion.ts';
import { RING_RADIUS, WEDGE_TERRAIN } from '../config/map.ts';
import { RESOURCES, type ResourceCost, type ResourceId } from '../config/resources.ts';
import { SITE_DEFS } from '../config/sites.ts';
import type { TerrainId } from '../config/terrain.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import { generateSites } from '../sites/sites.ts';

export function settlementCost(ownedRegions: number) {
  const growth = SETTLE.costGrowthPerRegionOver3 * Math.max(0, ownedRegions - 3);
  return {
    food: SETTLE.cost.food + Math.ceil(SETTLE.cost.food * growth),
    wood: SETTLE.cost.wood + Math.ceil(SETTLE.cost.wood * growth),
  };
}

export function administration(ownedRegions: number) {
  const extra = Math.max(0, ownedRegions - ADMIN.freeRegions);
  return {
    gold: extra * ADMIN.goldPerHourBase + (extra * (extra + 1)) / 2,
    nextGold: ownedRegions < ADMIN.freeRegions ? 0 : ADMIN.goldPerHourBase + extra + 1,
    popularity: extra ? extra * ADMIN.popularityPerExtra : 0,
  };
}

export function settlementPlan(input: {
  target: { id: string; terrain: TerrainId; ownerKingdomId: string | null; banditTroops: number };
  ownedRegionIds: readonly string[];
  edges: readonly MarchEdge[];
  availablePeople: number;
  stock: Readonly<Partial<Record<ResourceId, number>>>;
  now: number;
}) {
  const { target, ownedRegionIds, edges, availablePeople, stock, now } = input;
  const owned = new Set(ownedRegionIds);
  const origin = edges
    .flatMap(({ a, b, crossesRiver }) => {
      const id = a === target.id ? b : b === target.id ? a : null;
      return id && owned.has(id) ? [{ id, hours: marchLegHours(target.terrain, crossesRiver) }] : [];
    })
    .sort((a, b) => a.hours - b.hours || a.id.localeCompare(b.id))[0];
  const cost = settlementCost(owned.size);
  const error =
    target.ownerKingdomId || target.banditTroops > 0
      ? 'settle_not_empty'
      : !origin
        ? 'settle_not_neighbor'
        : availablePeople < SETTLE.people
          ? 'not_enough_population'
          : Object.entries(cost).some(([r, n]) => (stock[r as ResourceId] ?? 0) < n)
            ? 'not_enough_resources'
            : null;
  const travelHours = origin ? marchHours(origin.hours, { spearman: 1 }) : null;
  const arrivesAt = travelHours === null ? null : now + Math.round(travelHours * MS_PER_HOUR);
  return {
    originRegionId: origin?.id ?? null,
    travelHours,
    arrivesAt,
    doneAt: arrivesAt === null ? null : arrivesAt + SETTLE.buildHours * MS_PER_HOUR,
    cost,
    error,
  } as const;
}

export function settlementCrews(region: { id: string; terrain: TerrainId; hasIron: boolean }) {
  let people: number = SETTLE.people;
  return generateSites(region.id, region.terrain, region.hasIron, false).flatMap((site) => {
    const workers = Math.min(people, SITE_DEFS[site.kind].maxWorkers);
    people -= workers;
    return workers ? [{ ...site, workers }] : [];
  });
}

export function nearbyEmptyLand<
  T extends {
    id: string;
    ownerKingdomId: string | null;
    banditTroops: number;
    terrain: TerrainId;
    hasIron: boolean;
  },
>(map: { regions: readonly T[]; edges: readonly MarchEdge[]; myKingdomId: string }): T[] {
  const owned = new Set(map.regions.filter((r) => r.ownerKingdomId === map.myKingdomId).map((r) => r.id));
  const neighbors = new Set(map.edges.flatMap(({ a, b }) => (owned.has(a) ? [b] : owned.has(b) ? [a] : [])));
  const homeWild = (r: T) => r.terrain === WEDGE_TERRAIN.homeWild.terrain && r.hasIron;
  return map.regions
    .filter((r) => !r.ownerKingdomId && !r.banditTroops && neighbors.has(r.id))
    .sort((a, b) => Number(homeWild(b)) - Number(homeWild(a)));
}

export function regionResource(region: { terrain: TerrainId; hasIron: boolean }): ResourceId | null {
  for (const def of Object.values(BUILDINGS)) {
    const rule = def.production?.find(
      (p) => p.terrain === region.terrain && (!p.requiresIron || region.hasIron),
    );
    if (rule) return rule.resource;
  }
  return null;
}

export function banditLoot(
  region: Parameters<typeof regionResource>[0] & { x: number; y: number },
): ResourceCost {
  if (region.terrain === 'ruins') return { gold: BANDIT_LOOT.ruins };
  const resource = regionResource(region);
  if (!resource) return {};
  const radius = Math.hypot(region.x - 0.5, region.y - 0.5) * 2;
  if (radius < (RING_RADIUS.inner + RING_RADIUS.middle) / 2)
    return {
      [resource]: BANDIT_LOOT.inner,
      gold: BANDIT_LOOT.innerGold + (resource === 'gold' ? BANDIT_LOOT.inner : 0),
    };
  if (radius < (RING_RADIUS.middle + RING_RADIUS.frontier) / 2) return { [resource]: BANDIT_LOOT.middle };
  return {
    [resource]:
      region.terrain === WEDGE_TERRAIN.homeCamp || radius > (RING_RADIUS.frontier + RING_RADIUS.outer) / 2
        ? BANDIT_LOOT.home
        : BANDIT_LOOT.frontier,
  };
}

export interface BanditLootEffect {
  readonly goal: 'bandit_loot';
  readonly taken: ResourceCost;
  readonly overflow: ResourceCost;
}

export function lootText(amounts: ResourceCost): string {
  return RESOURCES.flatMap((r) => {
    const amount = amounts[r.id];
    return amount ? [`${Math.round(amount * 100) / 100} ${r.nameAr}`] : [];
  }).join(' · ');
}

export interface SettlementClaim {
  id: string;
  kingdomId: string;
  regionId: string;
  originRegionId: string;
  status: 'walking' | 'building';
  departsAt: number;
  arrivesAt: number;
  doneAt: number;
}
