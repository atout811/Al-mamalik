/**
 * The gold market's rules (pure): bundle prices by today's counters, one trade's result, and the market day.
 * The server persists the counters and the stockpile; nothing here touches I/O or randomness.
 */
import { MARKET, MARKET_RESOURCES, type MarketResource } from '../config/market.ts';
import type { StockAmounts } from '../config/economy.ts';
import { clashDayKey, nextClashAt, type ClashClock } from '../time/clash.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';

export type MarketSide = 'buy' | 'sell';
export type MarketCounters = Readonly<Record<MarketResource, { bought: number; sold: number }>>;
export type MarketRefusal =
  | 'bad_quantity'
  | 'not_enough_gold'
  | 'not_enough_resource'
  | 'resource_full'
  | 'gold_full'
  | 'price_changed';

export const isMarketResource = (x: string): x is MarketResource =>
  (MARKET_RESOURCES as readonly string[]).includes(x);

export const emptyCounters = (): MarketCounters =>
  Object.fromEntries(MARKET_RESOURCES.map((r) => [r, { bought: 0, sold: 0 }])) as MarketCounters;

/** The market day a moment belongs to, named by the date of the clash that ends it (resets at 21:00 Cairo). */
export function marketDayKey(at: UtcMillis, clock: ClashClock): string {
  return clashDayKey(nextClashAt(at, clock), clock);
}

/**
 * What a kingdom's size does to its buy prices: above 1 for a kingdom with more regions than the season's average,
 * below 1 for a smaller one, so whoever fell behind can afford to come back.
 */
export function marketSizeFactor(regions: number, averageRegions: number): number {
  if (averageRegions <= 0) return 1;
  const { slopeAbove, slopeBelow, min, max } = MARKET.sizeFactor;
  const gap = regions / averageRegions - 1;
  return Math.min(max, Math.max(min, 1 + gap * (gap > 0 ? slopeAbove : slopeBelow)));
}

/** Gold for the bundle bought after `alreadyBought` others today, for a kingdom with this size factor. */
export function buyPrice(resource: MarketResource, alreadyBought: number, sizeFactor = 1): number {
  const growth = Math.min(MARKET.buyCap, MARKET.buyGrowth ** Math.max(0, alreadyBought));
  return Math.round(MARKET.buyBase[resource] * growth * sizeFactor);
}

/** Gold paid for the bundle sold after `alreadySold` others today. */
export function sellPayout(resource: MarketResource, alreadySold: number): number {
  const base = MARKET.buyBase[resource] * MARKET.sellShare;
  return Math.max(MARKET.sellFloor, Math.round(base * MARKET.sellDecay ** Math.max(0, alreadySold)));
}

/** Price of each of the next `quantity` bundles, in order, and their sum. */
/** In a faster season both counters move prices `pace` times slower, because income is `pace` times higher. */
export function quoteBundles(
  side: MarketSide,
  resource: MarketResource,
  alreadyTraded: number,
  quantity: number,
  sizeFactor = 1,
  pace = 1,
): { prices: number[]; total: number } {
  const prices = Array.from({ length: Math.max(0, quantity) }, (_, i) =>
    side === 'buy'
      ? buyPrice(resource, (alreadyTraded + i) / pace, sizeFactor)
      : sellPayout(resource, (alreadyTraded + i) / pace),
  );
  return { prices, total: prices.reduce((a, b) => a + b, 0) };
}

export type MarketPlan =
  | {
      ok: true;
      side: MarketSide;
      resource: MarketResource;
      quantity: number;
      /** Gold paid (buy) or received (sell). */
      gold: number;
      /** Units of the resource received (buy) or given (sell). */
      units: number;
      prices: number[];
    }
  | { ok: false; error: MarketRefusal };

export interface MarketPlanInput {
  side: MarketSide;
  resource: MarketResource;
  quantity: number;
  counters: MarketCounters;
  /** Stock now (settled to the moment of the trade). */
  have: StockAmounts;
  cap: StockAmounts;
  /** `marketSizeFactor` of the kingdom; only buying uses it. */
  sizeFactor?: number;
  /** The season's pace (`marketPace`). */
  pace?: number;
  /** The total the player was shown. A buy that now costs more is refused instead of overcharging. */
  maxGold?: number;
}

/** Validates one trade against today's counters, the stock now and the caps. Never clips: it refuses. */
export function planMarketTrade(input: MarketPlanInput): MarketPlan {
  const { side, resource, quantity, counters, have, cap } = input;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MARKET.maxQuantity)
    return { ok: false, error: 'bad_quantity' };
  const c = counters[resource];
  const { prices, total } = quoteBundles(
    side,
    resource,
    side === 'buy' ? c.bought : c.sold,
    quantity,
    input.sizeFactor,
    input.pace,
  );
  const units = MARKET.bundle[resource] * quantity;
  if (side === 'buy') {
    if (input.maxGold !== undefined && total > input.maxGold) return { ok: false, error: 'price_changed' };
    if (have.gold + 1e-9 < total) return { ok: false, error: 'not_enough_gold' };
    if (have[resource] + units > cap[resource] + 1e-9) return { ok: false, error: 'resource_full' };
  } else {
    if (have[resource] + 1e-9 < units) return { ok: false, error: 'not_enough_resource' };
    if (have.gold + total > cap.gold + 1e-9) return { ok: false, error: 'gold_full' };
  }
  return { ok: true, side, resource, quantity, gold: total, units, prices };
}

/** Counters after a planned trade. */
export function applyToCounters(
  counters: MarketCounters,
  plan: Extract<MarketPlan, { ok: true }>,
): MarketCounters {
  const c = counters[plan.resource];
  return {
    ...counters,
    [plan.resource]:
      plan.side === 'buy'
        ? { bought: c.bought + plan.quantity, sold: c.sold }
        : { bought: c.bought, sold: c.sold + plan.quantity },
  };
}

/** What the market answers for one resource: the next bundle's prices and the bundle size. */
export interface MarketLine {
  resource: MarketResource;
  bundle: number;
  buyPrice: number;
  sellPayout: number;
  bought: number;
  sold: number;
}

export interface MarketView {
  /** Name of the market day (the date of the clash that closes it). */
  day: string;
  /** When prices reset. */
  resetsAt: UtcMillis;
  maxQuantity: number;
  /** What the kingdom's size does to its buy prices now (1 = average size). */
  sizeFactor: number;
  /** How much slower today's trades move the prices (`quoteBundles`). Absent = 1. */
  pace?: number;
  lines: MarketLine[];
}

export function marketLines(counters: MarketCounters, sizeFactor = 1, pace = 1): MarketLine[] {
  return MARKET_RESOURCES.map((resource) => ({
    resource,
    bundle: MARKET.bundle[resource],
    buyPrice: buyPrice(resource, counters[resource].bought / pace, sizeFactor),
    sellPayout: sellPayout(resource, counters[resource].sold / pace),
    bought: counters[resource].bought,
    sold: counters[resource].sold,
  }));
}

export const MARKET_REFUSAL_AR: Readonly<Record<MarketRefusal, string>> = {
  bad_quantity: 'الكمية مش مظبوطة.',
  not_enough_gold: 'الدهب مش كفاية.',
  not_enough_resource: 'مفيش كفاية في المخزن.',
  resource_full: 'المخزن مش هيشيل الكمية دي.',
  price_changed: 'السعر اتغيّر. شوف السعر الجديد وجرّب تاني.',
  gold_full: 'خزنة الدهب مش هتشيل الكمية دي.',
};
