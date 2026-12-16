import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { MARKET, type KingdomEconomyView, type MarketView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

// 2026-12-01 12:00 UTC = 14:00 Cairo, comfortably before that day's 21:00 clash.
const T0 = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-8' });
  for (const [who, name] of [
    [A, 'كريم'],
    [B, 'منى'],
    [C, 'سيف'],
  ] as const) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'الشلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
});
afterEach(() => db.close());

const trade = (body: object, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/market/trade`, headers: as(who), payload: body });
const quote = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/market`, headers: as(who) })).json() as {
    market: MarketView;
    economy: KingdomEconomyView;
  };
const line = (m: MarketView, r: string) => {
  const l = m.lines.find((x) => x.resource === r);
  if (!l) throw new Error(`no line ${r}`);
  return l;
};
/** Sets stock amounts directly, as of the test clock (the stand-in for earlier production). */
const setStock = (who: string, sets: Record<string, number>) =>
  db.query(
    `update kingdoms set ${Object.keys(sets)
      .map((r, i) => `${r}_amount = $${i + 3}`)
      .join(', ')}, resources_updated_at = $2 where player_id = $1`,
    [who, new Date(clock).toISOString(), ...Object.values(sets)],
  );

describe('gold market', () => {
  it('quotes base prices on day one', async () => {
    const { market } = await quote();
    expect(market.maxQuantity).toBe(MARKET.maxQuantity);
    expect(market.lines.map((l) => [l.resource, l.bundle, l.buyPrice, l.sellPayout])).toEqual([
      ['food', 20, 10, 7],
      ['wood', 20, 10, 7],
      ['stone', 10, 10, 7],
      ['iron', 10, 10, 7],
    ]);
    expect(market.resetsAt).toBe(Date.UTC(2026, 11, 1, 19)); // 21:00 Cairo
  });

  it('buys bundles: pays rising prices, delivers instantly, raises the next price', async () => {
    await setStock(A, { gold: 500, iron: 0 });
    const res = await trade({ resource: 'iron', side: 'buy', quantity: 3 });
    expect(res.statusCode).toBe(200);
    const { market, economy } = res.json() as { market: MarketView; economy: KingdomEconomyView };
    expect(economy.stock.gold.amount).toBe(500 - (10 + 10 + 11));
    expect(economy.stock.iron.amount).toBe(30);
    expect(line(market, 'iron')).toMatchObject({ bought: 3, buyPrice: 11, sellPayout: 7 });
    expect(line(market, 'food')).toMatchObject({ buyPrice: 10, bought: 0 });
  });

  it('sells bundles: falling payouts, separate counters, and a buy-back never profits', async () => {
    await setStock(A, { gold: 100, wood: 200 });
    const sold = (await trade({ resource: 'wood', side: 'sell', quantity: 2 })).json() as {
      market: MarketView;
      economy: KingdomEconomyView;
    };
    expect(sold.economy.stock.gold.amount).toBe(114);
    expect(sold.economy.stock.wood.amount).toBe(160);
    expect(line(sold.market, 'wood')).toMatchObject({ sold: 2, sellPayout: 7, buyPrice: 10, bought: 0 });
    const bought = (await trade({ resource: 'wood', side: 'buy', quantity: 2 })).json() as {
      economy: KingdomEconomyView;
    };
    expect(bought.economy.stock.wood.amount).toBe(200);
    expect(bought.economy.stock.gold.amount).toBeLessThan(100);
  });

  it('refuses without clipping: gold, stock, caps, quantity', async () => {
    await setStock(A, { gold: 5 });
    const poor = await trade({ resource: 'food', side: 'buy', quantity: 1 });
    expect(poor.statusCode).toBe(409);
    expect(poor.json().error).toBe('market_not_enough_gold');

    await setStock(A, { iron: 0 });
    const none = await trade({ resource: 'iron', side: 'sell', quantity: 1 });
    expect(none.json().error).toBe('market_not_enough_resource');

    const { economy } = await quote();
    await setStock(A, { stone: economy.stock.stone.cap - 5, gold: 500 });
    const full = await trade({ resource: 'stone', side: 'buy', quantity: 1 });
    expect(full.json().error).toBe('market_resource_full');
    expect(line((await quote()).market, 'stone').bought).toBe(0);

    await setStock(A, { gold: economy.stock.gold.cap - 1, wood: 500 });
    const goldFull = await trade({ resource: 'wood', side: 'sell', quantity: 1 });
    expect(goldFull.json().error).toBe('market_gold_full');

    for (const quantity of [0, 21, 1.5]) {
      const bad = await trade({ resource: 'food', side: 'buy', quantity });
      expect(bad.statusCode).toBe(400);
    }
    expect((await trade({ resource: 'gold', side: 'buy', quantity: 1 })).statusCode).toBe(400);
  });

  it('prices reset at the 21:00 Cairo clash, to the millisecond', async () => {
    await setStock(A, { gold: 500, food: 0 });
    await trade({ resource: 'food', side: 'buy', quantity: 2 });
    clock = Date.UTC(2026, 11, 1, 19) - 1; // 20:59:59.999 Cairo
    expect(line((await quote()).market, 'food').buyPrice).toBe(11);
    clock = Date.UTC(2026, 11, 1, 19); // 21:00 Cairo
    expect(line((await quote()).market, 'food')).toMatchObject({ buyPrice: 10, bought: 0 });
    const after = await trade({ resource: 'food', side: 'buy', quantity: 1 });
    expect(after.statusCode).toBe(200);
    expect(line(after.json().market, 'food')).toMatchObject({ bought: 1, buyPrice: 10 });
    clock += 24 * HOUR - 1;
    expect(line((await quote()).market, 'food').bought).toBe(1);
  });

  it('counters are per kingdom; members only; signed in only', async () => {
    await setStock(A, { gold: 500, food: 0 });
    await trade({ resource: 'food', side: 'buy', quantity: 4 });
    expect(line((await quote(B)).market, 'food').bought).toBe(0);
    const stranger = id(9);
    await db.addAuthUser(stranger);
    expect((await trade({ resource: 'food', side: 'buy', quantity: 1 }, stranger)).statusCode).toBe(404);
    const anon = await app.inject({ method: 'POST', url: `/rooms/${roomId}/market/trade`, payload: {} });
    expect(anon.statusCode).toBe(401);
  });

  it('buy prices follow kingdom size; a buy above the shown price is refused', async () => {
    const owned = async (who: string) =>
      Number(
        (
          await db.query<{ n: number }>(
            'select count(*)::int as n from regions r join kingdoms k on k.id = r.owner_kingdom_id where k.player_id = $1',
            [who],
          )
        )[0]?.n,
      );
    const start = await owned(A);
    expect((await quote(A)).market.sizeFactor).toBe(1);
    // A takes as many free regions again as everyone started with: 2x its start, average 4/3 of it.
    await db.query(
      `update regions set owner_kingdom_id = (select id from kingdoms where player_id = $1)
       where id in (select id from regions where owner_kingdom_id is null order by id limit $2)`,
      [A, start],
    );
    const [big, small] = [(await quote(A)).market, (await quote(B)).market];
    expect(big.sizeFactor).toBeCloseTo(1.25);
    expect(small.sizeFactor).toBeCloseTo(0.8);
    expect(line(big, 'food')).toMatchObject({ buyPrice: 13, sellPayout: 7 });
    expect(line(small, 'food')).toMatchObject({ buyPrice: 8, sellPayout: 7 });

    await setStock(A, { gold: 500, food: 0 });
    const stale = await trade({ resource: 'food', side: 'buy', quantity: 1, maxGold: 10 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe('market_price_changed');
    const ok = await trade({ resource: 'food', side: 'buy', quantity: 1, maxGold: 13 });
    expect((ok.json() as { economy: KingdomEconomyView }).economy.stock.gold.amount).toBe(487);
  });

  it('refuses once the season is over', async () => {
    clock = T0 + 40 * 24 * HOUR;
    const res = await trade({ resource: 'food', side: 'buy', quantity: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('season_over');
  });
});
