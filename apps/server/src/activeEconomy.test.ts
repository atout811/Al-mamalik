/** Resources that come from playing (ECO-03): the season flag through the real API, the chest, the prices and the raids. */
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ACTIVE_ECONOMY, STOCK_RESOURCES, type SeasonMapView, type StockCost } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { recomputeEconomy } from './services/build.ts';
import { payPrize } from './services/chests.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
let home = '';
let target = '';

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

async function setup(activeEconomy = true): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'active-economy');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: verifier,
    now: () => clock,
    mapSeed: () => 'test-v6-core',
    eras: true,
    activeEconomy,
  });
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
  await post('settings', { days: 21, speed: 1, combatV6: true });
  await post('start');
  kA = ((await getMap(A)).myKingdomId as string) ?? '';
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neutral neighbour');
  home = pair.mine;
  target = pair.other;
}
afterEach(async () => {
  setBattleSeedSource(null);
  await db?.close();
});

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}

const setStock = (k: string, amount: number, cap: number) =>
  db.query(
    `update kingdoms set ${STOCK_RESOURCES.map((r) => `${r}_amount = ${amount}, ${r}_rate_per_hour = 0, ${r}_cap = ${cap}`).join(', ')},
       resources_updated_at = $2 where id = $1`,
    [k, new Date(clock).toISOString()],
  );
const amounts = async (k: string) => {
  const [row] = await db.query<Record<string, number>>(
    `select ${STOCK_RESOURCES.map((r) => `${r}_amount::float8 as ${r}`).join(', ')} from kingdoms where id = $1`,
    [k],
  );
  return row ?? {};
};
const pay = (prize: StockCost, source: string, how?: { chest: boolean }) =>
  db.transaction((tx) => payPrize(tx, kA, prize, source, clock, how));

it('halves what buildings make, costs a third in upkeep, and stores a day of it', async () => {
  const rates = async (active: boolean) => {
    await setup(active);
    const map = await getMap();
    expect(map.season.activeEconomy).toBe(active || undefined);
    await setGarrison(home, {});
    await db.query('delete from garrisons');
    const eco = await db.transaction((tx) => recomputeEconomy(tx, kA, clock));
    await setGarrison(home, { swordsman: 100 });
    const [free] = await db.query<{ food: number }>(
      'select food_rate_per_hour::float8 as food from kingdoms where id = $1',
      [kA],
    );
    await db.transaction((tx) => recomputeEconomy(tx, kA, clock));
    const [fed] = await db.query<{ food: number }>(
      'select food_rate_per_hour::float8 as food from kingdoms where id = $1',
      [kA],
    );
    return { eco, eats: (free?.food ?? 0) - (fed?.food ?? 0) };
  };
  const old = await rates(false);
  await db.close();
  const now = await rates(true);
  expect(now.eco.ratePerHour.food).toBeCloseTo(old.eco.ratePerHour.food * ACTIVE_ECONOMY.production);
  expect(now.eats).toBeCloseTo(old.eats * ACTIVE_ECONOMY.upkeep);
  expect(Math.min(...Object.values(now.eco.cap))).toBe(1500);
});

it('keeps what does not fit in a chest, pays a prize once, and opens as far as there is room', async () => {
  await setup();
  await setStock(kA, 1000, 1500);
  await pay({ food: 800, iron: 200 }, 'camp:1');
  await pay({ food: 800, iron: 200 }, 'camp:1');
  expect(await amounts(kA)).toMatchObject({ food: 1500, iron: 1200, wood: 1000 });
  const [chest] = (await getMap()).chests ?? [];
  expect(chest?.holds).toEqual({ food: 300 });
  expect(chest?.expiresAt).toBe(clock + 24 * HOUR);
  const full = await post(`chests/${chest?.id}/open`);
  expect(full.statusCode).toBe(409);
  expect(full.json().error).toBe('chest_no_room');
  await setStock(kA, 1400, 1500);
  expect((await post(`chests/${chest?.id}/open`)).statusCode).toBe(200);
  expect(await amounts(kA)).toMatchObject({ food: 1500 });
  expect((await getMap()).chests?.[0]?.holds).toEqual({ food: 200 });
  // Nobody opens another player's chest.
  expect((await post(`chests/${chest?.id}/open`, {}, B)).statusCode).toBe(404);
  await setStock(kA, 0, 1500);
  await post(`chests/${chest?.id}/open`);
  expect((await getMap()).chests).toEqual([]);
  expect((await post(`chests/${chest?.id}/open`)).statusCode).toBe(404);
});

it('puts a prize meant for a chest there whole, for a day', async () => {
  await setup();
  await setStock(kA, 0, 1500);
  await pay({ gold: 500 }, 'beast:1', { chest: true });
  expect((await amounts(kA)).gold).toBe(0);
  expect((await getMap()).chests).toHaveLength(1);
  clock += 24 * HOUR;
  expect((await getMap()).chests).toEqual([]);
});

it('pays on top of the stock in every other season', async () => {
  await setup(false);
  await setStock(kA, 1000, 1500);
  await pay({ food: 800 }, 'camp:1');
  expect((await amounts(kA)).food).toBe(1800);
  expect((await getMap()).chests).toBeUndefined();
});

it('opens the third level with the pacts and the fourth with the castle, at their own prices', async () => {
  await setup();
  const level = (n: number) =>
    db.query(
      `insert into kingdom_unit_levels (kingdom_id, unit_type, level, updated_at) values ($1, 'shieldbearer', $2, now())
       on conflict (kingdom_id, unit_type) do update set level = excluded.level`,
      [kA, n],
    );
  const plan = (await getMap()).season.eraPlan;
  if (!plan) throw new Error('no eras');
  await level(2);
  await setStock(kA, 9000, 9000);
  const early = await post('units/upgrade', { unit: 'shieldbearer' });
  expect(early.statusCode).toBe(409);
  clock = plan.warAt;
  await setStock(kA, 9000, 9000);
  expect((await post('units/upgrade', { unit: 'shieldbearer' })).statusCode).toBe(200);
  expect(await amounts(kA)).toMatchObject({ food: 8400, wood: 8700, iron: 8700 });
  await db.query("update unit_upgrades set status = 'done'");
  await level(3);
  expect((await post('units/upgrade', { unit: 'shieldbearer' })).statusCode).toBe(409);
  clock = plan.castleAt;
  await setStock(kA, 9000, 9000);
  expect((await post('units/upgrade', { unit: 'shieldbearer' })).statusCode).toBe(200);
  expect(await amounts(kA)).toMatchObject({ food: 7500, iron: 7600, gold: 7900 });
});

it('loots 15 a soldier, half of an empty land, and 3,000 a day from one kingdom', async () => {
  await setup();
  const plan = (await getMap()).season.eraPlan;
  clock = (plan?.warAt ?? T0) + HOUR;
  await db.query('update regions set owner_kingdom_id = $1, core_of_kingdom_id = null where id = $2', [
    kB,
    target,
  ]);
  await db.query('update regions set core_of_kingdom_id = null');
  const raid = async (soldiers: number, guards: number, stock: number) => {
    await db
      .query('update regions set protected_until = null, contested_until = null')
      .catch(() => undefined);
    await setGarrison(home, { cavalry: soldiers });
    await setGarrison(target, guards ? { archer: guards } : {});
    await setStock(kB, stock, 100_000);
    const sent = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { cavalry: soldiers },
      goal: 'raid',
      raidAction: 'loot',
    });
    expect(sent.statusCode, sent.body).toBe(200);
    clock = (sent.json().army as { arrivesAt: number }).arrivesAt;
    await setStock(kB, stock, 100_000);
    await processDueEvents(db, clock, {});
    const before = new Date(clock).toISOString();
    const [took] = await db.query<{ n: number }>(
      'select coalesce(sum(amount), 0)::int as n from raid_takings where taken_at = $1',
      [before],
    );
    const [b] = await db.query<{ effect: { lootHalf?: string; lootMax?: boolean } }>(
      'select effect from battles where fought_at = $1',
      [before],
    );
    const fought = { at: clock, loot: took?.n ?? 0, half: b?.effect.lootHalf, max: b?.effect.lootMax };
    clock += 3 * HOUR;
    await processDueEvents(db, clock, {});
    return fought;
  };
  const small = await raid(60, 5, 10_000);
  expect(small.loot).toBeGreaterThan(60 * 10);
  expect(small.loot).toBeLessThanOrEqual(60 * 15);
  expect(small.half).toBeUndefined();

  const raids = [small];
  for (let i = 0; i < 5; i++) raids.push(await raid(100, 5, 10_000));
  const day = (at: number) =>
    raids.filter((r) => r.at <= at && r.at > at - 24 * HOUR).reduce((n, r) => n + r.loot, 0);
  for (const r of raids) expect(day(r.at)).toBeLessThanOrEqual(3000);
  expect(Math.max(...raids.map((r) => day(r.at)))).toBeGreaterThan(2900);
  expect(raids.some((r) => r.max)).toBe(true);

  // A day later: a land with nobody in it, then an owner who has not opened the game for a day.
  clock += 30 * HOUR;
  const poor = await raid(100, 5, 1000);
  clock += 30 * HOUR;
  expect(await raid(100, 0, 1000)).toMatchObject({ loot: poor.loot / 2 });
  clock += 30 * HOUR;
  await db.query(
    "update players set app_seen_at = $2::timestamptz - interval '30 hours' where id = (select player_id from kingdoms where id = $1)",
    [kB, new Date(clock).toISOString()],
  );
  expect(await raid(100, 5, 1000)).toMatchObject({ half: 'away', loot: poor.loot / 2 });
  // Both sides are told why on their cards.
  const told = await db.query<{ n: number }>(
    "select count(*)::int as n from inbox_items where data->>'lootHalf' = 'away'",
  );
  expect(told[0]?.n).toBe(2);
});
