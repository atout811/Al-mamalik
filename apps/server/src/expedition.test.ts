/** The expedition (ECO-03) through the real API: who leaves, what it costs, their places, and the chest they bring. */
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { EXPEDITION, STOCK_RESOURCES, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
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

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

async function setup(activeEconomy = true): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'expedition');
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
}
afterEach(async () => {
  setBattleSeedSource(null);
  await db?.close();
});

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

let capital = '';
const ready = async (units: Record<string, number> = { shieldbearer: 50, archer: 30 }) => {
  await setup();
  await setStock(kA, 1000, 5000);
  capital = (await getMap()).kingdoms.find((k) => k.id === kA)?.capitalRegionId as string;
  await garrison(units);
};
const garrison = async (units: Record<string, number>) => {
  await db.query('delete from garrisons where region_id = $1', [capital]);
  for (const [unit, n] of Object.entries(units))
    await db.query(
      'insert into garrisons (region_id, unit_type, count, updated_at) values ($1, $2, $3, $4)',
      [capital, unit, n, new Date(clock).toISOString()],
    );
};
const soldiers = async () =>
  Object.fromEntries(
    (
      await db.query<{ unit_type: string; count: number }>(
        'select unit_type, count from garrisons where region_id = $1 and count > 0',
        [capital],
      )
    ).map((r) => [r.unit_type, r.count]),
  );
const send = (road: string, who = A) => post('expedition', { regionId: capital, road }, who);

it('is not in any other season', async () => {
  await setup(false);
  expect((await getMap()).expedition).toBeUndefined();
  capital = (await getMap()).kingdoms.find((k) => k.id === kA)?.capitalRegionId as string;
  expect((await send('safe')).json().error).toBe('not_active_economy');
});

it('forty leave and eat on the way, all come back, and the chest is paid once', async () => {
  await ready();
  const fed = (await getMap()).economy?.upkeep.food;
  const res = await send('safe');
  expect(res.statusCode, res.body).toBe(200);
  expect(await soldiers()).toEqual({ shieldbearer: 25, archer: 15 });
  const have = await amounts(kA);
  expect([have.food, have.gold, have.wood]).toEqual([700, 900, 1000]);
  const map = await getMap();
  expect(map.economy?.upkeep.food).toBeCloseTo(fed ?? 0, 5);
  expect(map.economy?.reserved).toEqual({ [capital]: 40 });
  expect(map.expedition?.away).toMatchObject({ road: 'safe', regionId: capital, backAt: T0 + 8 * HOUR });
  // What they will find is nobody's to know yet.
  expect(JSON.stringify(map.expedition)).not.toMatch(/plain|good|treasure/);
  expect((await send('safe')).json().error).toBe('expedition_wait');

  clock = T0 + 8 * HOUR;
  await processDueEvents(db, clock, {});
  await processDueEvents(db, clock, {});
  expect(await soldiers()).toEqual({ shieldbearer: 50, archer: 30 });
  const after = await getMap();
  expect(after.economy?.reserved).toBeUndefined();
  expect(after.expedition).toMatchObject({
    away: null,
    last: { road: 'safe', died: 0 },
    nextAt: T0 + 24 * HOUR,
  });
  const find = after.expedition?.last?.find ?? 'plain';
  expect(after.chests).toHaveLength(1);
  expect(after.chests?.[0]).toMatchObject({
    from: 'expedition',
    holds: { iron: (500 * EXPEDITION.roads.safe.finds[find].pays) / 5 },
  });
  clock = T0 + 24 * HOUR;
  expect((await getMap()).expedition?.nextAt).toBeNull();
});

it('by the other road nine of sixty do not come back', async () => {
  await ready();
  expect((await send('risky')).statusCode).toBe(200);
  clock = T0 + 8 * HOUR;
  await processDueEvents(db, clock, {});
  const left = Object.values(await soldiers()).reduce((n, x) => n + x, 0);
  expect(left).toBe(80 - 9);
  expect((await getMap()).expedition?.last?.died).toBe(9);
});

it('nobody else gets their places', async () => {
  await ready({ shieldbearer: 150 });
  await db.query(
    "update region_slots set building = 'barracks', level = 1 where region_id = $1 and position = 1",
    [capital],
  );
  expect((await send('risky')).statusCode).toBe(200);
  const res = await post('train', { regionId: capital, unit: 'shieldbearer', count: 5 });
  expect(res.json().error).toBe('garrison_full');
});

it('refuses too few soldiers, too little food, a land that is not his, and one he knows is under attack', async () => {
  await ready({ shieldbearer: 39 });
  expect((await send('safe')).json().error).toBe('not_enough_troops');
  await garrison({ shieldbearer: 60 });
  await setStock(kA, 200, 5000);
  expect((await send('safe')).json().error).toBe('not_enough_resources');
  await setStock(kA, 1000, 5000);
  expect((await send('safe', B)).statusCode).toBe(404);
  const kB = (await getMap(B)).myKingdomId;
  const march = (warned: boolean) =>
    db.query(
      `insert into armies (season_id, kingdom_id, status, goal, origin_region_id, target_region_id, path, departs_at, arrives_at, warned_at)
       select season_id, id, 'marching', 'occupy', capital_region_id, $2::uuid, jsonb_build_array(capital_region_id, $2::uuid), $3, $4, $5
       from kingdoms where id = $1`,
      [
        kB,
        capital,
        new Date(clock).toISOString(),
        new Date(clock + HOUR).toISOString(),
        warned ? new Date(clock).toISOString() : null,
      ],
    );
  await march(true);
  expect((await send('safe')).json().error).toBe('expedition_attacked');
  expect(await soldiers()).toEqual({ shieldbearer: 60 });
  // One he was not told of is not given away.
  await db.query('update armies set warned_at = null');
  expect((await send('safe')).statusCode).toBe(200);
});

it('when their land is lost they come back to the capital', async () => {
  await ready();
  const land = (await getMap()).regions.find((r) => r.ownerId === null && !r.isCapital)?.id as string;
  await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kA, land]);
  await db.query('delete from garrisons where region_id = $1', [land]);
  await db.query('update garrisons set region_id = $1 where region_id = $2', [land, capital]);
  expect((await post('expedition', { regionId: land, road: 'safe' })).statusCode).toBe(200);
  const kB = (await getMap(B)).myKingdomId;
  await db.query('delete from garrisons where region_id = $1', [land]);
  await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, land]);
  clock = T0 + 8 * HOUR;
  await processDueEvents(db, clock, {});
  expect(await soldiers()).toMatchObject({ shieldbearer: 25, archer: 15 });
});
