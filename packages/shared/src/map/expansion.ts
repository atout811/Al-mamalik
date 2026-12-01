import { BUILDINGS } from '../config/buildings.ts';
import { ADMIN, BANDIT_LOOT } from '../config/expansion.ts';
import { RING_RADIUS, WEDGE_TERRAIN } from '../config/map.ts';
import { RESOURCES, type ResourceCost, type ResourceId } from '../config/resources.ts';
import type { TerrainId } from '../config/terrain.ts';

export function administration(ownedRegions: number) {
  const extra = Math.max(0, ownedRegions - ADMIN.freeRegions);
  return {
    gold: extra * ADMIN.goldPerHourBase + (extra * (extra + 1)) / 2,
    nextGold: ownedRegions < ADMIN.freeRegions ? 0 : ADMIN.goldPerHourBase + extra + 1,
  };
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
