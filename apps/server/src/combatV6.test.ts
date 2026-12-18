/**
 * Combat V6 data model (step 2): the `combatV6` season flag (exclusive with V2..V5), the seven V6 unit types in
 * training (old units refused in V6 seasons and V6-only units refused in old seasons), and kingdom-wide per-type
 * levels with the upgrade command and its scheduled event.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  V6_TRAIN,
  V6_UNITS,
  V6_UPGRADES,
  V6_UPGRADE_STEPS,
  planTrain,
  planUpgrade,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const MIN = 60_000;
const HOUR = 60 * MIN;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
afterEach(async () => {
  await db?.close();
  db = undefined as unknown as TestDb;
});

async function setup(settings: Record<string, unknown>, start = true): Promise<void> {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-v6' });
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
  const res = await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1, ...settings },
  });
  expect(res.statusCode).toBe(200);
  if (start) await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
}

const post = (path: string, payload: object = {}) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(A), payload });
const levels = async () =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/units/levels`, headers: as(A) })).json() as {
    levels: Record<string, number>;
    upgrade: { unit: string; toLevel: number } | null;
  };

async function capitalWithBarracks(): Promise<{ regionId: string; kingdomId: string }> {
  const map = (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(A) })).json()
    .map as SeasonMapView;
  const me = map.kingdoms.find((k) => k.id === map.myKingdomId);
  const regionId = me?.capitalRegionId ?? '';
  const res = await post('build/slot', { regionId, position: 1, building: 'barracks' });
  expect(res.statusCode).toBe(200);
  clock += 11 * MIN;
  await processDueEvents(db, clock, {});
  return { regionId, kingdomId: map.myKingdomId ?? '' };
}

const richStock = (kingdomId: string) =>
  db.query(
    `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
       stone_amount = 4000, food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, stone_cap = 9000,
       resources_updated_at = $2 where id = $1`,
    [kingdomId, new Date(clock).toISOString()],
  );

describe('combatV6 flag', () => {
  it('is exclusive with V2..V5 in both directions', async () => {
    await setup({ combatV5: true }, false);
    const set = async (payload: object) =>
      (await app.inject({ method: 'POST', url: `/rooms/${roomId}/settings`, headers: as(A), payload })).json()
        .room.season;
    const s = await set({ combatV6: true });
    expect(s.combatV6).toBe(true);
    expect(s.combatV5).toBeUndefined();
    const t = await set({ combatV4: true });
    expect(t.combatV4).toBe(true);
    expect(t.combatV6).toBeUndefined();
    const u = await set({ combatV6: false });
    expect(u.combatV6).toBeUndefined();
  });

  it('rejects a non-boolean flag', async () => {
    await setup({}, false);
    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${roomId}/settings`,
      headers: as(A),
      payload: { combatV6: 'yes' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('V6 training', () => {
  it('shared rules: V6 seasons take only the seven V6 types, old seasons never the four V6-only ones', () => {
    const base = { regionOwned: true, barracksLevel: 1, count: 1, running: false, waiting: 0 } as const;
    for (const u of V6_UNITS) expect(planTrain({ ...base, unit: u, combatV6: true }).ok).toBe(true);
    for (const u of ['levy', 'spearman', 'healer', 'catapult'])
      expect(planTrain({ ...base, unit: u, combatV6: true })).toEqual({
        ok: false,
        error: 'unit_unavailable',
      });
    for (const u of ['shieldbearer', 'halberdier', 'sapper', 'hakim'])
      expect(planTrain({ ...base, unit: u, combatV3: true, combatV4: true, combatV5: true })).toEqual({
        ok: false,
        error: 'unit_unavailable',
      });
    // the shared ids use the V6 numbers only in a V6 season
    const v6 = planTrain({ ...base, unit: 'swordsman', combatV6: true, count: 10 });
    const old = planTrain({ ...base, unit: 'swordsman', count: 10 });
    expect(v6.ok && v6.cost).toEqual({ food: 140, iron: 80 });
    expect(old.ok && old.cost).toEqual({ food: 180, iron: 100 });
  });

  it('a V6 season trains a V6 unit into the garrison and refuses old units', async () => {
    await setup({ combatV6: true });
    const { regionId, kingdomId } = await capitalWithBarracks();
    await richStock(kingdomId);
    for (const unit of ['levy', 'spearman', 'healer'])
      expect((await post('train', { regionId, unit, count: 2 })).json().error).toBe('unit_unavailable');
    const res = await post('train', { regionId, unit: 'hakim', count: 3 });
    expect(res.statusCode).toBe(200);
    clock += Math.ceil(V6_TRAIN.hakim.seconds * 3 * 1000) + MIN;
    await processDueEvents(db, clock, {});
    const rows = await db.query<{ unit_type: string; count: number }>(
      'select unit_type, count from garrisons where region_id = $1 and count > 0',
      [regionId],
    );
    expect(rows.find((r) => r.unit_type === 'hakim')?.count).toBe(3);
  });

  it('an old season refuses the V6-only units', async () => {
    await setup({ combatV5: true });
    const { regionId, kingdomId } = await capitalWithBarracks();
    await richStock(kingdomId);
    for (const unit of ['shieldbearer', 'halberdier', 'sapper', 'hakim'])
      expect((await post('train', { regionId, unit, count: 1 })).json().error).toBe('unit_unavailable');
    expect((await post('train', { regionId, unit: 'archer', count: 1 })).statusCode).toBe(200);
  });
});

describe('V6 unit levels', () => {
  it('plans the three steps with growing cost and time, and stops at level 4', () => {
    const up = (level: number) => planUpgrade({ combatV6: true, unit: 'archer', level, running: false });
    const costs = [1, 2, 3].map((l) => {
      const p = up(l);
      return p.ok ? p : null;
    });
    expect(costs.map((p) => p?.toLevel)).toEqual([2, 3, 4]);
    expect(costs[2]?.cost.iron).toBe((V6_UPGRADES.archer.cost.iron ?? 0) * (V6_UPGRADE_STEPS[2]?.cost ?? 0));
    expect(costs[1]?.durationMs).toBe(V6_UPGRADES.archer.seconds * (V6_UPGRADE_STEPS[1]?.time ?? 0) * 1000);
    expect(up(4)).toEqual({ ok: false, error: 'max_level' });
    expect(planUpgrade({ combatV6: false, unit: 'archer', level: 1, running: false })).toEqual({
      ok: false,
      error: 'not_combat_v6',
    });
    expect(planUpgrade({ combatV6: true, unit: 'levy', level: 1, running: false })).toEqual({
      ok: false,
      error: 'unit_unavailable',
    });
    expect(planUpgrade({ combatV6: true, unit: 'archer', level: 1, running: true })).toEqual({
      ok: false,
      error: 'upgrade_in_progress',
    });
  });

  it('starts at level 1, upgrades by event, runs one at a time and is idempotent', async () => {
    await setup({ combatV6: true });
    const { kingdomId } = await capitalWithBarracks();
    await richStock(kingdomId);
    expect((await levels()).levels).toEqual(Object.fromEntries(V6_UNITS.map((u) => [u, 1])));
    const before = Number(
      (
        await db.query<{ iron_amount: string }>('select iron_amount from kingdoms where id = $1', [kingdomId])
      )[0]?.iron_amount,
    );
    expect((await post('units/upgrade', { unit: 'cavalry' })).statusCode).toBe(200);
    const after = Number(
      (
        await db.query<{ iron_amount: string }>('select iron_amount from kingdoms where id = $1', [kingdomId])
      )[0]?.iron_amount,
    );
    expect(before - after).toBeCloseTo(V6_UPGRADES.cavalry.cost.iron ?? 0, 0);
    expect((await levels()).upgrade).toMatchObject({ unit: 'cavalry', toLevel: 2 });
    // one at a time per kingdom
    expect((await post('units/upgrade', { unit: 'archer' })).json().error).toBe('upgrade_in_progress');
    // not finished yet
    clock += V6_UPGRADES.cavalry.seconds * 1000 - MIN;
    await processDueEvents(db, clock, {});
    expect((await levels()).levels['cavalry']).toBe(1);
    clock += 2 * MIN;
    await processDueEvents(db, clock, {});
    const done = await levels();
    expect(done.levels['cavalry']).toBe(2);
    expect(done.levels['archer']).toBe(1);
    expect(done.upgrade).toBeNull();
    // replaying the handler changes nothing
    const { completeUnitUpgrade } = await import('./services/unitLevels.ts');
    await db.transaction((tx) => completeUnitUpgrade(tx, { upgradeId: id(99) }, clock));
    expect((await levels()).levels['cavalry']).toBe(2);
    // next step: level 2 -> 3, then it can be queued again
    expect((await post('units/upgrade', { unit: 'cavalry' })).statusCode).toBe(200);
    clock += V6_UPGRADES.cavalry.seconds * (V6_UPGRADE_STEPS[1]?.time ?? 0) * 1000 + MIN;
    await processDueEvents(db, clock, {});
    expect((await levels()).levels['cavalry']).toBe(3);
    void HOUR;
  });

  it('refuses an old unit, a bad body, too little stock and a non-V6 season', async () => {
    await setup({ combatV6: true });
    const { kingdomId } = await capitalWithBarracks();
    expect((await post('units/upgrade', { unit: 'levy' })).statusCode).toBe(400);
    await db.query('update kingdoms set food_amount = 0, resources_updated_at = $2 where id = $1', [
      kingdomId,
      new Date(clock).toISOString(),
    ]);
    expect((await post('units/upgrade', { unit: 'archer' })).json().error).toBe('not_enough_resources');
    await db.close();
    db = undefined as unknown as TestDb;
    await setup({ combatV5: true });
    await capitalWithBarracks();
    expect((await post('units/upgrade', { unit: 'archer' })).json().error).toBe('not_combat_v6');
  });
});
