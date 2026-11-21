import {
  BUILDING_IDS,
  BUILDINGS,
  BUILD_QUEUE_LENGTH,
  BUILD_SLOTS,
  type BuildingId,
} from '../config/buildings.ts';
import {
  RESOURCE_IDS,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
} from '../config/resources.ts';
import type { TerrainId } from '../config/terrain.ts';
import { buildCost, buildSeconds, productionRuleFor } from './levels.ts';

/** Latest milestone whose buildings players can build right now. */
export const ACTIVE_MILESTONE = 1;

export const isBuildingId = (s: string): s is BuildingId => (BUILDING_IDS as readonly string[]).includes(s);

export interface PlanRegion {
  readonly id: string;
  readonly terrain: TerrainId;
  readonly hasIron: boolean;
  readonly isCapital: boolean;
}

export interface PlanInput {
  /** Multiplies the build time: 0.75 for the bottom group (GDD catch-up). Default 1. */
  readonly timeFactor?: number;
  readonly type: string;
  readonly region: PlanRegion;
  /** Finished buildings of the whole kingdom. */
  readonly buildings: readonly { readonly regionId: string; readonly type: string; readonly level: number }[];
  /** Entries still running or waiting. */
  readonly queue: readonly {
    readonly regionId: string;
    readonly type: string;
    readonly status: 'queued' | 'in_progress';
  }[];
}

export type PlanError =
  | 'building_unavailable'
  | 'wrong_location'
  | 'no_production_here'
  | 'already_building'
  | 'max_level'
  | 'castle_level_too_low'
  | 'queue_full';

export type BuildPlan =
  | {
      readonly ok: true;
      readonly type: BuildingId;
      readonly targetLevel: number;
      readonly cost: ResourceCost;
      readonly seconds: number;
      readonly startsNow: boolean;
    }
  | { readonly ok: false; readonly error: PlanError };

export const castleLevel = (buildings: PlanInput['buildings']): number =>
  buildings.find((b) => b.type === 'castle')?.level ?? 0;

/** Checks everything about a build command except what the player can afford. Pure. */
export function planBuild(input: PlanInput): BuildPlan {
  const { type, region } = input;
  if (!isBuildingId(type) || BUILDINGS[type].milestone > ACTIVE_MILESTONE) {
    return { ok: false, error: 'building_unavailable' };
  }
  const def = BUILDINGS[type];
  if ((def.location === 'capital' && !region.isCapital) || (def.location === 'region' && region.isCapital)) {
    return { ok: false, error: 'wrong_location' };
  }
  // In the capital, deposits and placement decide what a production building makes (capitalSite.ts).
  if (def.production && !region.isCapital && !productionRuleFor(type, region))
    return { ok: false, error: 'no_production_here' };

  if (input.queue.some((q) => q.regionId === region.id && q.type === type)) {
    return { ok: false, error: 'already_building' };
  }
  const current = input.buildings.find((b) => b.regionId === region.id && b.type === type)?.level ?? 0;
  const targetLevel = current + 1;
  if (targetLevel > def.maxLevel) return { ok: false, error: 'max_level' };
  if (def.cappedByCastle && targetLevel > castleLevel(input.buildings)) {
    return { ok: false, error: 'castle_level_too_low' };
  }

  const running = input.queue.filter((q) => q.status === 'in_progress').length;
  const waiting = input.queue.length - running;
  const startsNow = running < BUILD_SLOTS;
  if (!startsNow && waiting >= BUILD_QUEUE_LENGTH) return { ok: false, error: 'queue_full' };

  return {
    ok: true,
    type,
    targetLevel,
    cost: buildCost(type, targetLevel),
    seconds: Math.max(1, Math.round(buildSeconds(type, targetLevel) * (input.timeFactor ?? 1))),
    startsNow,
  };
}

/** Resources missing for `cost`, or an empty list when affordable. */
export function shortfall(have: ResourceAmounts, cost: ResourceCost): ResourceId[] {
  return RESOURCE_IDS.filter((r) => (cost[r] ?? 0) > have[r]);
}
