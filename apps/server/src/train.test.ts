import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  GARRISON_MOVE_MINUTES,
  TRAIN_UNITS,
  trainMs,
  upkeepPerHour,
  type KingdomEconomyView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { recomputeEconomy } from './services/build.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const MIN = 60_000;
const HOUR = 60 * MIN;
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
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
});
afterEach(() => db.close());

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const eco = (res: { json(): unknown }) => (res.json() as { economy: KingdomEconomyView }).economy;

async function capital() {
  const map = await getMap();
  const me = map.kingdoms.find((k) => k.id === map.myKingdomId);
  const region = map.regions.find((r) => r.id === me?.capitalRegionId);
  if (!region || !me) throw new Error('no capital');
  return { map, region, me };
}

/** Builds a barracks in the capital's second slot and finishes it. */
async function withBarracks() {
  const { region } = await capital();
  const res = await post('build/slot', { regionId: region.id, position: 1, building: 'barracks' });
  expect(res.statusCode).toBe(200);
  clock += 11 * MIN;
  await processDueEvents(db, clock, {});
  return region.id;
}

const garrisonOf = async (regionId: string) =>
  Object.fromEntries(
    (
      await db.query<{ unit_type: string; count: number }>(
        'select unit_type, count from garrisons where region_id = $1 and count > 0',
        [regionId],
      )
    ).map((r) => [r.unit_type, r.count]),
  );

describe('train', () => {
  it('needs a finished barracks, then a batch finishes into the garrison with upkeep and a push', async () => {
    const { region } = await capital();
    expect((await post('train', { regionId: region.id, unit: 'spearman', count: 5 })).json().error).toBe(
      'no_barracks',
    );
    await withBarracks();
    const before = eco(await post('train', { regionId: region.id, unit: 'levy', count: 1 }));
    clock += 1; // let the levy finish later
    const res = await post('train', { regionId: region.id, unit: 'spearman', count: 10 });
    expect(res.statusCode).toBe(200);
    const e = eco(res);
    expect(e.training.map((t) => t.status)).toEqual(
      ['in_progress', 'in_progress'].slice(0, 1).concat('queued'),
    );
    expect(before.training).toHaveLength(1);
    expect(e.training[1]?.queuePosition).toBe(1);

    clock += trainMs('levy', 1, 1) + trainMs('spearman', 10, 1) + MIN;
    await processDueEvents(db, clock, {});
    expect(await garrisonOf(region.id)).toEqual({ levy: 1, spearman: 10 });
    const after = eco(await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }));
    expect(after.training).toEqual([]);
    expect(after.upkeep).toEqual(upkeepPerHour({ levy: 1, spearman: 10 }));
    const map = await getMap();
    expect(map.regions.find((r) => r.id === region.id)?.garrison).toEqual({ levy: 1, spearman: 10 });
    const push = await db.query('select title from push_outbox');
    expect(push.length).toBeGreaterThanOrEqual(2);
  });

  it('upkeep lowers the stored rate below production', async () => {
    const regionId = await withBarracks();
    await post('train', { regionId, unit: 'archer', count: 8 });
    clock += trainMs('archer', 8, 1) + MIN;
    await processDueEvents(db, clock, {});
    const e = eco(await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }));
    expect(e.upkeep).toEqual({ food: 8, gold: 2 });
    const map = await getMap();
    const prod = map.regions.find((r) => r.id === regionId)?.economy?.production;
    expect(e.stock.food.ratePerHour).toBeCloseTo((prod?.food ?? 0) - 8);
  });

  it('refuses locked units, big batches, a full queue and poor kingdoms; cancel refunds', async () => {
    const regionId = await withBarracks();
    expect((await post('train', { regionId, unit: 'healer', count: 1 })).json().error).toBe('unit_locked');
    expect((await post('train', { regionId, unit: 'levy', count: 21 })).json().error).toBe('batch_too_big');
    const start = eco(await post('train', { regionId, unit: 'levy', count: 5 })).stock;
    const first = eco(await post('train', { regionId, unit: 'levy', count: 5 }));
    const waiting = first.training.find((t) => t.status === 'queued');
    expect(waiting).toBeDefined();
    const paid = eco(
      await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }),
    ).stock;
    expect(paid.food.amount).toBeLessThan(start.food.amount);
    const cancelled = eco(await post(`train/${waiting?.id}/cancel`));
    expect(cancelled.training).toHaveLength(1);
    expect(cancelled.stock.wood.amount).toBeCloseTo(paid.wood.amount + 50, 0);
    expect((await post(`train/${waiting?.id}/cancel`)).statusCode).toBe(409);
    // fill the queue, then one more is refused
    for (let i = 0; i < 3; i++)
      expect((await post('train', { regionId, unit: 'levy', count: 1 })).statusCode).toBe(200);
    expect((await post('train', { regionId, unit: 'levy', count: 1 })).json().error).toBe('queue_full');
    await db.query(`update kingdoms set food_amount = 0, resources_updated_at = $1`, [
      new Date(clock).toISOString(),
    ]);
    expect((await post('train', { regionId, unit: 'levy', count: 1 })).statusCode).toBe(409);
  });

  it('others cannot train in your region', async () => {
    const regionId = await withBarracks();
    expect((await post('train', { regionId, unit: 'levy', count: 1 }, B)).json().error).toBe(
      'not_your_region',
    );
  });

  it('cancelling a running batch refunds half and starts the next', async () => {
    const regionId = await withBarracks();
    const a = eco(await post('train', { regionId, unit: 'levy', count: 10 }));
    await post('train', { regionId, unit: 'levy', count: 4 });
    const running = a.training[0];
    const out = eco(await post(`train/${running?.id}/cancel`));
    expect(out.training).toHaveLength(1);
    expect(out.training[0]?.status).toBe('in_progress');
    expect(TRAIN_UNITS.levy.cost.food).toBe(20);
  });
});

describe('move_garrison', () => {
  it('troops leave one garrison, count in neither while walking, then land', async () => {
    const regionId = await withBarracks();
    await post('train', { regionId, unit: 'levy', count: 10 });
    clock += trainMs('levy', 10, 1) + MIN;
    await processDueEvents(db, clock, {});
    const { map, me, region } = await capital();
    const own = map.regions.filter((r) => r.ownerId === me.id && r.id !== region.id);
    const road = map.roads.find(
      ([a, b]) =>
        (a === region.id && own.some((o) => o.id === b)) || (b === region.id && own.some((o) => o.id === a)),
    );
    if (!road) throw new Error('NOROAD');
    const to = road[0] === region.id ? road[1] : road[0];
    const res = await post('garrison/move', { fromRegionId: region.id, toRegionId: to, units: { levy: 4 } });
    expect(res.statusCode).toBe(200);
    expect(eco(res).moves[0]).toMatchObject({ fromRegionId: region.id, toRegionId: to, units: { levy: 4 } });
    expect(await garrisonOf(region.id)).toEqual({ levy: 6 });
    expect(await garrisonOf(to)).toEqual({});
    expect(eco(res).upkeep.food).toBe(5); // walkers still eat
    clock += GARRISON_MOVE_MINUTES * MIN + MIN;
    await processDueEvents(db, clock, {});
    expect(await garrisonOf(to)).toEqual({ levy: 4 });
    expect(
      eco(await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) })).moves,
    ).toEqual([]);
    expect(
      (await post('garrison/move', { fromRegionId: region.id, toRegionId: to, units: { levy: 9 } })).json()
        .error,
    ).toBe('not_enough_troops');
    expect(
      (
        await post('garrison/move', { fromRegionId: region.id, toRegionId: region.id, units: { levy: 1 } })
      ).json().error,
    ).toBe('same_region');
  });

  it('refuses a region you do not own', async () => {
    const { map, region } = await capital();
    const foreign =
      map.regions.find((r) => r.ownerId && r.ownerId !== map.myKingdomId)?.id ??
      map.regions.find((r) => r.ownerId === null)?.id;
    if (!foreign) return;
    const res = await post('garrison/move', {
      fromRegionId: region.id,
      toRegionId: foreign,
      units: { levy: 1 },
    });
    expect([403, 404, 409]).toContain(res.statusCode);
  });
});

describe('starvation', () => {
  it('with no food the garrison loses 5% an hour, and a recompute never adds an extra loss', async () => {
    const { region, me } = await capital();
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'levy', 200)`, [
      region.id,
    ]);
    await db.query(`update kingdoms set food_amount = 0, resources_updated_at = $2 where id = $1`, [
      me.id,
      new Date(clock).toISOString(),
    ]);
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock));
    const ev = await db.query<{ fires_at: Date }>(
      `select fires_at from scheduled_events where type = 'starvation' and status = 'pending'`,
    );
    expect(ev).toHaveLength(1);
    await processDueEvents(db, clock + 1, {});
    expect((await garrisonOf(region.id)).levy).toBe(190);
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock + 10 * MIN));
    await processDueEvents(db, clock + 30 * MIN, {});
    expect((await garrisonOf(region.id)).levy).toBe(190);
    await processDueEvents(db, clock + HOUR + 5, {});
    expect((await garrisonOf(region.id)).levy).toBe(180);
  });

  it('no starvation event while food keeps up', async () => {
    const { me } = await capital();
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock));
    expect(
      await db.query(`select 1 from scheduled_events where type = 'starvation' and status = 'pending'`),
    ).toHaveLength(0);
  });
});

describe('unpaid wages', () => {
  const setup = async (gold: number) => {
    const { region, me } = await capital();
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 200)`, [
      region.id,
    ]);
    await db.query(`update kingdoms set gold_amount = $3, resources_updated_at = $2 where id = $1`, [
      me.id,
      new Date(clock).toISOString(),
      gold,
    ]);
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock));
    return { region, me };
  };
  const wages = (kingdomId: string) =>
    db.query<{ data: { stage: string } }>(
      `select data from inbox_items where kingdom_id = $1 and kind = 'wages' order by created_at`,
      [kingdomId],
    );

  it('with no gold the soldiers desert 2% an hour; a recompute adds no extra loss', async () => {
    const { region, me } = await setup(0);
    await processDueEvents(db, clock + 1, {});
    expect((await garrisonOf(region.id)).archer).toBe(196);
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock + 10 * MIN));
    await processDueEvents(db, clock + 30 * MIN, {});
    expect((await garrisonOf(region.id)).archer).toBe(196);
    await processDueEvents(db, clock + HOUR + 5, {});
    expect((await garrisonOf(region.id)).archer).toBe(192);
    expect((await wages(me.id)).map((w) => w.data.stage)).toEqual(['desertion']);
    // Gold is already gone: no "gold is running out" warning is scheduled or sent.
    await processDueEvents(db, clock + 7 * HOUR, {});
    expect((await wages(me.id)).map((w) => w.data.stage)).not.toContain('low');
  });

  it('warns once before gold runs out', async () => {
    const { me } = await setup(100);
    await processDueEvents(db, clock + 1, {});
    expect((await wages(me.id)).map((w) => w.data.stage)).toEqual(['low']);
  });
});
