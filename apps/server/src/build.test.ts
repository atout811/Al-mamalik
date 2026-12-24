import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  BUILD_REFUND,
  ECONOMY_START,
  SITE_BUILDINGS,
  siteBuildCost,
  siteBuildMs,
  siteOutputPerHour,
  slotBuildMs,
  type KingdomEconomyView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { completeBuild } from './services/build.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const MIN = 60_000;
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
  app.inject({ method: 'POST', url: `/rooms/${roomId}/build/${path}`, headers: as(who), payload });
const amount = (e: KingdomEconomyView, r: keyof KingdomEconomyView['stock']) => e.stock[r].amount;

/** An own region other than the capital with an unbuilt site. */
async function outpost(who = A) {
  const map = await getMap(who);
  const me = map.kingdoms.find((k) => k.id === map.myKingdomId);
  const region = map.regions.find((r) => r.ownerId === me?.id && r.id !== me?.capitalRegionId);
  if (!region?.sites || !me?.capitalRegionId) throw new Error('no outpost');
  return { map, region, capitalId: me.capitalRegionId };
}

describe('day one economy', () => {
  it('capital sites built, free fort, starting stockpile and production; owner only', async () => {
    const { map, capitalId } = await outpost();
    const cap = map.regions.find((r) => r.id === capitalId);
    expect(cap?.sites?.every((s) => s.level === ECONOMY_START.capitalSiteLevel)).toBe(true);
    expect(cap?.slots?.[0]).toEqual({ building: 'fort', level: 1 });
    expect(cap?.economy?.supplied).toBe(true);
    expect(cap?.sites?.[0]?.ratePerHour).toBeGreaterThan(0);
    for (const s of cap?.sites ?? [])
      expect(s.nextRatePerHour).toBeCloseTo(
        ((s.ratePerHour ?? 0) * siteOutputPerHour(s.kind, s.stars, (s.level ?? 0) + 1)) /
          siteOutputPerHour(s.kind, s.stars, s.level ?? 0),
      );
    const eco = map.economy;
    expect(eco?.stock.food.ratePerHour).toBeGreaterThan(0);
    expect(eco?.stock.food.amount).toBe(ECONOMY_START.stockpile.food);
    expect(eco?.stock.food.cap).toBeGreaterThanOrEqual(800);
    expect(eco?.queue).toEqual([]);
    expect(eco?.lanes.main).toEqual({ active: 0, queued: 0, maxActive: 2, maxQueued: 3 });
    // Others see no levels, rates, slots or economy on my land.
    const theirs = await getMap(B);
    const seenCap = theirs.regions.find((r) => r.id === capitalId);
    expect(seenCap?.economy ?? null).toBeNull();
    expect(seenCap?.slots ?? null).toBeNull();
    for (const s of seenCap?.sites ?? []) {
      expect(s.level).toBeUndefined();
      expect(s.ratePerHour).toBeUndefined();
      expect(s.nextRatePerHour).toBeUndefined();
    }
  });
});

describe('build commands', () => {
  it('builds a site, pays, finishes on time, raises production and pushes', async () => {
    const { region } = await outpost();
    const site = region.sites?.[0];
    if (!site) throw new Error('no site');
    const promised = site.nextRatePerHour;
    expect(promised).toBeGreaterThan(0);
    const res = await post('site', { regionId: region.id, position: 0 });
    expect(res.statusCode).toBe(200);
    const eco = res.json().economy as KingdomEconomyView;
    expect(eco.queue).toHaveLength(1);
    expect(eco.queue[0]).toMatchObject({
      status: 'in_progress',
      lane: 'main',
      targetLevel: 1,
      target: 'site',
    });
    expect(eco.queue[0]?.completesAt).toBe(T0 + siteBuildMs(1));
    const wood = siteBuildCost(site.kind, 1).wood ?? 0;
    expect(amount(eco, 'wood')).toBe(ECONOMY_START.stockpile.wood - wood);

    const before = (await getMap()).economy?.stock[SITE_BUILDINGS[site.kind].resource].ratePerHour ?? 0;
    clock = T0 + siteBuildMs(1) + 1;
    const after = await getMap();
    const built = after.regions.find((r) => r.id === region.id)?.sites?.[0];
    expect(built?.level).toBe(1);
    // The number shown before paying is the one the finished building makes.
    expect(built?.ratePerHour).toBeCloseTo(promised ?? 0);
    expect(after.economy?.queue).toEqual([]);
    expect(after.economy?.stock[SITE_BUILDINGS[site.kind].resource].ratePerHour).toBeGreaterThan(before);
    const pushes = await db.query<{ title: string }>('select title from push_outbox');
    expect(pushes.map((p) => p.title)).toEqual(['البنا خلص', 'البنا والتدريب خلصوا']);
  });

  it('refuses other land, a missing site, a busy site, houses and unbuilt upgrades', async () => {
    const { region, map } = await outpost();
    const enemy = map.regions.find((r) => r.fog === 'visible' && r.ownerId && r.ownerId !== map.myKingdomId);
    if (enemy) expect((await post('site', { regionId: enemy.id, position: 0 })).statusCode).toBe(403);
    expect((await post('site', { regionId: region.id, position: 4 })).json().error).toBe('site_not_found');
    await post('site', { regionId: region.id, position: 0 });
    expect((await post('site', { regionId: region.id, position: 0 })).json().error).toBe('already_building');
    expect((await post('slot', { regionId: region.id, position: 0, building: 'houses' })).statusCode).toBe(
      400,
    );
    expect((await post('upgrade', { regionId: region.id, target: 'slot', position: 0 })).json().error).toBe(
      'site_not_built',
    );
  });

  it('demolishes a slot building at once with no refund, then a farm fits there and raises food', async () => {
    const { region, capitalId, map } = await outpost();
    const fort = { regionId: capitalId, position: 0 };
    const wood = amount(map.economy as KingdomEconomyView, 'wood');
    expect((await post('demolish', { regionId: region.id, position: 0 })).json().error).toBe(
      'site_not_built',
    );
    expect((await post('demolish', fort, B)).statusCode).toBe(403);
    const res = await post('demolish', fort);
    expect(res.statusCode).toBe(200);
    expect(amount(res.json().economy, 'wood')).toBe(wood);
    const slotNow = async () => (await getMap()).regions.find((r) => r.id === capitalId)?.slots?.[0];
    expect(await slotNow()).toEqual({ building: null, level: 0 });

    const food = (await getMap()).economy?.stock.food.ratePerHour ?? 0;
    expect((await post('slot', { ...fort, building: 'gold_vein' })).statusCode).toBe(400);
    expect((await post('slot', { ...fort, building: 'farmland' })).statusCode).toBe(200);
    expect((await post('demolish', fort)).json().error).toBe('site_not_built');
    clock = T0 + slotBuildMs('farmland', 1) + 1;
    const after = await getMap();
    const gain = (after.economy?.stock.food.ratePerHour ?? 0) - food;
    expect(gain).toBeGreaterThan(0);
    expect(await slotNow()).toMatchObject({ building: 'farmland', level: 1, ratePerHour: gain });

    expect((await post('upgrade', { ...fort, target: 'slot' })).statusCode).toBe(200);
    expect((await post('demolish', fort)).json().error).toBe('demolish_busy');
  });

  it('demolishing a storehouse lowers the cap and trims what is over it', async () => {
    const { capitalId } = await outpost();
    await db.query(
      `update region_slots set building = 'storehouse', level = 3 where region_id = $1 and position = 1`,
      [capitalId],
    );
    await db.query(`update kingdoms set wood_amount = 1400, wood_cap = 1550 where capital_region_id = $1`, [
      capitalId,
    ]);
    const eco = (await post('demolish', { regionId: capitalId, position: 1 })).json()
      .economy as KingdomEconomyView;
    expect(eco.stock.wood.cap).toBeLessThan(1400);
    expect(amount(eco, 'wood')).toBe(eco.stock.wood.cap);
  });

  it('2 running, then waiting; cancel refunds and promotes the next', async () => {
    const { region } = await outpost();
    await post('slot', { regionId: region.id, position: 0, building: 'storehouse' });
    await post('site', { regionId: region.id, position: 0 });
    const third = (await post('site', { regionId: region.id, position: 1 })).json()
      .economy as KingdomEconomyView;
    expect(third.queue.map((q) => q.status)).toEqual(['in_progress', 'in_progress', 'queued']);
    expect(third.queue[2]?.queuePosition).toBe(1);

    clock = T0 + MIN;
    const running = third.queue.find((q) => q.building === 'storehouse');
    const res = await post(`${running?.id}/cancel`);
    const eco = res.json().economy as KingdomEconomyView;
    expect(eco.queue.map((q) => q.status)).toEqual(['in_progress', 'in_progress']);
    const promoted = eco.queue.find((q) => q.id === third.queue[2]?.id);
    expect(promoted?.startedAt).toBe(T0 + MIN);
    const refunded = Math.floor((running?.costPaid.wood ?? 0) * BUILD_REFUND.inProgress);
    expect(amount(eco, 'wood')).toBeCloseTo(
      amount(third, 'wood') + refunded + eco.stock.wood.ratePerHour / 60,
      5,
    );
    const events = await db.query<{ status: string }>(
      `select status from scheduled_events where idempotency_key = $1`,
      [`build:${running?.id}`],
    );
    expect(events[0]?.status).toBe('cancelled');
    expect((await post(`${running?.id}/cancel`)).json().error).toBe('order_finished');
  });

  it('the capital has its own lane, and one fort per region', async () => {
    const { capitalId } = await outpost();
    const res = await post('slot', { regionId: capitalId, position: 1, building: 'barracks' });
    if (res.statusCode !== 200) throw new Error(res.body);
    expect(res.json().economy.queue[0].lane).toBe('capital');
    expect((await post('slot', { regionId: capitalId, position: 2, building: 'fort' })).json().error).toBe(
      'building_once_per_region',
    );
    expect(
      (await post('slot', { regionId: capitalId, position: 2, building: 'barracks' })).json().error,
    ).toBe('building_once_per_region');
    await db.query('update kingdoms set stone_amount = 2000, wood_amount = 2000, iron_amount = 500');
    const up = await post('upgrade', { regionId: capitalId, target: 'slot', position: 0 });
    expect(up.json().economy.queue.find((q: { building: string }) => q.building === 'fort')).toMatchObject({
      lane: 'main',
      targetLevel: 2,
      durationMs: slotBuildMs('fort', 2),
    });
  });

  it('refuses what the stockpile cannot cover', async () => {
    const { region } = await outpost();
    await db.query('update kingdoms set wood_amount = 0, wood_rate_per_hour = 0');
    const res = await post('site', { regionId: region.id, position: 0 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('not_enough_resources');
  });

  it('completion is idempotent', async () => {
    const { region } = await outpost();
    const eco = (await post('site', { regionId: region.id, position: 0 })).json()
      .economy as KingdomEconomyView;
    const entryId = eco.queue[0]?.id;
    expect(await processDueEvents(db, T0 + siteBuildMs(1), {})).toBe(1);
    await db.transaction((tx) => completeBuild(tx, { entryId }, T0 + siteBuildMs(1)));
    const pushes = await db.query('select 1 from push_outbox');
    expect(pushes).toHaveLength(2); // the build, and "everything is finished"
  });
});
