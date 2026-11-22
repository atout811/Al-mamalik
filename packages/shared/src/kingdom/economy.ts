import { BUILDINGS } from '../config/buildings.ts';
import { DAMAGE } from '../config/raids.ts';
import {
  CAPITAL_BASE_POPULATION_CAP,
  CAPITAL_BASE_RATE_PER_HOUR,
  MIN_STORAGE_CAP,
  RESOURCE_IDS,
  type ResourceAmounts,
  type ResourceId,
} from '../config/resources.ts';
import type { TerrainId } from '../config/terrain.ts';
import { productionPerHour } from '../buildings/levels.ts';
import { isBuildingId } from '../buildings/plan.ts';
import { capForRate } from '../resources/currentAmount.ts';
import { capitalProductionRates, isPlacedType, type CityInput } from './capitalSite.ts';
import { sitesRates, type SiteStaffing } from '../sites/sites.ts';

export interface EconomyRegion {
  readonly id: string;
  readonly terrain: TerrainId;
  readonly hasIron: boolean;
}

export interface Economy {
  readonly rates: ResourceAmounts;
  readonly caps: ResourceAmounts;
  readonly populationCap: number;
}

/**
 * Production rates, storage caps and population cap from what a kingdom owns.
 * Only buildings in regions the kingdom currently owns count (a lost region stops producing).
 * Cap = max(floor, STORAGE_HOURS × rate); the floor rises with storehouse (all but food) and granary (food).
 */
export function deriveEconomy(
  ownedRegions: readonly EconomyRegion[],
  buildings: readonly {
    readonly regionId: string;
    readonly type: string;
    readonly level: number;
    readonly col?: number | null | undefined;
    readonly row?: number | null | undefined;
    readonly damage?: number | null | undefined;
  }[],
  /** Army upkeep per hour. Lowers the net rate; storage caps still follow gross production. */
  upkeep?: ResourceAmounts,
  /** Capital deposits: production buildings in the capital make `rate × placement factor`. */
  site?: { readonly capitalRegionId: string; readonly seed: string; readonly city?: CityInput },
  /** Staffed world sites in owned regions (M5 step 5). Raided sites that are idle at `at` make nothing. */
  worldSites?: { readonly staffing: readonly SiteStaffing[]; readonly at: number },
): Economy {
  const rates: Record<ResourceId, number> = { ...CAPITAL_BASE_RATE_PER_HOUR };
  const regionById = new Map(ownedRegions.map((r) => [r.id, r]));
  let populationCap = CAPITAL_BASE_POPULATION_CAP;
  let storehouseFloor = MIN_STORAGE_CAP;
  let granaryFloor = MIN_STORAGE_CAP;

  if (site && regionById.has(site.capitalRegionId)) {
    const capital = buildings.filter((b) => b.regionId === site.capitalRegionId);
    const made: Partial<Record<ResourceId, { now: number; whole: number }>> = {};
    for (const p of capitalProductionRates(site.seed, capital, site.city)) {
      const m = (made[p.resource] ??= { now: 0, whole: 0 });
      m.now += p.ratePerHour;
      m.whole += p.undamagedRate;
    }
    // Damage lowers output but never below a share of what the capital would make whole (rule 3).
    for (const [r, m] of Object.entries(made) as [ResourceId, { now: number; whole: number }][])
      rates[r] += Math.max(m.now, m.whole * DAMAGE.capitalMinShare);
  }

  if (worldSites) {
    const owned = ownedRegions.map((r) => ({ ...r, isCapital: r.id === site?.capitalRegionId }));
    for (const [resource, rate] of Object.entries(sitesRates(owned, worldSites.staffing, worldSites.at))) {
      rates[resource as ResourceId] += rate;
    }
  }

  for (const b of buildings) {
    const region = regionById.get(b.regionId);
    if (!region || !isBuildingId(b.type)) continue;
    const def = BUILDINGS[b.type];
    const inSite = site && b.regionId === site.capitalRegionId && isPlacedType(b.type);
    const made = inSite ? undefined : productionPerHour(b.type, b.level, region);
    if (made) rates[made.resource] += made.ratePerHour;
    populationCap += (def.effects?.populationCapPerLevel ?? 0) * b.level;
    rates.gold += (def.effects?.goldPerLevel ?? 0) * b.level;
    const floor = (def.effects?.storageFloorPerLevel ?? 0) * b.level;
    if (def.effects?.storesResources?.includes('food')) granaryFloor += floor;
    else storehouseFloor += floor;
  }

  const caps = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) caps[r] = capForRate(rates[r], r === 'food' ? granaryFloor : storehouseFloor);
  const net: Record<ResourceId, number> = { ...rates };
  if (upkeep) for (const r of RESOURCE_IDS) net[r] -= upkeep[r];
  return { rates: net, caps, populationCap };
}
