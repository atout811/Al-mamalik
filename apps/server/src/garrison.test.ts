import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { loadGarrison } from './services/garrison.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let kingdomId = '';

interface View {
  garrison: { wall: object; gate: object; reserve: object; rule: string };
}
const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
const put = (payload: object, h = headers) =>
  app.inject({ method: 'PUT', url: `/kingdoms/${kingdomId}/garrison`, headers: h, payload });

beforeEach(async () => {
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => STARTS });
  await db.addAuthUser(USER);
  await db.addAuthUser(OTHER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'g',
  });
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
  const [k] = await db.query<{ capital_region_id: string; season_id: string }>(
    'select capital_region_id, season_id from kingdoms where id = $1',
    [kingdomId],
  );
  await db.query(
    `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
    [k?.season_id, kingdomId, k?.capital_region_id, JSON.stringify({ spearman: 20, archer: 10 })],
  );
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('garrison', () => {
  it('defaults to everything in the reserve with the default rule', async () => {
    const g = (await get()).garrison;
    expect(g).toEqual({
      wall: {},
      gate: {},
      reserve: { archer: 10, spearman: 20 },
      rule: 'reserve_to_breach',
      posts: [],
      reserveAt: null,
    });
  });

  it('refuses troops the walls cannot hold', async () => {
    const res = await put({ wall: { archer: 5 }, gate: {}, rule: 'knights_sortie' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('garrison_wall_full');
  });

  it('saves a split once pieces exist, derives the reserve, and feeds the sim loader', async () => {
    await db.query(
      `insert into fortifications (kingdom_id, col, row, kind, hp) values
       ($1, 0, 0, 'wall_wood', 300), ($1, 1, 0, 'wall_wood', 300), ($1, 2, 0, 'gate', 400)`,
      [kingdomId],
    );
    const res = await put({ wall: { archer: 8 }, gate: { spearman: 15 }, rule: 'archers_hunt_siege' });
    expect(res.statusCode).toBe(200);
    expect(res.json().kingdom.garrison).toEqual({
      wall: { archer: 8 },
      gate: { spearman: 15 },
      reserve: { archer: 2, spearman: 5 },
      rule: 'archers_hunt_siege',
      posts: [],
      reserveAt: null,
    });
    const g = await loadGarrison(db, kingdomId);
    expect(g.params.archersTargetSiege).toBe(true);
    // troops leave: the saved split shrinks instead of going stale
    await db.query(`update armies set units = '{"spearman": 3}'::jsonb where kingdom_id = $1`, [kingdomId]);
    expect((await get()).garrison).toMatchObject({ wall: {}, gate: { spearman: 3 }, reserve: {} });
  });

  it('keeps where the wall troops stand and where the reserve waits (the plan on the ground)', async () => {
    await db.query(
      `insert into fortifications (kingdom_id, col, row, kind, hp) values
       ($1, 0, 0, 'wall_wood', 300), ($1, 1, 0, 'wall_wood', 300), ($1, 2, 0, 'gate', 400)`,
      [kingdomId],
    );
    const ok = await put({
      wall: { archer: 4 },
      gate: {},
      rule: 'reserve_to_breach',
      posts: [{ col: 1, row: 0 }],
      reserveAt: { col: 9, row: 9 },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().kingdom.garrison).toMatchObject({
      posts: [{ col: 1, row: 0 }],
      reserveAt: { col: 9, row: 9 },
    });
    const g = await loadGarrison(db, kingdomId);
    expect(g.posts).toEqual([{ col: 1, row: 0 }]);
    expect(g.reserveAt).toEqual({ col: 9, row: 9 });
    // a post that is not a wall, and a reserve spot on a wall, are refused
    const bad = await put({ wall: {}, gate: {}, rule: 'reserve_to_breach', posts: [{ col: 2, row: 0 }] });
    expect(bad.json().error).toBe('garrison_bad_post');
    const bad2 = await put({ wall: {}, gate: {}, rule: 'reserve_to_breach', reserveAt: { col: 0, row: 0 } });
    expect(bad2.json().error).toBe('garrison_bad_post');
  });

  it('rejects too many units, bad rule, and other players', async () => {
    expect((await put({ wall: {}, gate: { spearman: 99 }, rule: 'knights_sortie' })).json().error).toBe(
      'garrison_not_enough_units',
    );
    expect((await put({ wall: {}, gate: {}, rule: 'nope' })).json().error).toBe('garrison_bad_rule');
    expect(
      (await put({ wall: {}, gate: {}, rule: 'knights_sortie' }, { authorization: `Bearer user:${OTHER}` }))
        .statusCode,
    ).toBe(404);
  });
});
