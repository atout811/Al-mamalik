import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildSeconds,
  CAPITAL_BASE_RATE_PER_HOUR,
  FOOD_PER_PERSON_PER_HOUR,
  STARTING_POPULATION,
  currentAmount,
  MIN_MARCH_HOURS,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const HOUR = 3_600_000;
const STARTS = Date.UTC(2026, 10, 23, 7); // 09:00 Cairo
const USER = '11111111-1111-4111-8111-111111111111';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';
let seasonId = '';

interface View {
  resources: Record<string, { amount: number; ratePerHour: number; cap: number; updatedAt: number }>;
  capitalRegionId: string;
  militaryPopulation: number;
  armies: {
    id: string;
    status: string;
    regionId: string | null;
    units: Record<string, number>;
    targetRegionId: string | null;
    arrivesAt: number | null;
  }[];
  training: { id: string; unit: string; count: number; status: string; completesAt: number | null }[];
}

const fail = (): never => {
  throw new Error('missing');
};
const stock = (v: View, r: string) => v.resources[r] ?? fail();
const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
const post = (path: string, payload: object) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdomId}${path}`, headers, payload });
const train = (unit: string, count: number) => post('/training', { unit, count });

async function buildBarracks(): Promise<void> {
  const v = await get();
  const res = await post('/builds', { regionId: v.capitalRegionId, type: 'barracks' });
  expect(res.statusCode).toBe(201);
  clock += (buildSeconds('barracks', 1) + 1) * SECOND;
}

async function trainedSpearmen(n: number): Promise<View> {
  await buildBarracks();
  expect((await train('spearman', n)).statusCode).toBe(201);
  clock += (n * 60 + 1) * SECOND;
  return get();
}

async function otherRegionId(): Promise<string> {
  const map = (await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers })).json().map;
  const v = await get();
  const found = map.regions.find(
    (r: { id: string; ownerKingdomId: string }) =>
      r.id !== v.capitalRegionId && r.ownerKingdomId === kingdomId,
  );
  return found.id;
}

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'a',
  }));
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('training', () => {
  it('needs the training building first', async () => {
    const res = await train('spearman', 5);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('no_training_building');
  });

  it('rejects knights (not in this milestone), bad counts and too many soldiers for the population', async () => {
    await buildBarracks();
    expect((await train('knight', 1)).json().error).toBe('unit_unavailable');
    expect((await train('spearman', 0)).statusCode).toBe(400);
    expect((await train('spearman', 501)).json().error).toBe('bad_count');
    // population 40 of 60 -> 20 free; cost is fine, population is not
    expect((await train('spearman', 21)).json().error).toBe('not_enough_population');
  });

  it('charges up front, then puts the units in the capital garrison and bills their upkeep', async () => {
    await buildBarracks();
    const before = await get();
    const wood = currentAmount(stock(before, 'wood'), clock);
    expect((await train('spearman', 10)).statusCode).toBe(201);

    const running = await get();
    expect(running.training[0]).toMatchObject({ unit: 'spearman', count: 10, status: 'in_progress' });
    expect(running.militaryPopulation).toBe(10);
    expect(currentAmount(stock(running, 'wood'), clock)).toBeCloseTo(wood - 200);

    clock += 601 * SECOND;
    const done = await get();
    expect(done.training).toHaveLength(0);
    expect(done.armies).toHaveLength(1);
    expect(done.armies[0]).toMatchObject({
      status: 'stationed',
      regionId: done.capitalRegionId,
      units: { spearman: 10 },
    });
    expect(stock(done, 'food').ratePerHour).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.food - 10 - EATEN);
  });

  it('queues a second order and refunds a cancel', async () => {
    await buildBarracks();
    await train('spearman', 5);
    await train('spearman', 5);
    const v = await get();
    expect(v.training.map((t) => t.status)).toEqual(['in_progress', 'queued']);
    const food = currentAmount(stock(v, 'food'), clock);
    const queued = v.training[1] ?? fail();
    const res = await app.inject({
      method: 'DELETE',
      url: `/kingdoms/${kingdomId}/training/${queued.id}`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    const after = await get();
    expect(after.training).toHaveLength(1);
    expect(currentAmount(stock(after, 'food'), clock)).toBeCloseTo(food + 150);
  });
});

describe('marching', () => {
  it('moves part of the garrison, takes at least 3 hours, keeps the home upkeep inside own land, then stations it', async () => {
    const trained = await trainedSpearmen(10);
    const target = await otherRegionId();
    await db.query("update regions set neutral_garrison = '{}'::jsonb where id = $1", [target]);
    const res = await post('/marches', {
      fromRegionId: trained.capitalRegionId,
      targetRegionId: target,
      units: { spearman: 4 },
    });
    expect(res.statusCode).toBe(201);

    const out = await get();
    const marching = out.armies.find((a) => a.status === 'marching') ?? fail();
    const home = out.armies.find((a) => a.status === 'stationed') ?? fail();
    expect(home.units).toEqual({ spearman: 6 });
    expect(marching.units).toEqual({ spearman: 4 });
    expect((marching.arrivesAt ?? 0) - clock).toBeGreaterThanOrEqual(MIN_MARCH_HOURS * HOUR);
    // The target is one of our own regions, so the marching four still eat the home price (round 2):
    // 6 + 4 = 10 food per hour. Only troops bound for, or standing in, foreign land eat double.
    expect(stock(out, 'food').ratePerHour).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.food - 10 - EATEN);

    clock = (marching.arrivesAt ?? 0) + SECOND;
    const arrived = await get();
    expect(arrived.armies.filter((a) => a.status === 'marching')).toHaveLength(0);
    expect(arrived.armies.find((a) => a.regionId === target)?.units).toEqual({ spearman: 4 });
  });

  it('refuses impossible orders', async () => {
    const trained = await trainedSpearmen(5);
    const target = await otherRegionId();
    const march = (from: string, to: string, units: Record<string, number>) =>
      post('/marches', { fromRegionId: from, targetRegionId: to, units });
    expect((await march(trained.capitalRegionId, target, { spearman: 6 })).json().error).toBe(
      'not_enough_units',
    );
    expect((await march(trained.capitalRegionId, target, {})).json().error).toBe('no_army');
    expect(
      (await march(trained.capitalRegionId, trained.capitalRegionId, { spearman: 1 })).json().error,
    ).toBe('same_region');
    expect((await march(target, trained.capitalRegionId, { spearman: 1 })).json().error).toBe('no_army');
    expect((await march(trained.capitalRegionId, target, { dragon: 1 })).statusCode).toBe(400);
  });

  it('stops the clock during the night truce', async () => {
    const trained = await trainedSpearmen(5);
    clock = Date.UTC(2026, 10, 23, 21, 30); // 23:30 Cairo
    const target = await otherRegionId();
    await post('/marches', {
      fromRegionId: trained.capitalRegionId,
      targetRegionId: target,
      units: { spearman: 5 },
    });
    const marching = (await get()).armies.find((a) => a.status === 'marching') ?? fail();
    // 3 h of walking from 23:30 crosses 01:00, so the clock waits until 09:00 and it lands after 10:30 Cairo
    expect(marching.arrivesAt ?? 0).toBeGreaterThanOrEqual(Date.UTC(2026, 10, 24, 8, 30));
  });
});

/** The starting people eat and pay tax from the first hour. */
const EATEN = STARTING_POPULATION * FOOD_PER_PERSON_PER_HOUR;
