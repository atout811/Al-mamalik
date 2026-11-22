import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { STARTING_RESOURCES } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason, startSeason } from './services/seasons.ts';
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

async function join(userId: string, seasonId: string, kingdomName: string) {
  return app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers: as(userId),
    payload: { kingdomName },
  });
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

describe('seasons', () => {
  let seasonId: string;

  beforeEach(async () => {
    ({ seasonId } = await createSeason(db, {
      name: 'تجريبي',
      seatsMax: 3,
      startsAt: STARTS,
      seed: 's',
    }));
    await signUp(users.hesham, 'هشام');
  });

  it('lists open seasons with player counts', async () => {
    const res = await app.inject({ method: 'GET', url: '/seasons', headers: as(users.hesham) });
    expect(res.json().seasons).toEqual([
      expect.objectContaining({
        id: seasonId,
        name: 'تجريبي',
        playerCount: 0,
        maxPlayers: 3,
        myKingdomId: null,
      }),
    ]);
    expect(res.json().serverNow).toBe(NOW);
  });

  it('founds a kingdom with a capital, two regions, a castle and starting resources', async () => {
    const res = await join(users.hesham, seasonId, 'مملكة الشمال');
    expect(res.statusCode).toBe(201);
    const { kingdomId } = res.json();
    await startTestSeason(db, seasonId, STARTS);
    clock = STARTS;

    const view = await app.inject({
      method: 'GET',
      url: `/kingdoms/${kingdomId}`,
      headers: as(users.hesham),
    });
    expect(view.statusCode).toBe(200);
    const { kingdom } = view.json();
    expect(kingdom.name).toBe('مملكة الشمال');
    expect(kingdom.regions).toHaveLength(3);
    expect(kingdom.regions[0].id).toBe(kingdom.capitalRegionId); // capital listed first
    expect(kingdom.regions.map((r: { terrain: string }) => r.terrain).sort()).toEqual([
      'forest',
      'plains',
      'plains',
    ]);
    expect(kingdom.buildings).toEqual([
      {
        regionId: kingdom.capitalRegionId,
        type: 'castle',
        level: 1,
        col: null,
        row: null,
        outsideWalls: false,
        damage: 0,
        repairUntil: null,
      },
    ]);
    expect(kingdom.resources.food.amount).toBe(STARTING_RESOURCES.food);
    // Joined before the season starts: production is clocked from the start.
    expect(kingdom.resources.food.updatedAt).toBe(STARTS);

    const owned = await db.query<{ neutral_garrison: object }>(
      'select neutral_garrison from regions where owner_kingdom_id = $1',
      [kingdomId],
    );
    for (const r of owned) expect(r.neutral_garrison).toEqual({});

    const list = await app.inject({ method: 'GET', url: '/seasons', headers: as(users.hesham) });
    expect(list.json().seasons[0]).toMatchObject({ playerCount: 3, myKingdomId: kingdomId });
    const me = await app.inject({ method: 'GET', url: '/me', headers: as(users.hesham) });
    expect(me.json().kingdoms).toEqual([{ id: kingdomId, seasonId, name: 'مملكة الشمال' }]);
  });

  it('needs a profile first', async () => {
    await db.addAuthUser(users.omar);
    const res = await join(users.omar, seasonId, 'الجنوب');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: 'profile_required',
      details: { code: 'profile_required', hint: expect.any(String) },
    });
  });

  it('allows one kingdom per player per season', async () => {
    await join(users.hesham, seasonId, 'الشمال');
    const again = await join(users.hesham, seasonId, 'الشمال 2');
    expect(again.json()).toMatchObject({
      error: 'already_joined',
      details: { code: 'already_joined', hint: expect.any(String) },
    });
  });

  it('rejects a kingdom name already used in the season', async () => {
    await signUp(users.omar, 'عمر');
    await join(users.hesham, seasonId, 'الشمال');
    expect((await join(users.omar, seasonId, 'الشمال')).json()).toMatchObject({
      error: 'name_taken',
      details: { code: 'name_taken', hint: expect.any(String) },
    });
  });

  it('rejects bad kingdom names', async () => {
    const res = await join(users.hesham, seasonId, 'x');
    expect(res.statusCode).toBe(400);
  });

  it('gives each player a different slot and refuses once full', async () => {
    await signUp(users.omar, 'عمر');
    await signUp(users.sara, 'سارة');
    await signUp(users.nour, 'نور');
    const results = await Promise.all([
      join(users.hesham, seasonId, 'الشمال'),
      join(users.omar, seasonId, 'الجنوب'),
      join(users.sara, seasonId, 'الشرق'),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201]);
    await startSeason(db, seasonId, STARTS);
    const capitals = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where season_id = $1',
      [seasonId],
    );
    expect(new Set(capitals.map((c) => c.capital_region_id)).size).toBe(3);

    const fourth = await join(users.nour, seasonId, 'الغرب');
    expect(fourth.json()).toMatchObject({
      error: 'season_full',
      details: { code: 'season_full', hint: expect.any(String) },
    });
  });

  it('fills slots in spread order', async () => {
    const { kingdomId } = (await join(users.hesham, seasonId, 'الشمال')).json();
    await startTestSeason(db, seasonId, STARTS);
    const [slot] = await db.query<{ fill_order: number }>(
      'select fill_order from start_slots where kingdom_id = $1',
      [kingdomId],
    );
    expect(slot?.fill_order).toBe(0);
  });

  it('refuses to join an ended season', async () => {
    clock = Date.UTC(2026, 11, 21);
    expect((await join(users.hesham, seasonId, 'الشمال')).json()).toMatchObject({
      error: 'season_closed',
      details: { code: 'season_closed', hint: expect.any(String) },
    });
    const list = await app.inject({ method: 'GET', url: '/seasons', headers: as(users.hesham) });
    expect(list.json().seasons).toEqual([]);
  });

  it('404s on unknown seasons and malformed ids', async () => {
    expect((await join(users.hesham, '99999999-9999-4999-8999-999999999999', 'الشمال')).statusCode).toBe(404);
    expect((await join(users.hesham, 'not-a-uuid', 'الشمال')).statusCode).toBe(404);
  });

  it("does not show one player's kingdom to another", async () => {
    await signUp(users.omar, 'عمر');
    const { kingdomId } = (await join(users.hesham, seasonId, 'الشمال')).json();
    const res = await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers: as(users.omar) });
    expect(res.statusCode).toBe(404);
  });
});
