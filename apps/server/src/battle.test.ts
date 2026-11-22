import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildSeconds,
  currentAmount,
  QUEST_REWARDS,
  type Completion,
  type QuestEvidence,
  type ResourceBreakdown,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { settleBattles } from './test/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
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
  regions: { id: string }[];
  battles: { role: string; result: string; captured: boolean }[];
  quests: QuestEvidence;
  results: Completion[];
  resourceBreakdown: ResourceBreakdown;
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
  const found = map.regions.find(
    (r: { id: string; ownerKingdomId: string | null }) => r.ownerKingdomId === null,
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
  await startTestSeason(db, seasonId, STARTS);
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('battles', () => {
  const march = async (units: Record<string, number>, garrison: Record<string, number>) => {
    const trained = await trainedSpearmen(20);
    const target = await otherRegionId();
    await db.query('update regions set neutral_garrison = $2::jsonb where id = $1', [
      target,
      JSON.stringify(garrison),
    ]);
    const res = await post('/marches', {
      fromRegionId: trained.capitalRegionId,
      targetRegionId: target,
      units,
    });
    expect(res.statusCode).toBe(201);
    const m = (await get()).armies.find((a) => a.status === 'marching') ?? fail();
    clock = (m.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, get);
    return { target, capital: trained.capitalRegionId };
  };

  it('beats bandits, stores a report and captures the region', async () => {
    const { target } = await march({ spearman: 20 }, { spearman: 3 });
    const v = await get();
    expect(v.regions.map((r) => r.id)).toContain(target);
    expect(v.battles).toHaveLength(1);
    expect(v.battles[0]).toMatchObject({ role: 'attacker', result: 'attacker_won', captured: true });
    const stationed = v.armies.find((a) => a.regionId === target) ?? fail();
    expect(stationed.units.spearman).toBeGreaterThan(10);
    const g = await db.query<{ neutral_garrison: unknown; owner_kingdom_id: string }>(
      'select neutral_garrison, owner_kingdom_id from regions where id = $1',
      [target],
    );
    expect(g[0]?.owner_kingdom_id).toBe(kingdomId);
    expect(g[0]?.neutral_garrison).toEqual({});
  });

  it('loses to a stronger garrison and the survivors march home', async () => {
    const { target, capital } = await march({ spearman: 5 }, { swordsman: 40 });
    const v = await get();
    expect(v.regions.map((r) => r.id)).not.toContain(target);
    expect(v.battles[0]).toMatchObject({ result: 'defender_won', captured: false });
    expect(v.armies.some((a) => a.regionId === target)).toBe(false);
    const g = await db.query<{ neutral_garrison: Record<string, number> }>(
      'select neutral_garrison from regions where id = $1',
      [target],
    );
    expect(Object.keys(g[0]?.neutral_garrison ?? {})).toContain('swordsman');
    expect(capital).toBeTruthy();
  });

  it('validates and grants each historical quest once and returns the completed action lines', async () => {
    const claim = (quest: string) => post('/quest-claims', { quest });
    expect((await claim('unknown')).statusCode).toBe(400);
    expect((await post('/quest-claims', { quest: 'farm', reward: { wood: 9000 } })).statusCode).toBe(400);
    expect((await claim('farm')).json().error).toBe('quest_incomplete');
    const outsider = await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/quest-claims`,
      headers: { authorization: 'Bearer user:22222222-2222-4222-8222-222222222222' },
      payload: { quest: 'farm' },
    });
    expect(outsider.statusCode).toBe(404);

    const v = await get();
    const farmLand = v.regions.find((r) => r.id !== v.capitalRegionId) ?? fail();
    await db.query("update regions set terrain = 'plains' where id = $1", [farmLand.id]);
    expect((await post('/builds', { regionId: farmLand.id, type: 'farm' })).statusCode).toBe(201);
    expect((await claim('farm')).json().error).toBe('quest_incomplete');
    clock += (buildSeconds('farm', 1) + 1) * SECOND;
    const before = (await get()).resources.wood ?? fail();
    const [first, retry] = await Promise.all([claim('farm'), claim('farm')]);
    expect([first.statusCode, retry.statusCode]).toEqual([200, 200]);
    expect((await get()).resources.wood?.amount).toBeCloseTo(
      currentAmount(before, clock) + (QUEST_REWARDS.farm.wood ?? 0),
    );
    expect((await get()).quests.claimed).toEqual(['farm']);
    expect((await claim('spearmen')).json().error).toBe('quest_incomplete');

    await buildBarracks();
    expect((await train('spearman', 10)).statusCode).toBe(201);
    expect((await claim('spearmen')).json().error).toBe('quest_incomplete');
    clock += (10 * 60 + 1) * SECOND;
    expect((await claim('spearmen')).statusCode).toBe(200);
    expect((await claim('land')).json().error).toBe('quest_incomplete');
    const target = await otherRegionId();
    await db.query('update regions set neutral_garrison = \'{"spearman": 1}\'::jsonb where id = $1', [
      target,
    ]);
    expect(
      (
        await post('/marches', {
          fromRegionId: v.capitalRegionId,
          targetRegionId: target,
          units: { spearman: 10 },
        })
      ).statusCode,
    ).toBe(201);
    const march = (await get()).armies.find((a) => a.status === 'marching') ?? fail();
    clock = (march.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, get);
    expect((await claim('land')).statusCode).toBe(200);
    const done = await get();
    expect(done.quests).toMatchObject({
      builtFarm: true,
      trainedSpearmen: 10,
      capturedLand: true,
      claimed: ['farm', 'spearmen', 'land'],
    });
    expect(done.results.map((r) => r.line)).toEqual([
      expect.stringContaining('احتليت'),
      expect.stringContaining('التدريب خلص'),
      expect.stringContaining('ثكنة'),
      expect.stringContaining('أكل +50/س'),
    ]);
    expect(done.results).toMatchObject([
      { kind: 'battle', regionId: target, won: true, tookRegion: true },
      { kind: 'train' },
      { kind: 'build', building: 'barracks' },
      { kind: 'build', building: 'farm' },
    ]);
    expect(done.resourceBreakdown.food).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'upkeep', rate: expect.any(Number) })]),
    );
  });
});
