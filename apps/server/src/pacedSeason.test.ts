/** The 7, 14 and 21 day seasons and their night truce, through the real HTTP routes (decision 2026-12-16). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const HOUR = 3_600_000;
/** December: Cairo is UTC+2. */
const cairo = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 2, minute);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock: number;
let roomId = '';
let kB = '';
/** A's region, a neighbour given to B, and (when the map has one) a neighbour left to the bandits. */
let home = '';
let foe = '';
let bandit = '';
let banditFrom = '';

const post = (path: string, payload: object, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

beforeEach(async () => {
  clock = cairo(1, 12);
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => clock,
    mapSeed: () => 'test-8',
  });
  for (const who of [A, B, C]) {
    await db.addAuthUser(who);
    await app.inject({
      method: 'PUT',
      url: '/me',
      headers: as(who),
      payload: { displayName: who.slice(0, 8) },
    });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'week' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  expect((await post('start', {})).statusCode).toBe(200);
  const kA = (await getMap()).myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
  const pairs = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.id, o.id`,
    [kA],
  );
  const first = pairs[0];
  const second = pairs.find((p) => p.other !== first?.other);
  if (!first || !second) throw new Error('the fixture map needs two neutral neighbours');
  home = first.mine;
  foe = first.other;
  bandit = second.other;
  banditFrom = second.mine;
  await db.query('update regions set owner_kingdom_id = $2 where id = $1', [foe, kB]);
  await db.query(
    `insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 2)
     on conflict (region_id, unit_type) do update set count = excluded.count`,
    [foe],
  );
  for (const region of new Set([home, banditFrom]))
    await db.query(
      `insert into garrisons (region_id, unit_type, count) values ($1, 'swordsman', 12)
     on conflict (region_id, unit_type) do update set count = excluded.count`,
      [region],
    );
});
afterEach(() => db.close());

const attack = (targetRegionId: string, fromRegionId = home) =>
  post('armies', { fromRegionId, targetRegionId, units: { swordsman: 12 }, goal: 'occupy' });

describe('a seven-day season', () => {
  it('ends at 22:00 on day 7 and holds 12 real hours of the production shown', async () => {
    const map = await getMap();
    expect(map.season.endsAt).toBe(cairo(7, 22));
    expect(map.season.clock).toEqual({ speed: 3, truce: true, paced: true });
    const [row] = await db.query<{ cap: number }>(
      'select food_cap::float8 as cap from kingdoms where id = $1',
      [map.myKingdomId],
    );
    const shown = map.regions.reduce((n, r) => n + (r.economy?.production.food ?? 0), 0);
    expect(row?.cap).toBeCloseTo(Math.max(800, shown * 12), 3);
    const [decree] = await db.query<{ at: Date }>(
      "select min(fires_at) as at from scheduled_events where type = 'daily_decree'",
    );
    expect(decree?.at.getTime()).toBe(cairo(2, 0));
  });

  it('holds a late attack on a player until 09:00, fights it then, and does not stretch the way home', async () => {
    clock = cairo(1, 23, 30);
    const preview = await post('armies/preview', {
      fromRegionId: home,
      targetRegionId: foe,
      units: { swordsman: 12 },
    });
    expect(preview.json().preview).toMatchObject({ arrivesAt: cairo(2, 9), truceHours: 6.5 });
    expect((await attack(foe)).json().army.arrivesAt).toBe(cairo(2, 9));
    clock = cairo(2, 8, 59);
    await processDueEvents(db, clock, {});
    const fought = () => db.query<{ fought_at: Date }>("select fought_at from battles where kind = 'march'");
    expect(await fought()).toHaveLength(0);
    clock = cairo(2, 9, 1);
    await processDueEvents(db, clock, {});
    expect((await fought())[0]?.fought_at.getTime()).toBe(cairo(2, 9));
  });

  it('a recalled held army is home within its walking time', async () => {
    clock = cairo(1, 23, 30);
    await attack(foe);
    const [army] = await db.query<{ id: string }>("select id from armies where status = 'marching'");
    clock = cairo(2, 8, 30);
    const recalled = await post(`armies/${army?.id}/recall`, {});
    expect(recalled.json()).toMatchObject({ arrivesAt: expect.any(Number) });
    const back = recalled.json().arrivesAt as number;
    expect(back - clock).toBeLessThanOrEqual(3 * HOUR);
  });

  it('bandit land can be taken in the night, an hour away', async () => {
    clock = cairo(2, 3);
    const arrivesAt = (await attack(bandit, banditFrom)).json().army.arrivesAt as number;
    expect(arrivesAt - clock).toBeGreaterThanOrEqual(HOUR);
    expect(arrivesAt).toBeLessThan(cairo(2, 9));
  });

  it('offers 12-hour pacts in real hours, refuses 72, and gives one shield day', async () => {
    expect((await post('pacts', { regionId: foe, hours: 72 })).statusCode).toBe(400);
    expect((await post('pacts', { regionId: foe, hours: 12 })).statusCode).toBe(200);
    const [pact] = await db.query<{ ends: Date }>('select proposal_ends_at as ends from treaties');
    expect(pact?.ends.getTime()).toBe(clock + 12 * HOUR);
    expect((await getMap()).shieldHoursLeft).toBe(24);
    expect((await post('shield', { action: 'activate' })).statusCode).toBe(200);
    const map = await getMap();
    expect(map.shieldHoursLeft).toBe(0);
    expect(map.kingdoms.find((k) => k.id === map.myKingdomId)?.shieldUntil).toBe(clock + 24 * HOUR);
  });
});
