import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { currentAmount, FORT_BATCH_BASE_SECONDS, FORTS } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';

interface View {
  resources: Record<string, { amount: number; ratePerHour: number; cap: number; updatedAt: number }>;
  fort: {
    pieces: { kind: string; col: number; row: number; hp: number }[];
    order: { id: string; completesAt: number } | null;
  };
}
const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
const edit = (payload: object, h = headers) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdomId}/fortifications`, headers: h, payload });
const wood = async () => currentAmount((await get()).resources['wood'] as never, clock);

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await db.addAuthUser(OTHER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'f',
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

describe('fortifications', () => {
  it('charges, times, then builds the pieces', async () => {
    const res = await edit({
      place: [
        { kind: 'wall_wood', col: 0, row: 0 },
        { kind: 'wall_wood', col: 1, row: 0 },
      ],
    });
    expect(res.statusCode).toBe(201);
    const running = await get();
    expect(running.fort.pieces).toHaveLength(0);
    const secs = FORT_BATCH_BASE_SECONDS + 2 * FORTS.wall_wood.buildSeconds;
    expect(running.fort.order?.completesAt).toBe(STARTS + secs * SECOND);
    expect(await wood()).toBeCloseTo(600 - 16);

    clock = STARTS + (secs + 1) * SECOND;
    const done = await get();
    expect(done.fort.order).toBeNull();
    expect(done.fort.pieces).toEqual([
      { kind: 'wall_wood', col: 0, row: 0, hp: 300, repairUntil: null },
      { kind: 'wall_wood', col: 1, row: 0, hp: 300, repairUntil: null },
    ]);
  });

  it('refuses a second batch while one runs, and cancel refunds', async () => {
    await edit({ place: [{ kind: 'wall_wood', col: 0, row: 0 }] });
    const busy = await edit({ place: [{ kind: 'wall_wood', col: 1, row: 0 }] });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().error).toBe('fort_busy');
    const del = await app.inject({
      method: 'DELETE',
      url: `/kingdoms/${kingdomId}/fortifications/order`,
      headers,
    });
    expect(del.statusCode).toBe(200);
    expect((await get()).fort.order).toBeNull();
    expect(await wood()).toBeCloseTo(600);
    clock += 10_000_000;
    expect((await get()).fort.pieces).toHaveLength(0);
  });

  it('validates with the shared rules and charges nothing on failure', async () => {
    const bad = await edit({ place: [{ kind: 'gate', col: 0, row: 0 }] });
    expect(bad.json().error).toBe('fort_needs_wall');
    const onB = await edit({ place: [{ kind: 'wall_wood', col: 9, row: 9 }] });
    expect(onB.json().error).toBe('fort_on_building');
    const walls = Array.from({ length: 60 }, (_, i) => ({
      kind: 'wall_wood',
      col: i % 20,
      row: i < 20 ? 0 : i < 40 ? 19 : 18,
    }));
    const towers = [3, 4, 5, 6, 7, 8].map((col) => ({ kind: 'tower', col, row: 17 }));
    const poor = await edit({ place: [...walls, ...towers] });
    expect(poor.json().error).toBe('not_enough_resources');
    expect(await wood()).toBeCloseTo(600);
  });

  it('demolishes at once and only your own kingdom', async () => {
    await edit({ place: [{ kind: 'wall_wood', col: 0, row: 0 }] });
    clock += 100 * SECOND;
    expect((await get()).fort.pieces).toHaveLength(1);
    const other = await edit({ remove: [{ col: 0, row: 0 }] }, { authorization: `Bearer user:${OTHER}` });
    expect(other.statusCode).toBe(404);
    const r = await edit({ remove: [{ col: 0, row: 0 }] });
    expect(r.statusCode).toBe(201);
    expect((await get()).fort.pieces).toHaveLength(0);
  });

  it('rejects malformed bodies', async () => {
    expect((await edit({ place: [{ kind: 'wall_wood', col: 99, row: 0 }] })).statusCode).toBe(400);
  });
});
