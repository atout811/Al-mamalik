/**
 * Capital builder 2.0 (M6 batch B): the placement rules the player designs the city with.
 * Neighbours, roads, drawn walls and moving a building. First-pass numbers; logic lives in
 * `kingdom/capitalCity.ts` and `kingdom/capitalLayout.ts`.
 */
import type { ResourceCost } from './resources.ts';

export const CITY = {
  neighbours: {
    /** Houses within this many empty cells of the market are happy (popularity). */
    marketReachCells: 2,
    /** The castle square counts too (the market is not buildable yet): houses this close to the castle. */
    squareReachCells: 1,
    marketPopularity: 4,
    /** Industry (these buildings) within this many cells of the houses lowers popularity. */
    industryTypes: ['blacksmith', 'barracks', 'quarry', 'mine'],
    industryTouchCells: 1,
    industryPopularity: -3,
    /** However many workshops crowd the houses, the people never lose more than this. */
    industryFloor: -9,
    /** A granary this close to a farm carries its food faster (output multiplier). */
    granaryFarmCells: 2,
    granaryFarmBonus: 1.08,
  },
  roads: {
    /** Per tile. Cheap and instant. */
    costPerTile: { stone: 2 } as ResourceCost,
    /** Most tiles a capital may hold. */
    maxTiles: 150,
    /** A road link makes the carriers' route this much shorter (they walk faster on it). */
    haulDistanceFactor: 0.55,
    /** And a linked building produces this much more. */
    linkedBonus: 1.15,
    /** Most tiles one command may add or remove. */
    maxEdit: 80,
  },
  walls: {
    /** Fortification kinds that close a wall line (the player draws them; see config/fortify). */
    kinds: ['wall_wood', 'wall_stone', 'gate', 'tower'],
  },
  move: {
    /** Moving a building costs this. Instant, but not while it is being built or repaired. */
    cost: { wood: 12, stone: 4 } as ResourceCost,
    /** These can never move. */
    fixed: ['castle'],
  },
  demolish: {
    /** Share of the build and upgrade costs returned as whole resources. */
    refundShare: 0.5,
    /** Food and other goods each keep their own storage. */
    requiredStorage: ['storehouse', 'granary'],
  },
} as const;
