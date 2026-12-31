/** Bandits' dens (2026-12-31) through the real API: what the land says before the march, the raid, and what follows it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  DEN_SEASON,
  den,
  type AssaultEnd,
  type BattleReplayView,
  type DenOpening,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { regionTroops } from './services/armyRoster.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const [A, B, C] = [1, 2, 3].map((n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`) as [
  string,
  string,
  string,
];
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let home = '';
/** Free lands beside A's capital; the last one is a tower. */
let free: string[] = [];
let tower = '';

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const run = (at: number) => {
  clock = at;
  return processDueEvents(db, clock, {});
};
const troops = (region: string) => regionTroops(db, region) as Promise<Record<string, number>>;
const total = (units: Record<string, number>) => Object.values(units).reduce((n, v) => n + v, 0);
const region = async (id: string) => (await getMap()).regions.find((r) => r.id === id);
const ownerOf = async (id: string) =>
  (await db.query<{ o: string | null }>('select owner_kingdom_id as o from regions where id = $1', [id]))[0]
    ?.o;
const battles = () =>
  db.query<{ id: string; result: string; effect: Record<string, unknown>; log: den.DenLog }>(
    'select id, result, effect, log from battles order by fought_at',
  );
const armies = () =>
  db.query<{ status: string; n: number }>(
    `select a.status, sum(u.count)::int as n from armies a join army_units u on u.army_id = a.id
     where a.kingdom_id = $1 and a.status in ('marching', 'fighting', 'returning') group by a.id`,
    [kA],
  );

async function begin(dens: boolean) {
  clock = T0;
  setBattleSeedSource(() => 'den');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => clock,
    mapSeed: () => 'den',
    warRules: true,
    battleKit: true,
    landmarks: true,
    assault: true,
    den: dens,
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
  expect((await post('start')).statusCode).toBe(200);
  kA = (await getMap()).myKingdomId ?? '';
  home =
    (await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id = $1', [kA]))[0]
      ?.id ?? '';
  const [season] = await db.query<{ id: string }>("select id from seasons where status = 'active'");
  free = (
    await db.query<{ id: string }>(
      `select id from regions r where owner_kingdom_id is null and core_of_kingdom_id is null
         and not exists (select 1 from season_landmarks l where l.region_id = r.id) order by id limit 15`,
    )
  ).map((r) => r.id);
  tower = free.pop() ?? '';
  await db.query("insert into season_landmarks (region_id, season_id, kind) values ($1, $2, 'tower')", [
    tower,
    season?.id,
  ]);
  await db.query("update regions set richness = 'normal' where id = any($1::uuid[])", [free]);
  await db.query('delete from region_adjacency');
  for (const id of [...free, tower])
    await db.query(
      `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
       values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), false)`,
      [season?.id, home, id],
    );
  await db.query('delete from garrisons where region_id = $1', [home]);
  for (const u of ['swordsman', 'shieldbearer', 'archer', 'halberdier'])
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, 100)', [home, u]);
  await db.query('update kingdoms set food_amount = 100000, food_cap = 200000, gold_amount = 100000');
}
beforeEach(() => begin(true));
afterEach(async () => {
  setBattleSeedSource(null);
  await app?.close();
  await db?.close();
});

const ARMY = { shieldbearer: 25, swordsman: 25, archer: 25, halberdier: 25 };
async function send(to: string, units: Record<string, number> = ARMY) {
  const r = await post('armies', { fromRegionId: home, targetRegionId: to, units, goal: 'occupy' });
  expect(r.statusCode, r.body).toBe(200);
  return (r.json().army as { arrivesAt: number }).arrivesAt;
}
async function atDen(units: Record<string, number> = ARMY) {
  const to = free[0] ?? '';
  const at = await send(to, units);
  await run(at);
  const [one] = (await getMap()).assaults ?? [];
  if (!one) throw new Error('nothing waits');
  return { ...one, at, to };
}
async function open(assaultId: string) {
  const r = await post('assaults/start', { assaultId });
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as DenOpening;
}
const finish = async (assaultId: string, orders: readonly den.Order[]) => {
  const r = await post('assaults/finish', { assaultId, orders });
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as AssaultEnd;
};
/** Plays it with one hand after another until it ends that way. */
function leadTo(o: DenOpening, won: boolean) {
  for (const hand of [den.HANDS.good, den.HANDS.average, den.HANDS.weak, den.HANDS.sleeper])
    for (const head of [den.reads, den.greedy]) {
      const led = den.lead(o.setup, o.seed, hand, head);
      if (den.outcomeOf(led.d).won === won) return led;
    }
  throw new Error(`no hand ends with ${won}`);
}

it('the land says how large its den is, larger for a larger kingdom, and a landmark has none', async () => {
  const [one, two, ...rest] = free as [string, string, ...string[]];
  // This old map gives a kingdom its capital and two lands more.
  expect((await region(one))?.den).toMatchObject({ size: den.banditsFor(2), lands: 2 });
  expect((await region(tower))?.den).toBeUndefined();
  expect((await region(home))?.den).toBeUndefined();
  // Lands on the way count, so nobody sends five armies at five small dens at once.
  for (const id of rest.slice(0, 5)) await send(id, { swordsman: 5 });
  expect((await region(one))?.den?.lands).toBe(7);
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [kA, rest]);
  expect((await region(two))?.den).toMatchObject({
    size: den.banditsFor(rest.length + 2),
    lands: rest.length + 2,
  });
  expect(den.banditsFor(rest.length + 2)).toBeGreaterThan(den.banditsFor(2));
  // Nobody pays for what is written on the land.
  expect((await post('scout', { regionId: one })).json().error).toBe('bad_request');
});

it('the army meets the den he saw when he sent it, and a won raid is his land', async () => {
  const to = free[0] ?? '';
  const seen = (await region(to))?.den;
  const at = await send(to);
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [kA, free.slice(3)]);
  await run(at);
  const [one] = (await getMap()).assaults ?? [];
  expect(one).toMatchObject({ regionId: to, role: 'attacker', otherKingdomId: null, den: seen });
  const o = await open(one?.id ?? '');
  expect(o).toMatchObject({ den: true, closesAt: at + DEN_SEASON.openMs });
  expect(o.setup).toMatchObject({ size: seen?.size, shape: seen?.shape });
  // One squad of each kind, however the army is drawn up.
  expect(new Set(o.setup.troops.map((t) => t.squad)).size).toBe(o.setup.troops.length);
  expect(o.setup.troops.reduce((n, t) => n + t.men, 0)).toBe(100);
  const { d, orders } = leadTo(o, true);
  const end = await finish(o.assaultId, orders);
  expect(end.won).toBe(true);
  expect(await ownerOf(to)).toBe(kA);
  expect(total(await troops(to))).toBe(den.total(d));
  // Sent again: the same answer, and nothing happens twice.
  expect(await finish(o.assaultId, orders)).toEqual(end);
  await run(at + 3 * HOUR);
  expect(await battles()).toHaveLength(1);
  const view = (
    await app.inject({ method: 'GET', url: `/battles/${end.battleId ?? ''}`, headers: as(A) })
  ).json().battle as BattleReplayView;
  if (!den.isDenLog(view.log)) throw new Error('not a den');
  expect(view.log.summary).toMatchObject({ winner: 'attacker', left: den.total(d) });
});

it('a raid that fails leaves the bandits as they were, and the living go home', async () => {
  const one = await atDen({ swordsman: 20 });
  const before = await troops(one.to);
  const o = await open(one.id);
  const { d, orders } = leadTo(o, false);
  await finish(one.id, orders);
  expect(await ownerOf(one.to)).toBeNull();
  expect(await troops(one.to)).toEqual(before);
  const home = den.outcomeOf(d).left;
  expect((await armies())[0]).toEqual(home ? { status: 'returning', n: home } : undefined);
});

it('called back after one turn: the army goes home with whom it still has', async () => {
  const one = await atDen();
  const o = await open(one.id);
  const { orders } = leadTo(o, true);
  const mine = orders.findIndex((x, i) => i > 0 && x.do !== 'guard');
  const end = await finish(one.id, [...orders.slice(0, mine), { do: 'leave' }]);
  expect(end.won).toBe(false);
  const [row] = await battles();
  expect(row?.log.summary.end).toBe('left');
  expect((await armies())[0]).toEqual({ status: 'returning', n: row?.log.summary.left });
});

it('nobody comes: the army storms it by itself, once', async () => {
  const one = await atDen();
  await run(one.at + HOUR);
  const [row] = await battles();
  if (!row) throw new Error('no battle');
  const { setup, seed, orders, summary } = row.log;
  expect(den.outcomeOf(den.replay(setup, seed, orders)).won).toBe(row.result === 'attacker');
  expect(summary.winner).toBe(row.result);
  await db.query("update scheduled_events set status = 'pending' where type = 'assault_due'");
  await run(one.at + HOUR + 60_000);
  expect(await battles()).toHaveLength(1);
});

it('a phone that dies does not give the raid back: it goes on from what was saved, or ends there', async () => {
  const one = await atDen();
  const o = await open(one.id);
  const { orders } = leadTo(o, true);
  const three = orders.slice(0, 3);
  expect((await post('assaults/orders', { assaultId: one.id, orders: three })).json()).toEqual({ saved: 3 });
  expect((await post('assaults/orders', { assaultId: one.id, orders: three.slice(0, 1) })).json()).toEqual({
    saved: 3,
  });
  const other = [{ do: 'leave' }];
  expect((await post('assaults/finish', { assaultId: one.id, orders: other })).json().error).toBe(
    'assault_changed',
  );
  expect((await post('assaults/orders', { assaultId: one.id, orders: [{ do: 'win' }] })).statusCode).toBe(
    400,
  );
  clock += 60_000;
  expect(await open(one.id)).toEqual({ ...o, orders: three });
  await run(one.at + DEN_SEASON.openMs);
  const [row] = await battles();
  expect([row?.result, row?.log.orders]).toEqual(['defender', three]);
});

it('a tower keeps its guards behind their camp, and a season without dens has none', async () => {
  const at = await send(tower);
  await run(at);
  const [one] = (await getMap()).assaults ?? [];
  expect(one?.den).toBeUndefined();
  expect(await open(one?.id ?? '')).toHaveProperty('setup.plan');
  await app.close();
  await db.close();
  await begin(false);
  expect((await region(free[0] ?? ''))?.den).toBeUndefined();
  const again = await atDen();
  expect(await open(again.id)).toHaveProperty('setup.plan');
});
