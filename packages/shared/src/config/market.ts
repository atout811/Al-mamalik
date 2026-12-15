/**
 * The gold market (owner decision, 2026-12-12): spend gold on food, wood, stone and iron, or sell them for gold,
 * in bundles. The price of a resource rises for every bundle bought today and falls for every bundle sold today;
 * both counters reset at the daily clash (21:00 Africa/Cairo). Rebalanced 2026-12-15: buying tops out at twice the base
 * price and selling never pays less than `sellFloor`. Keep `sellShare` under 1, or buy-then-sell becomes a profit.
 */
export const MARKET_RESOURCES = ['food', 'wood', 'stone', 'iron'] as const;
export type MarketResource = (typeof MARKET_RESOURCES)[number];

export const MARKET = {
  /** Units of the resource in one bundle. */
  bundle: { food: 20, wood: 20, stone: 10, iron: 10 } as Readonly<Record<MarketResource, number>>,
  /** Gold for the first bundle bought today. */
  buyBase: { food: 10, wood: 10, stone: 10, iron: 10 } as Readonly<Record<MarketResource, number>>,
  /** Every further bundle of the same resource bought today costs this much more than the one before. */
  buyGrowth: 1.03,
  /** A bundle never costs more than this many times its base price, however much was bought. */
  buyCap: 2,
  /** The first bundle sold today pays this share of the base buy price. */
  sellShare: 0.7,
  /** Every further bundle of the same resource sold today pays this much of the one before. */
  sellDecay: 0.97,
  /** The least a bundle can pay out, however much was sold. */
  sellFloor: 4,
  /**
   * Buy prices follow the kingdom's size (owner decision, 2026-12-15): regions owned against the average of all
   * kingdoms in the season. At the average the factor is 1; every 100% above moves it up by `slopeAbove` and
   * every 100% below moves it down by `slopeBelow`, within `min`..`max`. `min` is the lowest that still rounds to a
   * first price (7) no lower than the best payout (7); any lower and the smallest kingdom could resell at a profit.
   */
  sizeFactor: { slopeAbove: 0.5, slopeBelow: 0.8, min: 0.65, max: 1.5 },
  /** Most bundles in one command. */
  maxQuantity: 20,
} as const;
