/** Unit ids of seasons older than the current roster (`config/v6Units.ts`), kept for their stored armies and replays. */
export const SIM_UNITS = ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const;
export const ALL_SIM_UNITS = [...SIM_UNITS, 'catapult', 'cavalry'] as const;
export type SimUnit = (typeof ALL_SIM_UNITS)[number];

export type SimTerrain = 'plain' | 'forest' | 'mountain' | 'river';
export type SimSideId = 'attacker' | 'defender';
