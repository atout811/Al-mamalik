import {
  BUILD_COST_GROWTH,
  BUILD_TIME_GROWTH,
  BUILDINGS,
  PRODUCTION_GROWTH,
  type BuildingId,
  type ProductionRule,
} from '../config/buildings.ts';
import type { ResourceCost, ResourceId } from '../config/resources.ts';
import type { TerrainId } from '../config/terrain.ts';

function assertLevel(id: BuildingId, level: number): void {
  const max = BUILDINGS[id].maxLevel;
  if (!Number.isInteger(level) || level < 1 || level > max) {
    throw new RangeError(`${id}: level must be an integer from 1 to ${max}, got ${level}`);
  }
}

const roundTo5 = (n: number) => Math.round(n / 5) * 5;

/** Resources needed to build (or upgrade to) `level`. */
export function buildCost(id: BuildingId, level: number): ResourceCost {
  assertLevel(id, level);
  const factor = BUILD_COST_GROWTH ** (level - 1);
  const cost: Partial<Record<ResourceId, number>> = {};
  for (const [res, amount] of Object.entries(BUILDINGS[id].baseCost) as [ResourceId, number][]) {
    cost[res] = roundTo5(amount * factor);
  }
  return cost;
}

/** Seconds needed to build (or upgrade to) `level`, before any bonuses. */
export function buildSeconds(id: BuildingId, level: number): number {
  assertLevel(id, level);
  return Math.round(BUILDINGS[id].baseBuildSeconds * BUILD_TIME_GROWTH ** (level - 1));
}

export interface RegionSite {
  readonly terrain: TerrainId;
  readonly hasIron: boolean;
}

/** The production rule a building uses on this site, or undefined if it produces nothing there. */
export function productionRuleFor(id: BuildingId, site: RegionSite): ProductionRule | undefined {
  return BUILDINGS[id].production?.find(
    (rule) => rule.terrain === site.terrain && (!rule.requiresIron || site.hasIron),
  );
}

/** What a production building at `level` yields per hour on this site. */
export function productionPerHour(
  id: BuildingId,
  level: number,
  site: RegionSite,
): { resource: ResourceId; ratePerHour: number } | undefined {
  assertLevel(id, level);
  const rule = productionRuleFor(id, site);
  if (!rule) return undefined;
  return {
    resource: rule.resource,
    ratePerHour: rule.ratePerHourAtLevel1 * PRODUCTION_GROWTH ** (level - 1),
  };
}
