/**
 * The gold market (owner decision, 2026-12-12): spend gold on food, wood, stone and iron, or sell them for gold,
 * in bundles. The price of a resource rises for every bundle bought today and falls for every bundle sold today;
 * both counters reset at the daily clash (21:00 Africa/Cairo). All numbers are first-pass balance values.
 */
export const MARKET_RESOURCES = ['food', 'wood', 'stone', 'iron'] as const;
export type MarketResource = (typeof MARKET_RESOURCES)[number];

export const MARKET = {
  /** Units of the resource in one bundle. */
  bundle: { food: 20, wood: 20, stone: 10, iron: 10 } as Readonly<Record<MarketResource, number>>,
  /** Gold for the first bundle bought today. */
  buyBase: { food: 10, wood: 10, stone: 10, iron: 10 } as Readonly<Record<MarketResource, number>>,
  /** Every further bundle of the same resource bought today costs this much more than the one before. */
  buyGrowth: 1.15,
  /** The first bundle sold today pays this share of the base buy price. */
  sellShare: 0.4,
  /** Every further bundle of the same resource sold today pays this much of the one before. */
  sellDecay: 0.85,
  /** The least a bundle can pay out, however much was sold. */
  sellFloor: 1,
  /** Most bundles in one command. */
  maxQuantity: 20,
} as const;
