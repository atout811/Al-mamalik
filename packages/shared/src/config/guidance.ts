import type { ResourceCost } from './resources.ts';

export const QUEST_IDS = ['farm', 'spearmen', 'land'] as const;
export type QuestId = (typeof QUEST_IDS)[number];

export const FIRST_TRAINING = { unit: 'spearman', count: 10 } as const;
export const QUEST_REWARDS: Readonly<Record<QuestId, ResourceCost>> = {
  farm: { wood: 60 },
  spearmen: { food: 50 },
  land: { gold: 50 },
};

/** Presentation estimates in troop equivalents. These weights never affect combat. */
export const DEFENCE_ESTIMATE = {
  attackMargin: 1.25,
  wall_wood: 3,
  wall_stone: 7,
  gate: 4,
  tower: 12,
  moat: 2,
  spikes: 2,
  oil: 3,
} as const;

export const RECENT_RESULTS_LIMIT = 20;
