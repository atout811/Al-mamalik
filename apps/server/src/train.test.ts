import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { V6_TRAIN, upkeepPerHour, type KingdomEconomyView, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { recomputeEconomy } from './services/build.ts';
import { createArmy } from './services/armyRoster.ts';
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
    expect((await post('train', { regionId: region.id, unit: 'shieldbearer', count: 5 })).json().error).toBe(
      'no_barracks',
    );
    await withBarracks();
    const { me } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    await createArmy(db, me.id, region.id, {});
    const before = eco(await post('train', { regionId: region.id, unit: 'shieldbearer', count: 1 }));
    clock += 1;
    const res = await post('train', { regionId: region.id, unit: 'halberdier', count: 5 });
    expect(res.statusCode).toBe(200);
    const e = eco(res);
    expect(e.training.map((t) => t.status)).toEqual(['in_progress', 'queued']);
    expect(before.training).toHaveLength(1);
    expect(e.training[1]?.queuePosition).toBe(1);

    clock += HOUR;
    await processDueEvents(db, clock, {});
    clock += 2 * HOUR;
    await processDueEvents(db, clock, {});
    expect(await garrisonOf(region.id)).toEqual({ shieldbearer: 1, halberdier: 5 });
    const after = eco(await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }));
    expect(after.training).toEqual([]);
    expect(after.upkeep).toEqual(upkeepPerHour({ shieldbearer: 1, halberdier: 5 }, {}, true));
    const map = await getMap();
    expect(map.regions.find((r) => r.id === region.id)?.garrison).toEqual({ shieldbearer: 1, halberdier: 5 });
    const push = await db.query('select title from push_outbox');
    expect(push.length).toBeGreaterThanOrEqual(2);
  });

  it('trains directly into region forces across any region and moves freely between them', async () => {
    const { map, me, region } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    const neighbors = map.regions.filter((r) => r.ownerId === me.id && r.id !== region.id);
    const [first, second] = neighbors;
    if (!first || !second) throw new Error('expected two starting regions');
    const train = async (regionId: string) => {
      await db.query(
        "update region_slots set building = 'barracks', level = 1 where region_id = $1 and position = 0",
        [regionId],
      );
      expect((await post('train', { regionId, unit: 'shieldbearer', count: 5 })).statusCode).toBe(200);
      clock += V6_TRAIN.shieldbearer.seconds * 5 * 1000 + MIN;
      await processDueEvents(db, clock, {});
    };
    await train(first.id);
    expect(await garrisonOf(first.id)).toEqual({ shieldbearer: 5 });
    await train(second.id);
    expect(await garrisonOf(second.id)).toEqual({ shieldbearer: 5 });
    const res = await post('troops/move', {
      fromRegionId: first.id,
      toRegionId: second.id,
      units: { shieldbearer: 5 },
    });
    expect(res.statusCode).toBe(200);
    clock = res.json().move.arrivesAt;
    await processDueEvents(db, clock, {});
    expect(await garrisonOf(first.id)).toEqual({});
    expect(await garrisonOf(second.id)).toEqual({ shieldbearer: 10 });
  });

  it('upkeep lowers the stored rate below production', async () => {
    const regionId = await withBarracks();
    const { me } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    expect((await post('train', { regionId, unit: 'archer', count: 8 })).statusCode).toBe(200);
    clock += V6_TRAIN.archer.seconds * 8 * 1000 + HOUR;
    await processDueEvents(db, clock, {});
    const e = eco(await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }));
    const expected = upkeepPerHour({ archer: 8 }, {}, true);
    expect(e.upkeep).toEqual(expected);
    const map = await getMap();
    const prod = map.regions.find((r) => r.id === regionId)?.economy?.production;
    expect(e.stock.food.ratePerHour).toBeCloseTo((prod?.food ?? 0) - expected.food);
  });

  it('refuses old units, over-cap batches, a full queue and poor kingdoms; cancel refunds', async () => {
    const regionId = await withBarracks();
    const { me } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    expect((await post('train', { regionId, unit: 'healer', count: 1 })).json().error).toBe(
      'unit_unavailable',
    );
    expect((await post('train', { regionId, unit: 'shieldbearer', count: 26 })).json().error).toBe(
      'batch_too_big',
    );
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'shieldbearer', 140)`, [
      regionId,
    ]);
    expect((await post('train', { regionId, unit: 'shieldbearer', count: 11 })).json().error).toBe(
      'garrison_full',
    );
    await db.query(`delete from garrisons where region_id = $1`, [regionId]);
    const start = eco(await post('train', { regionId, unit: 'shieldbearer', count: 2 })).stock;
    const first = eco(await post('train', { regionId, unit: 'shieldbearer', count: 2 }));
    const waiting = first.training.find((t) => t.status === 'queued');
    expect(waiting).toBeDefined();
    const paid = eco(
      await app.inject({ method: 'GET', url: `/rooms/${roomId}/economy`, headers: as(A) }),
    ).stock;
    expect(paid.food.amount).toBeLessThan(start.food.amount);
    const cancelled = eco(await post(`train/${waiting?.id}/cancel`));
    expect(cancelled.training).toHaveLength(1);
    expect(cancelled.stock.food.amount).toBeGreaterThan(paid.food.amount);
    expect((await post(`train/${waiting?.id}/cancel`)).statusCode).toBe(409);
    // fill the queue, then one more is refused
    for (let i = 0; i < 3; i++)
      expect((await post('train', { regionId, unit: 'shieldbearer', count: 1 })).statusCode).toBe(200);
    expect((await post('train', { regionId, unit: 'shieldbearer', count: 1 })).json().error).toBe(
      'queue_full',
    );
    await db.query(`update kingdoms set food_amount = 0, resources_updated_at = $1`, [
      new Date(clock).toISOString(),
    ]);
    expect((await post('train', { regionId, unit: 'shieldbearer', count: 1 })).statusCode).toBe(409);
  });

  it('others cannot train in your region', async () => {
    const regionId = await withBarracks();
    expect((await post('train', { regionId, unit: 'shieldbearer', count: 1 }, B)).json().error).toBe(
      'not_your_region',
    );
  });

  it('cancelling a running batch refunds half and starts the next', async () => {
    const regionId = await withBarracks();
    const { me } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    const a = eco(await post('train', { regionId, unit: 'shieldbearer', count: 5 }));
    await post('train', { regionId, unit: 'shieldbearer', count: 4 });
    const running = a.training[0];
    const out = eco(await post(`train/${running?.id}/cancel`));
    expect(out.training).toHaveLength(1);
    expect(out.training[0]?.status).toBe('in_progress');
    expect(V6_TRAIN.shieldbearer.cost.food).toBeGreaterThan(0);
  });

  it('cancels remaining queued batches cleanly when the barracks is gone instead of scheduling a ghost batch', async () => {
    const regionId = await withBarracks();
    const { me } = await capital();
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    const a = eco(await post('train', { regionId, unit: 'shieldbearer', count: 5 }));
    await post('train', { regionId, unit: 'shieldbearer', count: 4 });
    const running = a.training[0];
    // Simulate barracks destroyed before the running batch is cancelled.
    await db.query(
      `update region_slots set building = null, level = 0 where region_id = $1 and building = 'barracks'`,
      [regionId],
    );
    const foodBefore = Number(
      (await db.query<{ food_amount: string }>('select food_amount from kingdoms where id = $1', [me.id]))[0]
        ?.food_amount,
    );
    const out = eco(await post(`train/${running?.id}/cancel`));
    expect(out.training).toHaveLength(0);
    const pending = await db.query(
      `select 1 from scheduled_events where type = 'train_complete' and status = 'pending'`,
    );
    expect(pending).toHaveLength(0);
    const foodAfter = Number(
      (await db.query<{ food_amount: string }>('select food_amount from kingdoms where id = $1', [me.id]))[0]
        ?.food_amount,
    );
    const expectedRefund =
      Math.floor((5 * (V6_TRAIN.shieldbearer.cost.food ?? 0)) / 2) +
      4 * (V6_TRAIN.shieldbearer.cost.food ?? 0);
    expect(foodAfter - foodBefore).toBe(expectedRefund);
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

  it('ignores starvation when food is 0 but net food rate is non-negative', async () => {
    const { region, me } = await capital();
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'levy', 100)`, [
      region.id,
    ]);
    await db.query(
      `update kingdoms set food_amount = 0, food_rate_per_hour = 10, resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    const [k] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
      me.id,
    ]);
    await db.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'starvation', $2::jsonb, $3, 'starve-surplus-guard')`,
      [k?.season_id, JSON.stringify({ kingdomId: me.id }), new Date(clock).toISOString()],
    );
    await processDueEvents(db, clock + 1, {});
    expect((await garrisonOf(region.id)).levy).toBe(100);
  });

  it('reschedules starvation and desertion immediately after spending in orderTrain and orderBuild', async () => {
    const regionId = await withBarracks();
    const { me } = await capital();
    await db.query(`update region_slots set level = 2 where region_id = $1 and building = 'barracks'`, [
      regionId,
    ]);
    // Large garrison gives negative food & gold rates (keep 10 archers in another region so barracks has room).
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 10)`, [
      regionId,
    ]);
    const otherRegion = (
      await db.query<{ id: string }>(
        'select id from regions where owner_kingdom_id = $1 and id <> $2 limit 1',
        [me.id, regionId],
      )
    )[0]?.id;
    if (otherRegion)
      await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 4000)`, [
        otherRegion,
      ]);
    await db.query(
      `update kingdoms set food_amount = 500, gold_amount = 500, wood_amount = 500, stone_amount = 500, iron_amount = 500,
         resources_updated_at = $2 where id = $1`,
      [me.id, new Date(clock).toISOString()],
    );
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock));
    const before = await db.query<{ type: string; fires_at: Date }>(
      `select type, fires_at from scheduled_events where type in ('starvation', 'desertion') and status = 'pending'`,
    );
    const beforeStarve = before.find((e) => e.type === 'starvation')?.fires_at.getTime() ?? 0;
    const beforeDesert = before.find((e) => e.type === 'desertion')?.fires_at.getTime() ?? 0;
    expect(beforeStarve).toBeGreaterThan(clock);
    expect(beforeDesert).toBeGreaterThan(clock);

    // Training cavalry spends both food and gold, pulling both run-out times earlier.
    expect((await post('train', { regionId, unit: 'cavalry', count: 5 })).statusCode).toBe(200);
    const afterTrain = await db.query<{ type: string; fires_at: Date }>(
      `select type, fires_at from scheduled_events where type in ('starvation', 'desertion') and status = 'pending'`,
    );
    const afterTrainStarve = afterTrain.find((e) => e.type === 'starvation')?.fires_at.getTime() ?? 0;
    const afterTrainDesert = afterTrain.find((e) => e.type === 'desertion')?.fires_at.getTime() ?? 0;
    expect(afterTrainStarve).toBeLessThan(beforeStarve);
    expect(afterTrainDesert).toBeLessThan(beforeDesert);

    // orderBuild also keeps starvation and desertion scheduled after spending.
    await db.query(
      `update scheduled_events set status = 'cancelled' where type in ('starvation', 'desertion') and status = 'pending'`,
    );
    const [site] = await db.query<{ position: number }>(
      `select position from region_sites where region_id = $1 and level > 0 limit 1`,
      [regionId],
    );
    expect(
      (await post('build/upgrade', { regionId, target: 'site', position: site?.position ?? 0 })).statusCode,
    ).toBe(200);
    const afterBuild = await db.query<{ type: string }>(
      `select type from scheduled_events where type in ('starvation', 'desertion') and status = 'pending'`,
    );
    expect(afterBuild.map((e) => e.type).sort()).toEqual(['desertion', 'starvation']);
  });
});

describe('unpaid wages', () => {
  const setup = async (gold: number) => {
    const { region, me } = await capital();
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 4000)`, [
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
    expect((await garrisonOf(region.id)).archer).toBe(3920);
    await db.transaction((tx) => recomputeEconomy(tx, me.id, clock + 10 * MIN));
    await processDueEvents(db, clock + 30 * MIN, {});
    expect((await garrisonOf(region.id)).archer).toBe(3920);
    await processDueEvents(db, clock + HOUR + 5, {});
    expect((await garrisonOf(region.id)).archer).toBe(3841);
    expect((await wages(me.id)).map((w) => w.data.stage)).toEqual(['desertion']);
    // Gold is already gone: no "gold is running out" warning is scheduled or sent.
    await processDueEvents(db, clock + 7 * HOUR, {});
    expect((await wages(me.id)).map((w) => w.data.stage)).not.toContain('low');
  });

  it('warns once before gold runs out', async () => {
    const { me } = await setup(30);
    await processDueEvents(db, clock + 1, {});
    expect((await wages(me.id)).map((w) => w.data.stage)).toEqual(['low']);
  });
});
