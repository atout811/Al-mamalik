import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { autoFormationV6, simulateCombatHex, toCombatV6Side } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { seedActiveSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (id: string) => ({ authorization: `Bearer user:${id}` });

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let battleId = '';

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, appUrl: 'https://game.example/' });
  for (const [id, name] of [
    [A, 'أ'],
    [B, 'ب'],
    [C, 'ج'],
  ] as const) {
    await db.addAuthUser(id);
    await app.inject({ method: 'PUT', url: '/me', headers: as(id), payload: { displayName: name } });
  }
  const { seasonId, kingdoms, neutralRegionId } = await seedActiveSeason(
    db,
    [A, B, C].map((id) => ({ id, name: `مملكة ${id.slice(0, 1)}` })),
    STARTS,
  );
  const att = toCombatV6Side(autoFormationV6({ shieldbearer: 3, swordsman: 3, archer: 3 }), {}, 'attacker');
  const def = toCombatV6Side(autoFormationV6({ shieldbearer: 3, halberdier: 3, archer: 3 }), {}, 'defender');
  const { log } = simulateCombatHex({ attacker: att, defender: def, terrain: 'forest', seed: 'x' });
  const [b] = await db.query<{ id: string }>(
    `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, goal, result,
       effect, seed, sim_version, log, fought_at)
     values ($1, $2, $3, $4, 'raid', 'attacker',
       '{"loot":{"food":40},"stockLeft":{"food":999}}', 'very-secret-seed', 11, $5::jsonb, now())
     returning id`,
    [seasonId, neutralRegionId, kingdoms[0]?.id, kingdoms[1]?.id, JSON.stringify(log)],
  );
  battleId = b?.id ?? '';
});
afterEach(() => db.close());

const share = (id: string) =>
  app.inject({ method: 'POST', url: `/battles/${battleId}/share`, headers: as(id) });

describe('battle share links', () => {
  it('only the two sides may create; a third player gets 404, no login gets 401', async () => {
    expect((await share(C)).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/battles/${battleId}/share` })).statusCode).toBe(401);
    expect((await share(A)).statusCode).toBe(200);
    expect((await share(B)).statusCode).toBe(200);
  });

  it('is idempotent, public without login, and exposes only the report fields', async () => {
    const t1 = (await share(A)).json().token as string;
    expect(t1).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect((await share(B)).json().token).toBe(t1);
    const res = await app.inject({ method: 'GET', url: `/shared/${t1}` });
    expect(res.statusCode).toBe(200);
    const b = res.json().battle;
    expect(Object.keys(b).sort()).toEqual(
      [
        'attacker',
        'defender',
        'effect',
        'foughtAt',
        'goal',
        'id',
        'kind',
        'log',
        'regionName',
        'winner',
      ].sort(),
    );
    expect(b.winner).toBe('attacker');
    expect(b.attacker).toEqual({ name: 'مملكة 1', color: 0 });
    expect(b.effect).toEqual({ loot: { food: 40 } });
    expect(b.log.sim_version).toBe(11);
    expect(res.body).not.toContain('very-secret-seed');
    expect(res.body).not.toContain('stockLeft');
  });

  it('revoking kills the link and a new one differs', async () => {
    const t1 = (await share(A)).json().token as string;
    expect(
      (await app.inject({ method: 'DELETE', url: `/battles/${battleId}/share`, headers: as(C) })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'DELETE', url: `/battles/${battleId}/share`, headers: as(B) })).statusCode,
    ).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/shared/${t1}` })).statusCode).toBe(404);
    expect((await share(A)).json().token).not.toBe(t1);
  });

  it('rejects malformed and unknown tokens with 404', async () => {
    expect((await app.inject({ method: 'GET', url: '/shared/abc' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/shared/${'a'.repeat(32)}` })).statusCode).toBe(404);
  });

  it('preview page has Open Graph tags and redirects to the app', async () => {
    const t = (await share(A)).json().token as string;
    const res = await app.inject({ method: 'GET', url: `/s/${t}` });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('og:title');
    expect(res.body).toContain('اتفرج على المعركة');
    expect(res.body).toContain(`https://game.example/?share=${t}`);
  });

  it('rate limits the public route per IP', async () => {
    let last = 0;
    for (let i = 0; i < 61; i++)
      last = (await app.inject({ method: 'GET', url: `/shared/${'a'.repeat(32)}` })).statusCode;
    expect(last).toBe(429);
    clock += 61_000;
    expect((await app.inject({ method: 'GET', url: `/shared/${'a'.repeat(32)}` })).statusCode).toBe(404);
  });
});
