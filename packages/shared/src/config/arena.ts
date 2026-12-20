/**
 * Map terrain → Hex battle terrain mapping (4 battle terrains: plain, forest, mountain, river).
 */
import type { V6xTerrain } from './battleSimHex.ts';
import type { SimTerrain } from './battleSim.ts';
import type { TerrainId } from './terrain.ts';

export const V6_BATTLE_TERRAIN: Readonly<Record<TerrainId, V6xTerrain>> = {
  plains: 'plain',
  forest: 'forest',
  mountain: 'mountain',
  river: 'river',
  gold_mine: 'mountain',
  pasture: 'plain',
  ruins: 'plain',
  great_citadel: 'plain',
};

/** Unknown or missing terrain falls back to the plain (no modifier). */
export const v6BattleTerrain = (terrain: string | null | undefined): V6xTerrain =>
  (terrain && (V6_BATTLE_TERRAIN as Record<string, V6xTerrain>)[terrain]) || 'plain';

export const SIM_TERRAINS: readonly SimTerrain[] = ['plain', 'forest', 'river', 'mountain'];
export const DUMMY_IDS = ['horde', 'archers', 'balanced', 'fenced', 'walled'] as const;
export type DummyId = (typeof DUMMY_IDS)[number];
