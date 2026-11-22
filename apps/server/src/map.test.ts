import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { generateMap } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const OUTSIDER = '22222222-2222-4222-8222-222222222222';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (id: string) => ({ authorization: `Bearer user:${id}` });

let db: TestDb;
let app: FastifyInstance;
let seasonId = '';

beforeEach(async () => {
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => STARTS });
  for (const id of [USER, OUTSIDER]) {
    await db.addAuthUser(id);
    await app.inject({ method: 'PUT', url: '/me', headers: as(id), payload: { displayName: 'لاعب' } });
  }
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'm',
  }));
  await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers: as(USER),
    payload: { kingdomName: 'مملكتي' },
  });
  await startTestSeason(db, seasonId, STARTS);
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('GET /seasons/:id/map', () => {
  it('returns every region and edge, with my regions owned and the rest bandit-held', async () => {
    const res = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: as(USER) });
    expect(res.statusCode).toBe(200);
    const { map } = res.json();
    const expected = generateMap(3, 'm');
    expect(map.regions).toHaveLength(expected.regions.length);
    expect(map.edges).toHaveLength(expected.edges.length);

    const mine = map.regions.filter(
      (r: { ownerKingdomId: string | null }) => r.ownerKingdomId === map.myKingdomId,
    );
    expect(mine).toHaveLength(3);
    expect(mine.every((r: { ownerKingdomId: string }) => r.ownerKingdomId === map.myKingdomId)).toBe(true);
    expect(mine.every((r: { banditTroops: number }) => r.banditTroops === 0)).toBe(true);
    expect(mine.filter((r: { isCapital: boolean }) => r.isCapital)).toHaveLength(1);
    expect(map.regions.filter((r: { isCapital: boolean }) => r.isCapital)).toHaveLength(3);

    const citadel = map.regions.find((r: { terrain: string }) => r.terrain === 'great_citadel');
    expect(citadel.ownerKingdomId).toBeNull();
    expect(citadel.banditTroops).toBeGreaterThan(0);
  });

  it('never leaks the exact garrison', async () => {
    const res = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: as(USER) });
    expect(JSON.stringify(res.json())).not.toContain('neutral_garrison');
    expect(JSON.stringify(res.json())).not.toContain('spearman');
  });

  it('is 404 for someone with no kingdom in the season, and 401 without a token', async () => {
    const other = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: as(OUTSIDER) });
    expect(other.statusCode).toBe(404);
    const anon = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map` });
    expect(anon.statusCode).toBe(401);
  });
});

describe('GET /seasons/:id/map scores', () => {
  it('ranks every kingdom with GDD points and returns the season dates', async () => {
    const res = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: as(USER) });
    const { map } = res.json();
    expect(map.scores).toHaveLength(3);
    expect(map.scores[0].rank).toBe(1);
    expect(map.scores[0].points).toBeGreaterThanOrEqual(140);
    expect(map.season.endsAt).toBeGreaterThan(map.season.startsAt);
  });
});
