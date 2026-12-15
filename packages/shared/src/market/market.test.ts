import { describe, expect, it } from 'vitest';
import { MARKET, MARKET_RESOURCES } from '../config/market.ts';
import {
  applyToCounters,
  buyPrice,
  emptyCounters,
  marketDayKey,
  marketLines,
  marketSizeFactor,
  planMarketTrade,
  quoteBundles,
  sellPayout,
  type MarketCounters,
} from './market.ts';

const NORMAL = { startsAt: Date.UTC(2026, 11, 1, 12), speed: 1 };
const have = { food: 100, wood: 100, stone: 100, iron: 100, gold: 100 };
const cap = { food: 1000, wood: 1000, stone: 1000, iron: 1000, gold: 1000 };

describe('prices', () => {
  it('buy starts at base and rises 3% per bundle bought today, up to twice the base', () => {
    expect([0, 1, 2, 3].map((n) => buyPrice('food', n))).toEqual([10, 10, 11, 11]);
    expect(buyPrice('iron', 10)).toBe(13);
    expect(buyPrice('iron', 24)).toBe(20);
    expect(buyPrice('iron', 500)).toBe(20);
  });
  it('sell starts at 70% of base and falls 3% per bundle sold, never under the floor', () => {
    expect([0, 3, 10, 20].map((n) => sellPayout('wood', n))).toEqual([7, 6, 5, 4]);
    expect(sellPayout('wood', 100)).toBe(MARKET.sellFloor);
  });
  it('quotes a run of bundles bundle by bundle', () => {
    expect(quoteBundles('buy', 'stone', 2, 3)).toEqual({ prices: [11, 11, 11], total: 33 });
    expect(quoteBundles('sell', 'stone', 0, 2)).toEqual({ prices: [7, 7], total: 14 });
    expect(quoteBundles('buy', 'stone', 0, 20).total).toBe(270);
    expect(quoteBundles('buy', 'stone', 0, 0)).toEqual({ prices: [], total: 0 });
  });
});

describe('kingdom size', () => {
  it('is neutral at the average, dearer above it and cheaper below it, within limits', () => {
    expect(marketSizeFactor(4, 4)).toBe(1);
    expect(marketSizeFactor(6, 4)).toBe(1.25);
    expect(marketSizeFactor(3, 4)).toBe(0.8);
    expect(marketSizeFactor(3, 5.6)).toBe(0.65); // 35% cheaper: the live season the owner set it on
    expect(marketSizeFactor(40, 4)).toBe(MARKET.sizeFactor.max);
    expect(marketSizeFactor(0, 4)).toBe(MARKET.sizeFactor.min);
    expect(marketSizeFactor(0, 0)).toBe(1);
  });
  it('moves buy prices only', () => {
    expect(quoteBundles('buy', 'food', 0, 10, 1.5).total).toBeGreaterThan(
      quoteBundles('buy', 'food', 0, 10).total,
    );
    expect(quoteBundles('buy', 'food', 0, 10, 0.8).total).toBeLessThan(
      quoteBundles('buy', 'food', 0, 10).total,
    );
    expect(quoteBundles('sell', 'food', 0, 10, 1.5)).toEqual(quoteBundles('sell', 'food', 0, 10));
    expect(marketLines(emptyCounters(), 1.5)[0]).toMatchObject({ buyPrice: 15, sellPayout: 7 });
  });
  it('refuses a buy that costs more than the player was shown', () => {
    const t = (maxGold: number) =>
      planMarketTrade({
        side: 'buy',
        resource: 'food',
        quantity: 1,
        counters: emptyCounters(),
        have,
        cap,
        sizeFactor: 1.5,
        maxGold,
      });
    expect(t(10)).toEqual({ ok: false, error: 'price_changed' });
    expect(t(15)).toMatchObject({ ok: true, gold: 15 });
  });
});

describe('no arbitrage', () => {
  it('even the cheapest kingdom never buys below the best payout', () => {
    for (const r of MARKET_RESOURCES)
      expect(buyPrice(r, 0, MARKET.sizeFactor.min)).toBeGreaterThanOrEqual(sellPayout(r, 0));
  });
  it('a sell always pays less than a buy, whatever either counter says', () => {
    for (const r of MARKET_RESOURCES)
      for (let bought = 0; bought < 40; bought++)
        for (let sold = 0; sold < 40; sold++) expect(sellPayout(r, sold)).toBeLessThan(buyPrice(r, bought));
  });
  it('buying k bundles then selling the same units back always loses gold', () => {
    for (const r of MARKET_RESOURCES)
      for (let k = 1; k <= MARKET.maxQuantity; k++) {
        const paid = quoteBundles('buy', r, 0, k).total;
        const back = quoteBundles('sell', r, 0, k).total;
        expect(back).toBeLessThan(paid);
      }
  });
  it('a full planned round trip through the counters loses gold', () => {
    let c: MarketCounters = emptyCounters();
    const rich = { ...have, gold: 500 };
    const buy = planMarketTrade({ side: 'buy', resource: 'iron', quantity: 5, counters: c, have: rich, cap });
    if (!buy.ok) throw new Error('buy refused');
    c = applyToCounters(c, buy);
    const sell = planMarketTrade({
      side: 'sell',
      resource: 'iron',
      quantity: 5,
      counters: c,
      have: rich,
      cap,
    });
    if (!sell.ok) throw new Error('sell refused');
    expect(sell.gold).toBeLessThan(buy.gold);
  });
});

describe('planMarketTrade', () => {
  const base = { counters: emptyCounters(), have, cap };
  it('buys: pays gold, gives units, priced bundle by bundle', () => {
    const p = planMarketTrade({ ...base, side: 'buy', resource: 'food', quantity: 3 });
    expect(p).toMatchObject({ ok: true, gold: 31, units: 60, prices: [10, 10, 11] });
  });
  it('sells: gives units, pays gold', () => {
    const p = planMarketTrade({ ...base, side: 'sell', resource: 'stone', quantity: 2 });
    expect(p).toMatchObject({ ok: true, gold: 14, units: 20 });
  });
  it('counters are separate per resource and per side', () => {
    const c = applyToCounters(
      applyToCounters(base.counters, {
        ok: true,
        side: 'buy',
        resource: 'food',
        quantity: 2,
        gold: 0,
        units: 0,
        prices: [],
      }),
      { ok: true, side: 'sell', resource: 'wood', quantity: 1, gold: 0, units: 0, prices: [] },
    );
    const lines = marketLines(c);
    expect(lines.find((l) => l.resource === 'food')).toMatchObject({ buyPrice: 11, sellPayout: 7 });
    expect(lines.find((l) => l.resource === 'wood')).toMatchObject({ buyPrice: 10, sellPayout: 7 });
    expect(lines.find((l) => l.resource === 'iron')).toMatchObject({ buyPrice: 10, sellPayout: 7 });
  });
  it('refuses instead of clipping', () => {
    const t = (o: object) => planMarketTrade({ ...base, side: 'buy', resource: 'food', quantity: 1, ...o });
    expect(t({ quantity: 0 })).toEqual({ ok: false, error: 'bad_quantity' });
    expect(t({ quantity: 1.5 })).toEqual({ ok: false, error: 'bad_quantity' });
    expect(t({ quantity: MARKET.maxQuantity + 1 })).toEqual({ ok: false, error: 'bad_quantity' });
    expect(t({ have: { ...have, gold: 9 } })).toEqual({ ok: false, error: 'not_enough_gold' });
    expect(t({ have: { ...have, food: 990 } })).toEqual({ ok: false, error: 'resource_full' });
    expect(t({ have: { ...have, food: 980 } }).ok).toBe(true);
    const s = (o: object) => planMarketTrade({ ...base, side: 'sell', resource: 'iron', quantity: 1, ...o });
    expect(s({ have: { ...have, iron: 9 } })).toEqual({ ok: false, error: 'not_enough_resource' });
    expect(s({ have: { ...have, gold: 999 } })).toEqual({ ok: false, error: 'gold_full' });
    expect(s({ have: { ...have, gold: 993 } }).ok).toBe(true);
  });
});

describe('marketDayKey', () => {
  const cairo = (h: number, m = 0, day = 10) => Date.UTC(2026, 11, day, h - 2, m); // December: UTC+2
  it('is one day until 21:00 Cairo, then the next', () => {
    expect(marketDayKey(cairo(9), NORMAL)).toBe('2026-12-10');
    expect(marketDayKey(cairo(20, 59), NORMAL)).toBe('2026-12-10');
    expect(marketDayKey(cairo(21), NORMAL)).toBe('2026-12-11');
    expect(marketDayKey(cairo(23, 59), NORMAL)).toBe('2026-12-11');
    expect(marketDayKey(cairo(0, 30, 11), NORMAL)).toBe('2026-12-11');
    expect(marketDayKey(cairo(20, 59, 11), NORMAL)).toBe('2026-12-11');
  });
  it('follows the accelerated season virtual day', () => {
    const fast = { startsAt: Date.UTC(2026, 11, 1, 10), speed: 24 };
    const a = marketDayKey(fast.startsAt, fast);
    const later = marketDayKey(fast.startsAt + 3_600_000, fast); // one real hour = one game day
    expect(a).not.toBe(later);
  });
});
