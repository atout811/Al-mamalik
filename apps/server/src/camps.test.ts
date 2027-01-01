/** The camps (ECO-03) through the real API: the tries they cost, the fight played again, and what it pays. */
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  STOCK_RESOURCES,
  campResult,
  den,
  shareOf,
  type CampEnd,
  type CampOpening,
  type SeasonMapView,
} from '@mamalik/shared';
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

const ARMY = den.share(den.SQUADS, 100);
const camps = async (who = A) => {
  const c = (await getMap(who)).camps;
  if (!c) throw new Error('no camps');
  return c;
};
const enter = async (slot: number) => {
  const camp = (await camps()).camps[slot];
  return post('camps/start', { slot, goal: camp?.goal, army: ARMY });
};
const open = async (slot: number): Promise<CampOpening> => {
  const res = await enter(slot);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
/** Played by a good hand; `sleeper` sends whoever never lifts a shield. */
const played = (o: CampOpening, hand: den.Hand = den.HANDS.good) =>
  den.lead(o.setup, o.seed, hand, den.reads).orders;
const setTries = (n: number) =>
  db.query(
    `insert into kingdom_tries (kingdom_id, amount, counted_at) values ($1, $2, $3)
     on conflict (kingdom_id) do update set amount = excluded.amount, counted_at = excluded.counted_at`,
    [kA, n, new Date(clock).toISOString()],
  );
/** Goes in until he wins: the same camp waits after a fight that was lost. */
async function win(slot: number): Promise<{ o: CampOpening; end: CampEnd }> {
  for (let i = 0; i < 12; i++) {
    await setTries(12);
    const o = await open(slot);
    const res = await post('camps/finish', { fightId: o.fightId, orders: played(o) });
    expect(res.statusCode, res.body).toBe(200);
    if (res.json().won) return { o, end: res.json() };
  }
  throw new Error('never won');
}

it('has no camps in any other season', async () => {
  await setup(false);
  expect((await getMap()).camps).toBeUndefined();
  const res = await post('camps/start', { slot: 0, goal: 'carts', army: ARMY });
  expect([res.statusCode, res.json().error]).toEqual([409, 'not_active_economy']);
});

it('begins with six tries, gives one back every two hours and stops at twelve', async () => {
  await setup();
  expect((await camps()).tries).toMatchObject({ amount: 6, most: 12, nextAt: T0 + 2 * HOUR, untilChest: 3 });
  clock += 5 * HOUR;
  expect((await camps()).tries.amount).toBe(8);
  clock += 24 * HOUR;
  expect((await camps()).tries).toMatchObject({ amount: 12, nextAt: null });
});

it('takes the tries when he goes in, gives the same fight again, and pays what was promised', async () => {
  await setup();
  await setStock(kA, 100, 5000);
  const before = await camps();
  const o = await open(2);
  expect((await camps()).tries.amount).toBe(4);
  expect((await camps()).open).toMatchObject({ fightId: o.fightId, slot: 2 });
  // Another door while he is inside leads to the same fight, and costs nothing.
  expect((await open(0)).fightId).toBe(o.fightId);
  expect((await camps()).tries.amount).toBe(4);

  const orders = played(o);
  expect((await post('camps/orders', { fightId: o.fightId, orders: orders.slice(0, 2) })).json()).toEqual({
    saved: 2,
  });
  // What was done is done.
  const other = [{ do: 'leave' }];
  expect((await post('camps/finish', { fightId: o.fightId, orders: other })).json().error).toBe(
    'assault_changed',
  );
  const res = await post('camps/finish', { fightId: o.fightId, orders });
  expect(res.statusCode, res.body).toBe(200);
  const end: CampEnd = res.json();
  expect(end.paid).toEqual(shareOf(o.pays, campResult(o.setup, o.seed, orders).share));
  // Sent twice: one answer, one prize.
  expect((await post('camps/finish', { fightId: o.fightId, orders })).json()).toEqual(end);
  const have = await amounts(kA);
  for (const r of STOCK_RESOURCES) expect(have[r]).toBe(100 + (end.paid[r] ?? 0));
  expect((await camps()).open).toBeNull();
  const soldiers = await db.query('select * from garrisons');
  expect(soldiers.length).toBeGreaterThan(0);
  const after = (await camps()).camps[2];
  if (end.won) expect(after?.goal).not.toBe(before.camps[2]?.goal);
  else expect(after?.goal).toBe(before.camps[2]?.goal);
});

it("nobody opens, keeps or ends another player's fight", async () => {
  await setup();
  const o = await open(0);
  for (const way of ['camps/orders', 'camps/finish'])
    expect((await post(way, { fightId: o.fightId, orders: [] }, B)).statusCode).toBe(404);
});

it('refuses a camp he has no tries for, and one that is not there any more', async () => {
  await setup();
  await setTries(2);
  const strong = await enter(3);
  expect([strong.statusCode, strong.json().error]).toEqual([409, 'no_tries']);
  const goal = (await camps()).camps[0]?.goal === 'carts' ? 'swarm' : 'carts';
  expect((await post('camps/start', { slot: 0, goal, army: ARMY })).json().error).toBe('camp_gone');
  expect((await post('camps/start', { slot: 0, goal, army: [{ squad: 'barq', men: 500 }] })).statusCode).toBe(
    400,
  );
  expect((await camps()).tries.amount).toBe(2);
});

it('closes the strong camp until the next day once it is won, and fills a chest for three tries', async () => {
  await setup();
  await setStock(kA, 0, 100_000);
  const { end } = await win(3);
  expect(end.chests).toBe(1);
  const c = await camps();
  expect(c.camps[3]?.backAt).toBe(T0 + 24 * HOUR);
  expect(c.tries.untilChest).toBe(3);
  expect((await getMap()).chests?.map((x) => x.holds.iron)).toEqual([100]);
  expect((await enter(3)).json().error).toBe('camp_gone');
  clock = T0 + 24 * HOUR;
  expect((await camps()).camps[3]?.backAt).toBeNull();
});

it('a fight he walked away from ends by itself with what he did, once', async () => {
  await setup();
  await setStock(kA, 0, 100_000);
  await setTries(12);
  const o = await open(0);
  await post('camps/orders', { fightId: o.fightId, orders: played(o) });
  clock = o.closesAt;
  expect((await post('camps/orders', { fightId: o.fightId, orders: played(o) })).json().error).toBe(
    'camp_over',
  );
  await processDueEvents(db, clock, {});
  await processDueEvents(db, clock, {});
  const { share } = campResult(o.setup, o.seed, played(o));
  const paid = shareOf(o.pays, share);
  const have = await amounts(kA);
  for (const r of STOCK_RESOURCES) expect(have[r]).toBe(paid[r] ?? 0);
  const res = await post('camps/finish', { fightId: o.fightId, orders: [] });
  expect(res.json()).toMatchObject({ won: share === 1, paid });
});
