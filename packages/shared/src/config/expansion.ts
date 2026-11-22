export const SETTLE = {
  cost: { food: 100, wood: 80 },
  people: 8,
  costGrowthPerRegionOver3: 0.15,
  buildHours: 2,
  refundOnFailShare: 0.5,
} as const;

export const BANDIT_LOOT = {
  home: 60,
  frontier: 120,
  middle: 200,
  inner: 300,
  innerGold: 100,
  ruins: 400,
} as const;

export const ADMIN = { freeRegions: 6, goldPerHourBase: 2, popularityPerExtra: -2 } as const;
