/** The war rules of 2026-12-29 through the real API and event handlers. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { trainMs, type InboxView, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { regionTroops } from './services/armyRoster.ts';
import { placeWithCapitalOverflow } from './services/arrivalV6.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const MIN = 60_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string]; // C only fills the room.
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
// A: home, spare. B: cap - inner - front - far - farther. `front` touches both of A's regions.
let home = '';
let spare = '';
let cap = '';
let inner = '';
let front = '';
let far = '';
let farther = '';

const getMap = async (who: string) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = (at: number) => {
  clock = at;
  return processDueEvents(db, clock, {});
};
const inbox = async (who: string) =>
  (
    (await app.inject({ method: 'GET', url: `/rooms/${roomId}/inbox`, headers: as(who) })).json()
      .inbox as InboxView
  ).items;
const troops = (region: string) => regionTroops(db, region) as Promise<Record<string, number>>;
const count = async (region: string) => Object.values(await troops(region)).reduce((n, v) => n + v, 0);
const region = async (who: string, regionId: string) =>
  (await getMap(who)).regions.find((r) => r.id === regionId);
const walking = async () =>
  (
    await db.query<{ from: string; to: string; n: number }>(
      `select a.origin_region_id as from, a.target_region_id as to, sum(u.count)::int as n
       from armies a join army_units u on u.army_id = a.id where a.status = 'moving' group by a.id order by n desc`,
    )
  ).map((m) => [m.from, m.to, m.n]);

async function garrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
const march = (units: Record<string, number>, from = home, target = front) =>
  post('armies', { fromRegionId: from, targetRegionId: target, units, goal: 'occupy' });
async function attack(units: Record<string, number>, from = home) {
  const r = await march(units, from);
  expect(r.statusCode, r.body).toBe(200);
  return r.json().army as { arrivesAt: number };
}
async function barracks(regionId: string) {
  await db.query(
    "update region_slots set building = 'barracks', level = 1 where region_id = $1 and position = 0",
    [regionId],
  );
}

async function start(warRules: boolean) {
  clock = T0;
  setBattleSeedSource(() => 'war-rules');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => clock,
    mapSeed: () => 'war-rules',
    warRules,
  });
  for (const who of [A, B, C]) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: 'لاعب' } });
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
  const started = await post('start');
  expect(started.statusCode, started.body).toBe(200);
  kA = (await getMap(A)).myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
  const capital = async (k: string) =>
    (await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id = $1', [k]))[0]
      ?.id ?? '';
  home = await capital(kA);
  cap = await capital(kB);
  const others = await db.query<{ id: string }>(
    `select id from regions where id <> all($1::uuid[])
     and not exists (select 1 from kingdoms k where k.capital_region_id = regions.id) order by map_x, map_y limit 5`,
    [[home, cap]],
  );
  [spare, inner, front, far, farther] = others.map((r) => r.id) as [string, string, string, string, string];
  // A small map of our own on top of the generated one.
  await db.query("update regions set owner_kingdom_id = null, core_of_kingdom_id = null, terrain = 'plains'");
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [kA, [home, spare]]);
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [
    kB,
    [cap, inner, front, far, farther],
  ]);
  const [season] = await db.query<{ id: string }>("select id from seasons where status = 'active'");
  await db.query('delete from region_adjacency');
  for (const [a, b] of [
    [home, front],
    [spare, front],
    [cap, inner],
    [inner, front],
    [front, far],
    [far, farther],
  ])
    await db.query(
      `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
       values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), false)`,
      [season?.id, a, b],
    );
  await db.query('delete from garrisons');
  await garrison(home, { swordsman: 150 });
  await garrison(spare, { swordsman: 60 });
  await db.query(
    `update kingdoms set ${['food', 'wood', 'stone', 'iron', 'gold']
      .map((r) => `${r}_amount = 100000, ${r}_cap = 200000`)
      .join(', ')} where id = any($1::uuid[])`,
    [[kA, kB]],
  );
}
beforeEach(() => start(true));
afterEach(async () => {
  setBattleSeedSource(null);
  await app?.close();
  await db?.close();
});

it('refuses a second army to the same region until the first battle is over', async () => {
  await garrison(front, { swordsman: 100 });
  const first = await attack({ swordsman: 20 });
  expect((await march({ swordsman: 20 }, spare)).json().error).toBe('army_already_sent');
  // The first one lands on a protected region and waits: it still counts as on the road.
  await db.query('update regions set protected_until = $2 where id = $1', [
    front,
    new Date(first.arrivesAt + 30 * MIN).toISOString(),
  ]);
  await run(first.arrivesAt);
  expect((await march({ swordsman: 20 }, spare)).json().error).toBe('army_already_sent');
  await run(first.arrivesAt + 30 * MIN);
  expect((await march({ swordsman: 20 }, spare)).statusCode).toBe(200);
});

it('returns half the fallen to a defender who held, and tells only that side', async () => {
  await garrison(front, { swordsman: 100 });
  const army = await attack({ swordsman: 60 });
  await run(army.arrivesAt);
  const [battle] = await db.query<{
    result: string;
    log: { result: { defender: { byType: Record<string, { lost: number }> } } };
    effect: { wounded: number };
  }>('select result, log, effect from battles');
  expect(battle?.result).toBe('defender');
  const card = (await inbox(B)).find((i) => i.kind === 'battle');
  const back = battle?.effect.wounded ?? 0;
  expect(back).toBeGreaterThan(0);
  // Fallen = 2 x returned (or one more, rounded down).
  const lost = 100 - (await count(front)) + back;
  expect(Math.floor(lost / 2)).toBe(back);
  expect(card?.data).toMatchObject({ won: true, wounded: back });
  expect((await inbox(A)).find((i) => i.kind === 'battle')?.data).not.toHaveProperty('wounded');
});

it('walks soldiers in from inside when an attack leaves, keeps 50 behind, and obeys the switch', async () => {
  await garrison(front, { swordsman: 20 });
  await garrison(inner, { swordsman: 80, archer: 20 });
  await garrison(cap, { swordsman: 70 });
  await garrison(far, { swordsman: 60 });
  expect((await post(`regions/${front}/refill`, { on: false })).statusCode).toBe(403);
  expect((await post(`regions/${front}/refill`, { on: false }, B)).statusCode).toBe(200);
  expect((await region(B, front))?.refillOff).toBe(true);
  const first = await attack({ swordsman: 10 });
  expect(await walking()).toEqual([]);
  await run(first.arrivesAt);
  expect(await walking()).toEqual([]);

  expect((await post(`regions/${front}/refill`, { on: true }, B)).statusCode).toBe(200);
  clock += 61 * MIN;
  const before = await count(front);
  await attack({ swordsman: 10 }, spare);
  const moves = await walking();
  // Nearest first: `inner` and `far` are one road away, the capital two.
  expect(moves).toEqual(
    expect.arrayContaining([
      [inner, front, 50],
      [far, front, 10],
      [cap, front, Math.min(20, 100 - before - 60)],
    ]),
  );
  expect(await troops(inner)).toEqual({ swordsman: 40, archer: 10 });
  expect(await count(cap)).toBeGreaterThanOrEqual(50);
});

it('refills after a held defence, never from a border region or one under attack', async () => {
  await garrison(front, { swordsman: 100 });
  await garrison(inner, { swordsman: 100 });
  await garrison(far, { swordsman: 100 });
  // `far` now touches A, so it is a border region.
  await db.query(
    `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
     select season_id, least(id, $2::uuid), greatest(id, $2::uuid), false from regions where id = $1`,
    [far, spare],
  );
  const army = await attack({ swordsman: 60 });
  expect(await walking()).toEqual([]);
  await run(army.arrivesAt);
  const held = await count(front);
  expect(held).toBeLessThan(100);
  expect(await walking()).toEqual(100 - held >= 5 ? [[inner, front, Math.min(50, 100 - held)]] : []);
});

it('besieges the regions that lost their road: a card, no soldiers from outside, training twice as slow', async () => {
  await garrison(cap, { swordsman: 100 });
  await garrison(farther, { swordsman: 100 });
  for (const r of [cap, far]) await barracks(r);
  const order = async (regionId: string) => {
    const r = await post('train', { regionId, unit: 'shieldbearer', count: 40 }, B);
    expect(r.statusCode, r.body).toBe(200);
    const [row] = await db.query<{ ms: number }>(
      `select (extract(epoch from completes_at - started_at) * 1000)::float8 as ms from training_queue
       where region_id = $1 and status = 'in_progress'`,
      [regionId],
    );
    return row?.ms ?? 0;
  };
  // Nobody walks in, so the region falls.
  await post(`regions/${front}/refill`, { on: false }, B);
  const army = await attack({ swordsman: 100 });
  await run(army.arrivesAt);
  expect((await region(A, front))?.ownerId).toBe(kA);
  const card = (await inbox(B)).find((i) => i.kind === 'siege');
  expect((card?.data as { cut: readonly string[] }).cut).toHaveLength(2);
  expect((await region(A, front))?.refillOff).toBeUndefined();
  expect((await region(B, far))?.economy?.supplied).toBe(false);
  const move = (from: string, to: string) =>
    post('troops/move', { fromRegionId: from, toRegionId: to, units: { swordsman: 10 } }, B);
  expect((await move(cap, far)).json().error).toBe('no_road');
  expect((await move(farther, far)).statusCode).toBe(200);
  const normal = await order(cap);
  expect(normal).toBe(trainMs('shieldbearer', 40, 1, true) * 196);
  expect(await order(far)).toBe(normal * 2);
});

it('sends soldiers a full region cannot hold to the capital, never into a besieged region', async () => {
  await db.query('update regions set owner_kingdom_id = $2 where id = $1', [front, kA]);
  for (const r of [cap, inner]) await garrison(r, { swordsman: 150 });
  const [season] = await db.query<{ id: string }>("select id from seasons where status = 'active'");
  const place = () =>
    db.transaction((tx) =>
      placeWithCapitalOverflow(tx, season?.id ?? '', kB, [inner], { swordsman: 30 }, clock),
    );
  expect((await place()).left).toEqual({});
  expect([await count(inner), await count(cap), await count(far), await count(farther)]).toEqual([
    150, 180, 0, 0,
  ]);
  // An older season has no siege: any own region with room takes them first.
  await db.query("update seasons set config = config - 'warRules' where id = $1", [season?.id]);
  await place();
  expect(await count(cap)).toBe(180);
  expect((await count(far)) + (await count(farther))).toBe(30);
});

it('takes a whole region of soldiers in one order, and leaves an older season exactly as it was', async () => {
  await barracks(cap);
  const train = (n: number) => post('train', { regionId: cap, unit: 'shieldbearer', count: n }, B);
  const whole = await train(150);
  expect(whole.statusCode, whole.body).toBe(200);
  expect((await train(1)).json().error).toBe('garrison_full');
  expect((await getMap(B)).season.warRules).toBe(true);

  await app.close();
  await db.close();
  await start(false);
  await barracks(cap);
  expect((await getMap(B)).season.warRules).toBeUndefined();
  expect((await train(26)).json().error).toBe('batch_too_big');
  expect((await train(25)).statusCode).toBe(200);
  const [row] = await db.query<{ ms: number }>(
    `select (extract(epoch from completes_at - started_at) * 1000)::float8 as ms from training_queue`,
  );
  expect(row?.ms).toBe(trainMs('shieldbearer', 25, 1, true));
  await garrison(front, { swordsman: 20 });
  await garrison(inner, { swordsman: 100 });
  await attack({ swordsman: 10 });
  expect((await march({ swordsman: 10 }, spare)).statusCode).toBe(200);
  expect(await walking()).toEqual([]);
  expect((await post(`regions/${front}/refill`, { on: false }, B)).statusCode).toBe(409);
});
