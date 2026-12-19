/**
 * Combat V6 formations (step 3): region defence of 12 + reserve up to 18, attack army up to 12, templates, V6 ids
 * only in V6 seasons, no home-guard levy, and the V6 wage table in upkeep.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  V6_TRAIN,
  simulateCombatV6,
  toCombatV6Side,
  upkeepPerHour,
  type RegionFormationViewV6,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { resolveArmyAttackV6, resolveRegionDefenceV6 } from './services/formationsV6.ts';
import { kingdomUpkeep } from './services/upkeep.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const MIN = 60_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let home = '';
let target = '';

async function setup(flag: 'combatV6' | 'combatV5'): Promise<void> {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-v6f' });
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
  await post('settings', { days: 21, speed: 1, [flag]: true });
  await post('start');
  const map = (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(A) })).json()
    .map as SeasonMapView;
  kA = map.myKingdomId ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.id, o.id limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neutral neighbour');
  home = pair.mine;
  target = pair.other;
}
afterEach(async () => {
  await db?.close();
});

const post = (path: string, payload: object = {}) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(A), payload });
const put = (path: string, payload: object = {}) =>
  app.inject({ method: 'PUT', url: `/rooms/${roomId}/${path}`, headers: as(A), payload });
const get = (path: string) => app.inject({ method: 'GET', url: `/rooms/${roomId}/${path}`, headers: as(A) });

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
const view = async () => (await get(`regions/${home}/formation`)).json().formation as RegionFormationViewV6;
const total = (c: Record<string, number | undefined>) =>
  Object.values(c).reduce((n: number, v) => n + (v ?? 0), 0);

describe('V6 region formation: 12 fight, up to 6 wait (18 in the barracks)', () => {
  it('shows 12 fighters and a reserve of 6 for a garrison of 18', async () => {
    await setup('combatV6');
    await setGarrison(home, { shieldbearer: 6, swordsman: 4, archer: 5, hakim: 3 });
    const v = await view();
    expect(v.combat).toBe('v6');
    expect(v.garrisonMax).toBe(18);
    expect(v.fighters).toHaveLength(12);
    expect(total(v.reserve)).toBe(6);
    expect(total(v.garrison)).toBe(18);
    expect(v.source).toBe('auto');
  });

  it('saves a hand-placed formation, keeps it as is, and fills new fighters into free slots', async () => {
    await setup('combatV6');
    await setGarrison(home, { swordsman: 2, archer: 1 });
    const fighters = [
      { unit: 'swordsman', x: 40, y: 70, stance: 'hold' },
      { unit: 'archer', x: 20, y: 40 },
    ];
    expect((await put(`regions/${home}/formation`, { fighters })).statusCode).toBe(200);
    let v = await view();
    expect(v.source).toBe('saved');
    expect(v.fighters).toHaveLength(3);
    expect(v.fighters[0]).toMatchObject({ unit: 'swordsman', x: 40, y: 70, stance: 'hold' });
    await setGarrison(home, { swordsman: 2, archer: 1, hakim: 1 });
    v = await view();
    expect(v.fighters).toHaveLength(4);
    expect(v.fighters.slice(0, 2)).toMatchObject([
      { x: 40, y: 70 },
      { x: 20, y: 40 },
    ]);
  });

  it('refuses 13, overlap, outside the zone, more than you have, and the old cell shape', async () => {
    await setup('combatV6');
    await setGarrison(home, { swordsman: 14 });
    const row = (i: number) => ({ unit: 'swordsman', x: 4 + (i % 4) * 22, y: 10 + Math.floor(i / 4) * 14 });
    expect(
      (await put(`regions/${home}/formation`, { fighters: Array.from({ length: 13 }, (_, i) => row(i)) }))
        .statusCode,
    ).toBe(400);
    const bad = async (fighters: object[]) =>
      (await put(`regions/${home}/formation`, { fighters })).json().error;
    expect(
      await bad([
        { unit: 'swordsman', x: 30, y: 60 },
        { unit: 'swordsman', x: 33, y: 62 },
      ]),
    ).toBe('formation_bad_cell');
    expect(await bad([{ unit: 'swordsman', x: 95, y: 195 }])).toBe('formation_bad_cell');
    expect(await bad([{ unit: 'archer', x: 30, y: 60 }])).toBe('formation_not_enough_troops');
    expect((await put(`regions/${home}/formation`, { cells: [] })).json().error).toBe('formation_bad_cell');
  });

  it('refuses the V6 body in an old season', async () => {
    await setup('combatV5');
    expect((await put(`regions/${home}/formation`, { fighters: [] })).json().error).toBe(
      'formation_bad_cell',
    );
  });

  it('has no home-guard levy: an empty region defends with nobody', async () => {
    await setup('combatV6');
    await setGarrison(home, {});
    expect((await view()).fighters).toHaveLength(0);
    const d = await resolveRegionDefenceV6(db, home);
    expect(d.fighters).toHaveLength(0);
  });
});

describe('V6 garrison cap 18', () => {
  it('training refuses what would pass 18 (garrison + queue)', async () => {
    await setup('combatV6');
    await db.query(
      `update kingdoms set food_amount = 4000, wood_amount = 4000, iron_amount = 4000, gold_amount = 4000,
         food_cap = 9000, wood_cap = 9000, iron_cap = 9000, gold_cap = 9000, resources_updated_at = $2 where id = $1`,
      [kA, new Date(clock).toISOString()],
    );
    const map = (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(A) })).json()
      .map as SeasonMapView;
    const capital = map.kingdoms.find((k) => k.id === kA)?.capitalRegionId ?? '';
    expect(
      (await post('build/slot', { regionId: capital, position: 1, building: 'barracks' })).statusCode,
    ).toBe(200);
    clock += 11 * MIN;
    const { processDueEvents } = await import('./services/events.ts');
    await processDueEvents(db, clock, {});
    await setGarrison(capital, { swordsman: 10 });
    expect((await post('train', { regionId: capital, unit: 'archer', count: 8 })).statusCode).toBe(200);
    const res = await post('train', { regionId: capital, unit: 'archer', count: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('garrison_full');
  });

  it('troop moves take V6 ids only in V6 seasons and respect the cap', async () => {
    await setup('combatV6');
    await db.query('update regions set owner_kingdom_id = $2 where id = $1', [target, kA]);
    await setGarrison(home, { swordsman: 5 });
    await setGarrison(target, { archer: 17 });
    const move = (units: object) => post('troops/move', { fromRegionId: home, toRegionId: target, units });
    expect((await move({ levy: 1 })).json().error).toBe('unit_unavailable');
    expect((await move({ swordsman: 2 })).json().error).toBe('garrison_full');
    expect((await move({ swordsman: 1 })).statusCode).toBe(200);
    await setup('combatV5');
    await db.query('update regions set owner_kingdom_id = $2 where id = $1', [target, kA]);
    await setGarrison(home, { archer: 5 });
    expect((await move({ hakim: 1 })).json().error).toBe('unit_unavailable');
  });
});

describe('V6 attack army', () => {
  it('is at most 12 and its formation is checked against the V6 rules', async () => {
    await setup('combatV6');
    await setGarrison(home, { swordsman: 14 });
    const march = (units: Record<string, number>, formation?: object) =>
      post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        goal: 'occupy',
        units,
        ...(formation ? { formation } : {}),
      });
    expect((await march({ swordsman: 13 })).json().error).toBe('army_too_big');
    expect((await march({ levy: 3 })).json().error).toBe('unit_unavailable');
    expect((await march({ swordsman: 3 }, { cells: [] })).json().error).toBe('formation_bad_cell');
    expect(
      (
        await march(
          { swordsman: 2 },
          {
            fighters: [
              { unit: 'swordsman', x: 40, y: 70 },
              { unit: 'archer', x: 20, y: 40 },
            ],
          },
        )
      ).json().error,
    ).toBe('formation_not_enough_troops');
    const ok = await march({ swordsman: 12 }, { fighters: [{ unit: 'swordsman', x: 40, y: 70 }] });
    expect(ok.statusCode).toBe(200);
    const armyId = ok.json().army.armyId as string;
    const f = (await get(`armies/${armyId}/formation`)).json().formation;
    expect(f.combat).toBe('v6');
    expect(f.fighters).toHaveLength(12);
    expect(f.fighters[0]).toMatchObject({ x: 40, y: 70 });
    // the fight input: attacker frame turned 180 degrees, at the kingdom's levels
    const a = await resolveArmyAttackV6(db, armyId, kA);
    expect(a.fighters).toHaveLength(12);
    expect(a.fighters[0]).toMatchObject({ x: 60, y: 130, type: 'swordsman', level: 1 });
  });

  it('the formation fights through simulateCombatV6 deterministically', async () => {
    await setup('combatV6');
    await setGarrison(home, { shieldbearer: 4, archer: 4, cavalry: 4 });
    const d = await resolveRegionDefenceV6(db, home);
    const attacker = toCombatV6Side(
      [
        { unit: 'swordsman', x: 30, y: 60 },
        { unit: 'swordsman', x: 50, y: 40 },
      ],
      {},
      'attacker',
    );
    const input = { attacker, defender: d.fighters, terrain: 'plain' as const, seed: 's' };
    expect(simulateCombatV6(input).result).toEqual(simulateCombatV6(input).result);
  });
});

describe('V6 templates', () => {
  it('creates, lists, links and refills, up to 5, V6 body only', async () => {
    await setup('combatV6');
    await setGarrison(home, { swordsman: 2, archer: 2 });
    const fighters = [
      { unit: 'swordsman', x: 40, y: 70 },
      { unit: 'swordsman', x: 60, y: 50 },
      { unit: 'archer', x: 20, y: 40 },
    ];
    const made = await post('formation-templates', { name: 'جدار', fighters });
    expect(made.statusCode).toBe(200);
    const tid = made.json().id as string;
    const t = made.json().templates[0];
    expect(
      t.fighters
        .filter((f: { unit: string }) => f.unit === 'swordsman')
        .map((f: { share: number }) => f.share),
    ).toEqual([0.5, 0.5]);
    expect((await post('formation-templates', { name: 'قديم', cells: [] })).json().error).toBe(
      'formation_bad_cell',
    );
    expect((await put(`regions/${home}/formation/template`, { templateId: tid })).statusCode).toBe(200);
    let v = await view();
    expect(v.source).toBe('template');
    expect(v.fighters).toHaveLength(4); // 3 slots + the 4th fighter fills a free slot
    await app.inject({
      method: 'PATCH',
      url: `/rooms/${roomId}/formation-templates/${tid}`,
      headers: as(A),
      payload: { fighters: [{ unit: 'archer', x: 20, y: 40 }] },
    });
    v = await view();
    expect(v.fighters.filter((f) => f.unit === 'archer').length).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 4; i++)
      expect((await post('formation-templates', { name: `ن${i}`, fighters: [] })).statusCode).toBe(200);
    expect((await post('formation-templates', { name: 'زيادة', fighters: [] })).json().error).toBe(
      'template_limit',
    );
  });
});

describe('V6 upkeep', () => {
  it('uses the V6 wage table for swordsman/archer/cavalry in a V6 season, the old one elsewhere', async () => {
    expect(upkeepPerHour({ swordsman: 10 }, {}, true)).toEqual({
      food: V6_TRAIN.swordsman.upkeep.food * 10,
      gold: V6_TRAIN.swordsman.upkeep.gold * 10,
    });
    expect(upkeepPerHour({ swordsman: 10 })).not.toEqual(upkeepPerHour({ swordsman: 10 }, {}, true));
    await setup('combatV6');
    await setGarrison(home, { cavalry: 3, hakim: 2 });
    const u = await kingdomUpkeep(db, kA);
    expect(u.food).toBeCloseTo(V6_TRAIN.cavalry.upkeep.food * 3 + V6_TRAIN.hakim.upkeep.food * 2, 6);
  });
});
