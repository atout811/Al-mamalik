/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests pick known deposits and slots */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildCost,
  buildSeconds,
  currentAmount,
  CAPITAL_BASE_RATE_PER_HOUR,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyUpkeep,
  FOOD_PER_PERSON_PER_HOUR,
  STARTING_POPULATION,
  STARTING_ARMY,
  MS_PER_HOUR,
  checkPlacement,
  buildCity,
  suggestSpot,
  generateDeposits,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';

interface View {
  resources: Record<string, { amount: number; ratePerHour: number; cap: number; updatedAt: number }>;
  regions: { id: string; terrain: string }[];
  capitalRegionId: string;
  buildings: {
    regionId: string;
    type: string;
    level: number;
    col: number | null;
    row: number | null;
    outsideWalls: boolean;
  }[];
  queue: {
    id: string;
    type: string;
    status: string;
    position: number | null;
    completesAt: number | null;
    col: number | null;
    row: number | null;
  }[];
}

const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;

const build = (regionId: string, type: string, spot?: { col: number; row: number }) =>
  app.inject({
    method: 'POST',
    url: `/kingdoms/${kingdomId}/builds`,
    headers,
    payload: { regionId, type, ...spot },
  });

const regionOf = (v: View, terrain: string) => {
  const found = v.regions.find((r) => r.terrain === terrain && r.id !== v.capitalRegionId);
  if (!found) throw new Error(`no ${terrain} region`);
  return found.id;
};

const amountOf = (v: View, r: string) => {
  const s = v.resources[r];
  if (!s) throw new Error(r);
  return currentAmount(s, clock);
};

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'b',
  });
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS);
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('building', () => {
  it('charges the cost, runs the timer, then adds the building and its production', async () => {
    const before = await get();
    const res = await build(regionOf(before, 'plains'), 'farm');
    expect(res.statusCode).toBe(201);

    const running = await get();
    expect(running.queue).toHaveLength(1);
    expect(running.queue[0]).toMatchObject({ type: 'farm', status: 'in_progress' });
    expect(running.queue[0]?.completesAt).toBe(STARTS + buildSeconds('farm', 1) * SECOND);
    const cost = buildCost('farm', 1);
    expect(amountOf(running, 'wood')).toBeCloseTo(600 - (cost.wood ?? 0));
    expect(amountOf(running, 'food')).toBeCloseTo(600 - (cost.food ?? 0));

    clock = STARTS + (buildSeconds('farm', 1) + 1) * SECOND;
    const done = await get();
    expect(done.queue).toHaveLength(0);
    expect(done.buildings).toContainEqual({
      regionId: regionOf(before, 'plains'),
      type: 'farm',
      level: 1,
      col: null,
      row: null,
      outsideWalls: false,
      damage: 0,
      repairUntil: null,
    });
    expect(done.resources['food']?.ratePerHour).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.food + 50 - EATEN);
  });

  it('settles production up to the completion time, even when processed much later', async () => {
    const v = await get();
    await build(regionOf(v, 'plains'), 'farm');
    const seconds = buildSeconds('farm', 1);
    const foodAfterPaying = amountOf(await get(), 'food');

    clock = STARTS + 2 * MS_PER_HOUR;
    const late = await get();
    const state = late.resources['food'];
    expect(state?.updatedAt).toBe(STARTS + seconds * SECOND);
    // 'amount' is food at completion: paid-for stock plus base production only.
    expect(state?.amount).toBeCloseTo(
      foodAfterPaying + ((CAPITAL_BASE_RATE_PER_HOUR.food - EATEN) * seconds) / 3600,
      3,
    );
  });

  it('queues a third build, starts it when a slot frees, and refuses a sixth', async () => {
    const v = await get();
    const plains = regionOf(v, 'plains');
    const forest = regionOf(v, 'forest');
    expect((await build(plains, 'farm')).statusCode).toBe(201);
    expect((await build(forest, 'woodcutter')).statusCode).toBe(201);
    expect((await build(v.capitalRegionId, 'houses')).statusCode).toBe(201);

    const queued = (await get()).queue;
    expect(queued.map((q) => q.status)).toEqual(['in_progress', 'in_progress', 'queued']);

    clock = STARTS + (buildSeconds('farm', 1) + 1) * SECOND; // farm and woodcutter (both 60 s) done
    const after = await get();
    expect(after.queue).toHaveLength(1);
    expect(after.queue[0]).toMatchObject({ type: 'houses', status: 'in_progress' });
    // Started the moment the slot freed (60 s in), not when the player looked.
    expect(after.queue[0]?.completesAt).toBe(STARTS + (60 + buildSeconds('houses', 1)) * SECOND);
  });

  it('refuses a build when the queue is full', async () => {
    const v = await get();
    const cap = v.capitalRegionId;
    await build(regionOf(v, 'plains'), 'farm');
    await build(regionOf(v, 'forest'), 'woodcutter');
    await build(cap, 'houses');
    await build(cap, 'storehouse');
    await build(cap, 'granary');
    const full = await build(cap, 'castle');
    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({
      error: 'queue_full',
      details: { code: 'queue_full', hint: expect.any(String) },
    });
  });

  it('rejects bad commands with clear codes and leaves resources alone', async () => {
    const v = await get();
    const wood0 = amountOf(v, 'wood');
    const err = async (regionId: string, type: string) => (await build(regionId, type)).json();
    expect(await err(regionOf(v, 'plains'), 'woodcutter')).toMatchObject({
      error: 'no_production_here',
      details: {
        code: 'no_production_here',
        need: ['any', 'forest'],
        have: ['region', 'plains'],
        hint: expect.any(String),
      },
    });
    expect(await err(regionOf(v, 'plains'), 'barracks')).toMatchObject({
      error: 'wrong_location',
      details: { code: 'wrong_location', hint: expect.any(String) },
    });
    expect(await err(v.capitalRegionId, 'stable')).toMatchObject({
      error: 'building_unavailable',
      details: { code: 'building_unavailable', hint: expect.any(String) },
    });
    expect(amountOf(await get(), 'wood')).toBeCloseTo(wood0);
  });

  it('blocks an upgrade above the castle level', async () => {
    const v = await get();
    const plains = regionOf(v, 'plains');
    await build(plains, 'farm');
    clock += 120 * SECOND;
    const res = await build(plains, 'farm');
    expect(res.json()).toMatchObject({
      error: 'castle_level_too_low',
      details: {
        code: 'castle_level_too_low',
        need: { castle: 2 },
        have: { castle: 1 },
        hint: expect.any(String),
      },
    });
  });

  it('refuses when the player cannot afford it', async () => {
    const v = await get();
    await build(v.capitalRegionId, 'castle'); // 320 wood, 320 stone, 160 gold
    expect((await build(v.capitalRegionId, 'barracks')).statusCode).toBe(201); // 130 wood, 20 stone left
    const broke = await build(v.capitalRegionId, 'archery_range'); // needs 180 wood, 40 stone
    expect(broke.statusCode).toBe(409);
    expect(broke.json()).toMatchObject({
      error: 'not_enough_resources',
      details: {
        code: 'not_enough_resources',
        need: { wood: 180, stone: 40 },
        have: { wood: 130, stone: 20 },
        hint: expect.any(String),
      },
    });
    expect((await get()).queue).toHaveLength(2);
  });

  it("won't build before the season starts, in someone else's region, or for another player", async () => {
    clock = STARTS - SECOND;
    const v = await get();
    expect((await build(regionOf(v, 'plains'), 'farm')).json()).toMatchObject({
      error: 'season_not_started',
      details: { code: 'season_not_started', hint: expect.any(String) },
    });

    clock = STARTS;
    const [other] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id is null limit 1',
    );
    expect((await build(other?.id ?? '', 'farm')).statusCode).toBe(404);

    const stranger = '99999999-9999-4999-8999-999999999999';
    await db.addAuthUser(stranger);
    await app.inject({
      method: 'PUT',
      url: '/me',
      headers: { authorization: `Bearer user:${stranger}` },
      payload: { displayName: 'x' },
    });
    const res = await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/builds`,
      headers: { authorization: `Bearer user:${stranger}` },
      payload: { regionId: regionOf(v, 'plains'), type: 'farm' },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('cancelling', () => {
  it('refunds in full and promotes the next waiting build', async () => {
    const v = await get();
    const cap = v.capitalRegionId;
    await build(regionOf(v, 'plains'), 'farm');
    await build(regionOf(v, 'forest'), 'woodcutter');
    await build(cap, 'houses');
    const afterThree = await get();
    const farm = afterThree.queue.find((q) => q.type === 'farm');
    const wood0 = amountOf(afterThree, 'wood');

    const res = await app.inject({
      method: 'DELETE',
      url: `/kingdoms/${kingdomId}/builds/${farm?.id}`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    const view = res.json().kingdom as View;
    expect(amountOf(view, 'wood')).toBeCloseTo(wood0 + (buildCost('farm', 1).wood ?? 0));
    expect(view.queue.map((q) => [q.type, q.status])).toEqual([
      ['woodcutter', 'in_progress'],
      ['houses', 'in_progress'],
    ]);

    // The cancelled farm's event must never build anything.
    clock = STARTS + 3600 * SECOND;
    expect((await get()).buildings.some((b) => b.type === 'farm')).toBe(false);
  });

  it('cannot cancel a finished build or someone else’s entry', async () => {
    const v = await get();
    await build(regionOf(v, 'plains'), 'farm');
    const id = (await get()).queue[0]?.id;
    clock += 3600 * SECOND;
    const res = await app.inject({ method: 'DELETE', url: `/kingdoms/${kingdomId}/builds/${id}`, headers });
    // It finished, so say so (round 2) instead of "not found".
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('order_finished');
    const gone = await app.inject({
      method: 'DELETE',
      url: `/kingdoms/${kingdomId}/builds/00000000-0000-4000-8000-000000000000`,
      headers,
    });
    expect(gone.statusCode).toBe(404);
  });
});

describe('capital deposits and placement', () => {
  const place = async (type: string, spot?: { col: number; row: number }) => {
    const v = await get();
    return build(v.capitalRegionId, type, spot);
  };

  it('builds a woodcutter on its deposit, stores the spot and folds the placement factor into the rate', async () => {
    const deposits = generateDeposits(kingdomId);
    const forest = deposits.find((d) => d.kind === 'forest' && !d.outer)!;
    const spot = { col: forest.col, row: forest.row };
    // No wall is drawn yet, so nothing stands inside one.
    const ctx = { deposits, others: [], builtTypes: new Set<string>(), enclosed: new Set<string>() };
    const check = checkPlacement('woodcutter', spot, ctx);
    expect(check.ok).toBe(true);
    const res = await place('woodcutter', spot);
    expect(res.statusCode).toBe(201);
    expect((await get()).queue[0]).toMatchObject({ type: 'woodcutter', col: spot.col, row: spot.row });
    clock += (buildSeconds('woodcutter', 1) + 1) * SECOND;
    const done = await get();
    const wc = done.buildings.find((b) => b.type === 'woodcutter');
    expect(wc).toMatchObject({ col: spot.col, row: spot.row, outsideWalls: true });
    const factor = checkPlacement('woodcutter', spot, { ...ctx, builtTypes: new Set(['woodcutter']) });
    if (!factor.ok) throw new Error('placement');
    expect(done.resources['wood']?.ratePerHour).toBeCloseTo(
      CAPITAL_BASE_RATE_PER_HOUR.wood + 40 * factor.factors.total,
      4,
    );
  });

  it('marks a building outside the walls so a later raid can reach it', async () => {
    const deposits = generateDeposits(kingdomId);
    const outer = deposits.find((d) => d.kind === 'forest' && d.outer)!;
    const res = await place('woodcutter', { col: outer.col, row: outer.row });
    expect(res.statusCode).toBe(201);
    clock += (buildSeconds('woodcutter', 1) + 1) * SECOND;
    const wc = (await get()).buildings.find((b) => b.type === 'woodcutter');
    expect(wc?.outsideWalls).toBe(true);
  });

  it('refuses spots far from the deposit, on other buildings, or out of bounds, charging nothing', async () => {
    const v = await get();
    const wood0 = amountOf(v, 'wood');
    expect((await place('mine', { col: 8, row: 8 })).json().error).toBe('blocked_by_building');
    expect((await place('mine', { col: 19, row: 19 })).json().error).toBe('out_of_bounds');
    const deposits = generateDeposits(kingdomId);
    let far: { col: number; row: number } | undefined;
    for (let row = 0; row < 19 && !far; row++) {
      for (let col = 0; col < 19 && !far; col++) {
        const c = checkPlacement('mine', { col, row }, { deposits, others: [], builtTypes: new Set() });
        if (!c.ok && c.error === 'no_deposit_near') far = { col, row };
      }
    }
    expect((await place('mine', far)).json().error).toBe('no_deposit_near');
    expect(amountOf(await get(), 'wood')).toBeCloseTo(wood0);
  });

  it('uses the default layout when no spot is given', async () => {
    // The server picks the best legal spot on the capital as it stands (only the castle so far).
    const expected = suggestSpot('quarry', buildCity(kingdomId, [{ type: 'castle', level: 1 }]))!;
    expect((await place('quarry')).statusCode).toBe(201);
    expect((await get()).queue[0]).toMatchObject({ type: 'quarry', col: expected.col, row: expected.row });
  });
});

/** The starting people eat and pay tax from the first hour. */
const EATEN =
  STARTING_POPULATION * FOOD_PER_PERSON_PER_HOUR +
  armyUpkeep(STARTING_ARMY, false, ARMY_ABROAD_UPKEEP_MULTIPLIER).food;
