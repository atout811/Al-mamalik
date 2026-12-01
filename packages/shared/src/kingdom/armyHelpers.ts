/** Upkeep and defence helpers that outlived the v1 guidance module (deleted in v2-cleanup). */
import { armyUpkeep } from '../army/training.ts';
import type { UnitCounts } from '../army/march.ts';
import { ARMY_ABROAD_UPKEEP_MULTIPLIER } from '../config/units.ts';
import { DEFENCE_ESTIMATE, FORTS, type FortKind } from '../config/fortify.ts';
import { RESOURCE_IDS, type ResourceAmounts } from '../config/resources.ts';
import { TERRAINS, type TerrainId } from '../config/terrain.ts';
import { fieldFort } from '../siege/regionField.ts';
import type { EconomyRegion } from './economy.ts';

/** True when an army costs the home price: standing in, or marching toward, a region the kingdom owns. */
export function armyAtHome(
  owned: ReadonlySet<string>,
  army: { status: string; regionId: string | null; targetRegionId?: string | null },
): boolean {
  if (army.status === 'stationed') return army.regionId !== null && owned.has(army.regionId);
  return army.targetRegionId != null && owned.has(army.targetRegionId);
}

export function kingdomUpkeep(
  regions: readonly Pick<EconomyRegion, 'id'>[],
  armies: readonly {
    status: string;
    regionId: string | null;
    targetRegionId?: string | null;
    units: UnitCounts;
  }[],
): ResourceAmounts {
  const owned = new Set(regions.map((r) => r.id));
  const upkeep = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 };
  for (const a of armies) {
    const bill = armyUpkeep(a.units, !armyAtHome(owned, a), ARMY_ABROAD_UPKEEP_MULTIPLIER);
    for (const r of RESOURCE_IDS) upkeep[r] += bill[r];
  }
  return upkeep;
}

export function defenceEstimate(input: {
  terrain: TerrainId;
  troops: number;
  fortLevel?: number;
  pieces?: readonly { kind: FortKind; hp?: number }[];
}): number {
  const { terrain, troops, fortLevel = 0 } = input;
  const pieces: readonly { kind: FortKind; hp?: number }[] =
    input.pieces ?? (fortLevel > 0 ? fieldFort(terrain, fortLevel) : []);
  const works = pieces.reduce((total, piece) => {
    const max = FORTS[piece.kind].hp;
    const health = max > 0 ? Math.max(0, Math.min(1, (piece.hp ?? max) / max)) : 1;
    return total + DEFENCE_ESTIMATE[piece.kind] * health;
  }, 0);
  return Math.ceil((troops * TERRAINS[terrain].defenceMultiplier + works) * DEFENCE_ESTIMATE.attackMargin);
}

export function weakestNeighbour<
  R extends { id: string; ownerKingdomId: string | null; banditTroops: number },
>(
  owned: readonly { id: string }[],
  regions: readonly R[],
  edges: readonly { a: string; b: string }[],
): R | null {
  const mine = new Set(owned.map((r) => r.id));
  const adjacent = new Set<string>();
  for (const e of edges) {
    if (mine.has(e.a)) adjacent.add(e.b);
    if (mine.has(e.b)) adjacent.add(e.a);
  }
  return (
    regions
      .filter((r) => !mine.has(r.id) && r.ownerKingdomId === null && r.banditTroops > 0 && adjacent.has(r.id))
      .sort((a, b) => a.banditTroops - b.banditTroops || a.id.localeCompare(b.id))[0] ?? null
  );
}
