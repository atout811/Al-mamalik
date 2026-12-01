import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { seedActiveSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const NOW = Date.UTC(2026, 10, 22, 12);
const STARTS = Date.UTC(2026, 10, 23, 7);

const users = {
  hesham: '11111111-1111-4111-8111-111111111111',
  omar: '22222222-2222-4222-8222-222222222222',
  sara: '33333333-3333-4333-8333-333333333333',
  nour: '44444444-4444-4444-8444-444444444444',
};

/** Test tokens look like "user:<uuid>". */
const fakeVerifier: TokenVerifier = async (token) => {
  if (!token.startsWith('user:')) throw new Error('bad token');
  return { id: token.slice(5), email: 'player@example.test' };
};

let db: TestDb;
let app: FastifyInstance;
let clock = NOW;

const as = (userId: string) => ({ authorization: `Bearer user:${userId}` });

async function signUp(userId: string, displayName: string) {
  await db.addAuthUser(userId);
  const res = await app.inject({ method: 'PUT', url: '/me', headers: as(userId), payload: { displayName } });
  expect(res.statusCode).toBe(200);
}

beforeEach(async () => {
  clock = NOW;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: fakeVerifier, now: () => clock });
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('auth', () => {
  it('answers /health without a token', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ ok: true, storageHours: 12 });
  });

  it('rejects requests without a token or with a bad one', async () => {
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    const bad = await app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer nope' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json()).toMatchObject({
      error: 'unauthorized',
      details: { code: 'unauthorized', hint: expect.any(String) },
    });
  });
});

describe('profile', () => {
  it('has no player until the profile is saved', async () => {
    await db.addAuthUser(users.hesham);
    const before = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(before.json()).toMatchObject({ player: null, kingdoms: [] });

    await app.inject({
      method: 'PUT',
      url: '/me',
      headers: as(users.hesham),
      payload: { displayName: 'هشام' },
    });
    const after = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(after.json()).toMatchObject({ player: { id: users.hesham, displayName: 'هشام' } });
  });

  it('updates the display name on a second save', async () => {
    await signUp(users.hesham, 'هشام');
    await app.inject({
      method: 'PUT',
      url: '/me',
      headers: as(users.hesham),
      payload: { displayName: 'أبو علي' },
    });
    const me = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(me.json().player.displayName).toBe('أبو علي');
  });

  it('rejects an empty display name', async () => {
    await db.addAuthUser(users.hesham);
    const res = await app.inject({
      method: 'PUT',
      url: '/me',
      headers: as(users.hesham),
      payload: { displayName: ' ' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('bad_request');
  });
});

describe('me', () => {
  it('lists kingdoms in open seasons only', async () => {
    await signUp(users.hesham, 'هشام');
    await signUp(users.omar, 'عمر');
    const { seasonId, kingdoms } = await seedActiveSeason(
      db,
      [
        { id: users.hesham, name: 'الشمال' },
        { id: users.omar, name: 'الجنوب' },
      ],
      STARTS,
    );
    const me = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(me.json().kingdoms).toEqual([{ id: kingdoms[0]?.id, seasonId, name: 'الشمال' }]);
    await db.query("update seasons set status = 'ended' where id = $1", [seasonId]);
    const after = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(after.json().kingdoms).toEqual([]);
  });

  it('has no v1 game routes left', async () => {
    await signUp(users.hesham, 'هشام');
    const res = await app.inject({ method: 'GET', url: '/seasons', headers: as(users.hesham) });
    expect(res.statusCode).toBe(404);
  });
});
