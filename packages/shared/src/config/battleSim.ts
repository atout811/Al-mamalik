/**
 * Shared unit-id & terrain types referenced across march, training, and map configs.
 * Combat Hex (`config/battleSimHex.ts`, `config/v6Units.ts`) is the only combat simulator.
 */
export const SIM_UNITS = ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const;
export type SimBaseUnit = (typeof SIM_UNITS)[number];
export const COMBAT_V2_UNITS = [...SIM_UNITS, 'catapult'] as const;
export type SimV2Unit = (typeof COMBAT_V2_UNITS)[number];
export const ALL_SIM_UNITS = [...SIM_UNITS, 'catapult', 'cavalry'] as const;
export type SimUnit = (typeof ALL_SIM_UNITS)[number];
export type SimAnyUnit = SimUnit;

export type SimTerrain = 'plain' | 'forest' | 'mountain' | 'river';
export type SimSideId = 'attacker' | 'defender';
