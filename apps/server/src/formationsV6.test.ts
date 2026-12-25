/**
 * Tactical Ranks formations (`sim_version: 15`): region defence up to 100 in 1–8 squads + reserve up to 50
 * (150 barracks cap), min 5 soldiers/squad anti-decoy rule, attack army up to 100, ratio templates, active
 * unit ids only, no home-guard levy, and scaled Ranks upkeep table.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  V6_TRAIN,
  autoFormationRanks,
  countsOfRanks,
  simulateCombatRanks,
  toCombatRanksSide,
  upkeepPerHour,
  type RegionFormationViewRanks,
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
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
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
const view = async () =>
  (await get(`regions/${home}/formation`)).json().formation as RegionFormationViewRanks;
const total = (c: Record<string, number | undefined>) =>
  Object.values(c).reduce((n: number, v) => n + (v ?? 0), 0);

describe('Tactical Ranks region formation: 100 fight, up to 50 wait (150 in the barracks)', () => {
  it('shows 100 fighting soldiers and a reserve of 50 for a garrison of 150', async () => {
    await setup('combatV6');
    await setGarrison(home, { shieldbearer: 60, swordsman: 30, archer: 45, hakim: 15 });
    const v = await view();
    expect(v.combat).toBe('ranks');
    expect(v.garrisonMax).toBe(150);
    expect(total(countsOfRanks(v.squads))).toBe(100);
    expect(total(v.reserve)).toBe(50);
    expect(total(v.garrison)).toBe(150);
    expect(v.source).toBe('auto');
  });

  it('saves a hand-placed squad formation, scales on changes, and adds newly trained units', async () => {
    await setup('combatV6');
    await db.query("update regions set terrain = 'plains' where id = $1", [home]);
    await setGarrison(home, { swordsman: 20, archer: 15 });
    const squads = [
      { unit: 'swordsman', count: 20, rows: 4, x: 160, y: 340, order: 'hold' },
      { unit: 'archer', count: 15, rows: 3, x: 240, y: 460 },
    ];
    expect((await put(`regions/${home}/formation`, { squads })).statusCode).toBe(200);
    let v = await view();
    expect(v.source).toBe('saved');
    expect(v.squads).toHaveLength(2);
    expect(v.squads[0]).toMatchObject({ unit: 'swordsman', count: 20, x: 160, y: 340, order: 'hold' });

    await setGarrison(home, { swordsman: 20, archer: 15, hakim: 10 });
    v = await view();
    expect(v.squads).toHaveLength(3);
    expect(total(countsOfRanks(v.squads))).toBe(45);
  });

  it('refuses >8 squads, decoys (<5), overlap, outside deploy zone, more than roster, and legacy shapes', async () => {
    await setup('combatV6');
    await db.query("update regions set terrain = 'plains' where id = $1", [home]);
    await setGarrison(home, { swordsman: 60 });
    const nine = Array.from({ length: 9 }, (_, i) => ({
      unit: 'swordsman',
      count: 5,
      rows: 2,
      x: 50 + (i % 3) * 100,
      y: 310 + Math.floor(i / 3) * 70,
    }));
    expect((await put(`regions/${home}/formation`, { squads: nine })).statusCode).toBe(400);

    const bad = async (squads: object[]) => (await put(`regions/${home}/formation`, { squads })).json().error;
    // Anti-decoy (<5 when owning 60)
    expect(await bad([{ unit: 'swordsman', count: 1, rows: 1, x: 150, y: 340 }])).toBe('formation_bad_size');
    // Overlapping squads
    expect(
      await bad([
        { unit: 'swordsman', count: 10, rows: 2, x: 200, y: 340 },
        { unit: 'swordsman', count: 10, rows: 2, x: 205, y: 342 },
      ]),
    ).toBe('formation_bad_cell');
    // Not enough troops of archer
    expect(await bad([{ unit: 'archer', count: 10, rows: 2, x: 200, y: 450 }])).toBe(
      'formation_not_enough_troops',
    );
    // Legacy body refused
    expect((await put(`regions/${home}/formation`, { fighters: [] })).statusCode).toBe(400);
    expect((await put(`regions/${home}/formation`, { cells: [] })).statusCode).toBe(400);
  });

  it('has no home-guard levy: an empty region defends with nobody', async () => {
    await setup('combatV6');
    await setGarrison(home, {});
    expect((await view()).squads).toHaveLength(0);
    const d = await resolveRegionDefenceV6(db, home);
    expect(d.squads).toHaveLength(0);
  });
});

describe('Tactical Ranks garrison cap 150', () => {
  it('training refuses what would pass 150 (garrison + queue)', async () => {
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
    await setGarrison(capital, { swordsman: 130 });
    expect((await post('train', { regionId: capital, unit: 'archer', count: 20 })).statusCode).toBe(200);
    const res = await post('train', { regionId: capital, unit: 'archer', count: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('garrison_full');
  });

  it('troop moves take active ids only and respect the 150 cap', async () => {
    await setup('combatV6');
    await db.query('update regions set owner_kingdom_id = $2 where id = $1', [target, kA]);
    await setGarrison(home, { swordsman: 20 });
    await setGarrison(target, { archer: 145 });
    const move = (units: object) => post('troops/move', { fromRegionId: home, toRegionId: target, units });
    expect((await move({ levy: 1 })).json().error).toBe('unit_unavailable');
    expect((await move({ swordsman: 10 })).json().error).toBe('garrison_full');
    expect((await move({ swordsman: 3 })).statusCode).toBe(200);
    // Troops on the way take their places at once, and the economy view shows them so the client counts the same.
    const { economy } = (await get('economy')).json();
    expect(economy.moves).toMatchObject([
      { fromRegionId: home, toRegionId: target, units: { swordsman: 3 } },
    ]);
    expect((await move({ swordsman: 3 })).json().error).toBe('garrison_full');
    expect((await move({ swordsman: 2 })).statusCode).toBe(200);
  });
});

describe('Tactical Ranks attack army', () => {
  it('is at most 100 and its squad formation is checked against Ranks rules', async () => {
    await setup('combatV6');
    await db.query("update regions set terrain = 'plains' where id = $1", [target]);
    await setGarrison(home, { swordsman: 110 });
    const march = (units: Record<string, number>, formation?: object) =>
      post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        goal: 'occupy',
        units,
        ...(formation ? { formation } : {}),
      });
    expect((await march({ swordsman: 101 })).json().error).toBe('army_too_big');
    expect((await march({ levy: 5 })).json().error).toBe('unit_unavailable');
    expect((await march({ swordsman: 10 }, { cells: [] })).statusCode).toBe(400);
    expect(
      (
        await march(
          { swordsman: 10 },
          {
            squads: [
              { unit: 'swordsman', count: 10, rows: 2, x: 160, y: 340 },
              { unit: 'archer', count: 5, rows: 2, x: 240, y: 450 },
            ],
          },
        )
      ).json().error,
    ).toBe('formation_not_enough_troops');
    const ok = await march(
      { swordsman: 60 },
      { squads: [{ unit: 'swordsman', count: 60, rows: 6, x: 200, y: 340, order: 'attack' }] },
    );
    expect(ok.statusCode).toBe(200);
    const armyId = ok.json().army.armyId as string;
    const f = (await get(`armies/${armyId}/formation`)).json().formation;
    expect(f.combat).toBe('ranks');
    expect(f.squads).toHaveLength(1);
    expect(f.squads[0]).toMatchObject({ x: 200, y: 340, count: 60, order: 'attack' });
    const a = await resolveArmyAttackV6(db, armyId, kA, 'plain');
    expect(a.squads).toHaveLength(1);
    expect(a.squads[0]).toMatchObject({ x: 200, y: 340, unit: 'swordsman', count: 60, level: 1 });
  });

  it('keeps who waits for what: at home, on the march and in a template', async () => {
    await setup('combatV6');
    await db.query("update regions set terrain = 'plains' where id = any($1)", [[home, target]]);
    await setGarrison(home, { shieldbearer: 30, swordsman: 40, cavalry: 20 });
    const squads = [
      { unit: 'shieldbearer', count: 30, rows: 4, x: 200, y: 330, order: 'hold' },
      { unit: 'swordsman', count: 40, rows: 4, x: 200, y: 400, cue: 'contact', pincer: true },
      { unit: 'cavalry', count: 20, rows: 3, x: 70, y: 470, order: 'left', cue: 'shaken' },
    ];
    expect((await put(`regions/${home}/formation`, { squads })).statusCode).toBe(200);
    expect((await view()).squads).toEqual(squads);
    expect((await resolveRegionDefenceV6(db, home)).squads).toMatchObject(squads);
    const bad = (extra: object) =>
      put(`regions/${home}/formation`, { squads: [{ ...squads[0], ...extra }, ...squads.slice(1)] });
    expect((await bad({ cue: 'someday' })).statusCode).toBe(400);
    expect((await bad({ pincer: true })).json().error).toBe('formation_bad_cell');

    const made = await post('formation-templates', { name: 'كماشة', kind: 'attack', squads });
    expect(made.statusCode).toBe(200);
    expect(made.json().templates[0].squads).toMatchObject([
      { order: 'hold' },
      { cue: 'contact', pincer: true },
      { order: 'left', cue: 'shaken' },
    ]);
    const sent = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      goal: 'occupy',
      units: { shieldbearer: 15, swordsman: 20, cavalry: 10 },
      formation: { templateId: made.json().id },
    });
    expect(sent.statusCode).toBe(200);
    const army = await resolveArmyAttackV6(db, sent.json().army.armyId, kA, 'plain');
    expect(army.squads).toMatchObject([
      { unit: 'shieldbearer', count: 15, order: 'hold' },
      { unit: 'swordsman', count: 20, cue: 'contact', pincer: true },
      { unit: 'cavalry', count: 10, order: 'left', cue: 'shaken' },
    ]);
  });

  it('the formation fights through simulateCombatRanks deterministically', async () => {
    await setup('combatV6');
    await setGarrison(home, { shieldbearer: 40, archer: 30, cavalry: 20 });
    const d = await resolveRegionDefenceV6(db, home);
    const attacker = toCombatRanksSide(autoFormationRanks({ swordsman: 50, archer: 30 }, 'plain'), {});
    const input = {
      attacker,
      defender: d.squads,
      terrain: 'plain' as const,
      seed: 's',
      defenderFortLevel: d.fortLevel,
    };
    expect(simulateCombatRanks(input).result).toEqual(simulateCombatRanks(input).result);
  });
});

describe('Tactical Ranks templates', () => {
  it('creates, lists, links and refills, up to 5, Ranks squad body only', async () => {
    await setup('combatV6');
    await db.query("update regions set terrain = 'plains' where id = $1", [home]);
    await setGarrison(home, { swordsman: 40, archer: 20 });
    const squads = [
      { unit: 'swordsman', count: 20, rows: 4, x: 140, y: 340 },
      { unit: 'swordsman', count: 20, rows: 4, x: 260, y: 340 },
      { unit: 'archer', count: 20, rows: 3, x: 200, y: 460 },
    ];
    const made = await post('formation-templates', { name: 'جدار', squads });
    expect(made.statusCode).toBe(200);
    const tid = made.json().id as string;
    const t = made.json().templates[0];
    expect(
      t.squads.filter((f: { unit: string }) => f.unit === 'swordsman').map((f: { share: number }) => f.share),
    ).toEqual([0.5, 0.5]);
    expect((await post('formation-templates', { name: 'قديم', cells: [] })).statusCode).toBe(400);
    expect((await put(`regions/${home}/formation/template`, { templateId: tid })).statusCode).toBe(200);
    let v = await view();
    expect(v.source).toBe('template');
    expect(total(countsOfRanks(v.squads))).toBe(60);
    await app.inject({
      method: 'PATCH',
      url: `/rooms/${roomId}/formation-templates/${tid}`,
      headers: as(A),
      payload: { squads: [{ unit: 'archer', count: 20, rows: 3, x: 200, y: 460 }] },
    });
    v = await view();
    expect(v.squads.some((f) => f.unit === 'archer')).toBe(true);
    for (let i = 0; i < 4; i++)
      expect((await post('formation-templates', { name: `ن${i}`, squads: [] })).statusCode).toBe(200);
    expect((await post('formation-templates', { name: 'زيادة', squads: [] })).json().error).toBe(
      'template_limit',
    );
  });
});

describe('Tactical Ranks upkeep', () => {
  it('uses the scaled Ranks wage table in active seasons', async () => {
    expect(upkeepPerHour({ swordsman: 100 }, {}, true)).toEqual({
      food: V6_TRAIN.swordsman.upkeep.food * 100,
      gold: V6_TRAIN.swordsman.upkeep.gold * 100,
    });
    expect(upkeepPerHour({ swordsman: 100 })).not.toEqual(upkeepPerHour({ swordsman: 100 }, {}, true));
    await setup('combatV6');
    await setGarrison(home, { cavalry: 20, hakim: 10 });
    const u = await kingdomUpkeep(db, kA);
    expect(u.food).toBeCloseTo(V6_TRAIN.cavalry.upkeep.food * 20 + V6_TRAIN.hakim.upkeep.food * 10, 6);
  });
});
