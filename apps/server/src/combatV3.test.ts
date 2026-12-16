/**
 * Combat V3 seasons (2026-12-06): the room owner switches `combatV3` on in the lobby; only then can
 * `cavalry` (alongside `catapult`) be trained, templated, formed, marched, and fought with `BATTLE_SIM_V3`
 * (`sim_version: 6`). Mutual exclusivity with `combatV2` and invariance of `v4` / `v5` seasons are preserved.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ALL_SIM_UNITS,
  BATTLE_SIM,
  BATTLE_SIM_V3,
  SAMPLE_FORMATION,
  TRAIN_UNITS,
  simulateBattle,
  trainMs,
  type SeasonMapView,
  type SimLog,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { regionTroops } from './services/armyRoster.ts';
import { resolveRegionDefence } from './services/formations.ts';
import { completeArrival, completeWarning } from './services/march.ts';
import { seedStandingArmy } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo
const MIN = 60_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let home = '';
let target = '';
let kA = '';

async function setup(mode: 'default' | 'v2' | 'v3', opts: { start?: boolean } = {}): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'combat-v3-fixed-seed');
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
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
  if (mode === 'v2') {
    expect((await post('settings', { combatV2: true })).statusCode).toBe(200);
  } else if (mode === 'v3') {
    expect((await post('settings', { combatV3: true })).statusCode).toBe(200);
  }
  if (opts.start === false) return;
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
  kA = ((await getMap()).myKingdomId as string) ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.id, o.id limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neutral neighbour in the fixture map');
  home = pair.mine;
  target = pair.other;
}

afterEach(async () => {
  setBattleSeedSource(null);
  await db.close();
});

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const put = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'PUT', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const patch = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'PATCH', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});

async function setGarrison(regionId: string, units: Record<string, number>) {
  if (regionId === home) {
    await seedStandingArmy(db, kA, home, units);
    return;
  }
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
const garrisonOf = (regionId: string) => regionTroops(db, regionId);
const lobby = async () =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}`, headers: as(A) })).json().room.season;

async function barracks(level: number): Promise<string> {
  const map = await getMap();
  const capitalId = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId as string;
  expect(
    (await post('build/slot', { regionId: capitalId, position: 1, building: 'barracks' })).statusCode,
  ).toBe(200);
  clock += 11 * MIN;
  await run();
  await db.query(`update region_slots set level = $2 where region_id = $1 and building = 'barracks'`, [
    capitalId,
    level,
  ]);
  await db.query(
    `update kingdoms set food_amount = 3000, wood_amount = 3000, iron_amount = 2000, gold_amount = 2000,
       resources_updated_at = $2 where id = $1`,
    [kA, new Date(clock).toISOString()],
  );
  return capitalId;
}

describe('Combat V3 lobby settings & mutual exclusivity', { timeout: 30_000 }, () => {
  it('defaults to v4, toggles mutual exclusivity between combatV2 and combatV3, and validates inputs', async () => {
    await setup('default', { start: false });
    expect((await lobby()).combatV2).toBeUndefined();
    expect((await lobby()).combatV3).toBeUndefined();

    expect((await post('settings', { combatV3: 'yes' })).json().error).toBe('bad_combat_v3');
    expect((await post('settings', { combatV3: true }, B)).statusCode).toBe(403);

    expect((await post('settings', { combatV2: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV2: true });
    expect((await lobby()).combatV3).toBeUndefined();

    // Switching combatV3 on clears combatV2.
    expect((await post('settings', { combatV3: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV3: true });
    expect((await lobby()).combatV2).toBeUndefined();

    // Switching combatV2 back on clears combatV3.
    expect((await post('settings', { combatV2: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV2: true });
    expect((await lobby()).combatV3).toBeUndefined();

    // Preserves combatV3 across openNextSeason.
    expect((await post('settings', { combatV3: true })).statusCode).toBe(200);
    await post('start');
    const [s] = await db.query<{ id: string; ends_at: Date }>('select id, ends_at from seasons limit 1');
    clock = (s?.ends_at.getTime() ?? clock) + MIN;
    await run();
    expect((await lobby()).status).toBe('ended');
    const next = await post('seasons');
    expect(next.statusCode).toBe(200);
    expect(next.json().room.season.combatV3).toBe(true);
    expect(next.json().room.season.combatV2).toBeUndefined();
  });
});

describe('Combat V3 unit gating in v4 and v5 seasons', { timeout: 30_000 }, () => {
  it('v4 blocks both cavalry and catapult across train, template, formation, march, and training arena', async () => {
    await setup('default');
    const capitalId = await barracks(3);
    expect((await post('train', { regionId: capitalId, unit: 'cavalry', count: 5 })).json().error).toBe(
      'unit_unavailable',
    );
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 5 })).json().error).toBe(
      'unit_unavailable',
    );

    const tplCav = await post('formation-templates', {
      name: 'فرسان',
      cells: [{ unit: 'cavalry', share: 1, col: 0, row: 2 }],
    });
    expect(tplCav.json().error).toBe('formation_bad_cell');
    const tplCat = await post('formation-templates', {
      name: 'مجانيق',
      cells: [{ unit: 'catapult', share: 1, col: 2, row: 2 }],
    });
    expect(tplCat.json().error).toBe('formation_bad_cell');

    const okTpl = await post('formation-templates', {
      name: 'مشاة',
      cells: [{ unit: 'spearman', share: 1, col: 0, row: 2 }],
    });
    const tplId = okTpl.json().id as string;
    expect(
      (
        await patch(`formation-templates/${tplId}`, {
          cells: [{ unit: 'cavalry', share: 1, col: 0, row: 2 }],
        })
      ).json().error,
    ).toBe('formation_bad_cell');

    expect(
      (
        await put(`regions/${capitalId}/formation`, {
          cells: [{ unit: 'cavalry', size: 5, col: 0, row: 2 }],
          fortPieces: [],
        })
      ).json().error,
    ).toBe('formation_bad_cell');

    await setGarrison(home, { spearman: 20 });
    expect(
      (
        await post('armies', {
          fromRegionId: home,
          targetRegionId: target,
          units: { spearman: 20, cavalry: 5 },
          goal: 'occupy',
        })
      ).json().error,
    ).toBe('unit_unavailable');
    expect(
      (
        await post('armies', {
          fromRegionId: home,
          targetRegionId: target,
          units: { spearman: 20 },
          goal: 'occupy',
          formation: { cells: [{ unit: 'cavalry', size: 5, col: 0, row: 2 }] },
        })
      ).json().error,
    ).toBe('formation_bad_cell');

    expect(
      (
        await post('training', {
          dummy: 'balanced',
          terrain: 'plain',
          squads: [{ unit: 'cavalry', size: 10, col: 0, row: 2 }],
        })
      ).statusCode,
    ).toBe(400);
  });

  it('v5 allows catapult but blocks cavalry across train, template, formation, march, and training arena', async () => {
    await setup('v2');
    const capitalId = await barracks(3);
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 5 })).statusCode).toBe(200);
    expect((await post('train', { regionId: capitalId, unit: 'cavalry', count: 5 })).json().error).toBe(
      'unit_unavailable',
    );
    expect(
      (
        await post('formation-templates', {
          name: 'فرسان',
          cells: [{ unit: 'cavalry', share: 1, col: 0, row: 2 }],
        })
      ).json().error,
    ).toBe('formation_bad_cell');
    expect(
      (
        await post('formation-templates', {
          name: 'مجانيق',
          cells: [{ unit: 'catapult', share: 1, col: 2, row: 2 }],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await put(`regions/${capitalId}/formation`, {
          cells: [{ unit: 'cavalry', size: 5, col: 0, row: 2 }],
          fortPieces: [],
        })
      ).json().error,
    ).toBe('formation_bad_cell');
    await setGarrison(home, { spearman: 20 });
    expect(
      (
        await post('armies', {
          fromRegionId: home,
          targetRegionId: target,
          units: { spearman: 20 },
          goal: 'occupy',
          formation: { cells: [{ unit: 'cavalry', size: 5, col: 0, row: 2 }] },
        })
      ).json().error,
    ).toBe('formation_bad_cell');
    expect(
      (
        await post('training', {
          dummy: 'balanced',
          terrain: 'plain',
          squads: [{ unit: 'cavalry', size: 10, col: 0, row: 2 }],
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe('a Combat V3 season', { timeout: 30_000 }, () => {
  it('trains cavalry & catapult, allows cavalry templates/formations/training, and fights by sim_version 6', async () => {
    await setup('v3');
    expect((await lobby()).combatV3).toBe(true);
    expect((await lobby()).combatV2).toBeUndefined();

    const capitalId = await barracks(1);
    expect((await post('train', { regionId: capitalId, unit: 'cavalry', count: 5 })).json().error).toBe(
      'unit_locked',
    );
    await db.query(`update region_slots set level = 2 where region_id = $1 and building = 'barracks'`, [
      capitalId,
    ]);

    const before = (
      await db.query<{ food: number; iron: number; gold: number }>(
        `select food_amount as food, iron_amount as iron, gold_amount as gold from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    expect((await post('train', { regionId: capitalId, unit: 'cavalry', count: 5 })).statusCode).toBe(200);
    const after = (
      await db.query<{ food: number; iron: number; gold: number }>(
        `select food_amount as food, iron_amount as iron, gold_amount as gold from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    const cost = TRAIN_UNITS.cavalry.cost;
    expect((before?.food ?? 0) - (after?.food ?? 0)).toBeCloseTo((cost.food ?? 0) * 5, 0);
    expect((before?.iron ?? 0) - (after?.iron ?? 0)).toBeCloseTo((cost.iron ?? 0) * 5, 0);
    expect((before?.gold ?? 0) - (after?.gold ?? 0)).toBeCloseTo((cost.gold ?? 0) * 5, 0);

    clock += trainMs('cavalry', 5, 2) + MIN;
    await run();
    expect(await garrisonOf(capitalId)).toMatchObject({ cavalry: 5 });

    // Templates & region formation accept cavalry + catapult in combatV3.
    const tpl = await post('formation-templates', {
      name: 'تشكيل ٣',
      cells: [
        { unit: 'cavalry', share: 1, col: 0, row: 1 },
        { unit: 'catapult', share: 1, col: 2, row: 2 },
      ],
    });
    expect(tpl.statusCode).toBe(200);
    expect(
      (
        await put(`regions/${capitalId}/formation`, {
          cells: [{ unit: 'cavalry', size: 5, col: 0, row: 1 }],
          fortPieces: [],
        })
      ).statusCode,
    ).toBe(200);

    // Training arena accepts cavalry and produces sim_version 6.
    const arenaRes = await post('training', {
      dummy: 'balanced',
      terrain: 'plain',
      squads: [
        { unit: 'spearman', size: 15, col: 0, row: 2 },
        { unit: 'cavalry', size: 10, col: 0, row: 1 },
        { unit: 'archer', size: 15, col: 1, row: 2 },
      ],
    });
    expect(arenaRes.statusCode).toBe(200);
    const arenaLog = arenaRes.json().battle.log as SimLog;
    expect(arenaLog.sim_version).toBe(6);
    expect(arenaLog.rounds.flat().some((e) => e.t === 'synergy')).toBe(true);
    expect(arenaLog.rounds.flat().some((e) => e.t === 'charge')).toBe(true);

    // Live march & battle with cavalry + catapult + synergies.
    await setGarrison(home, { spearman: 30, swordsman: 20, archer: 20, cavalry: 10, catapult: 5 });
    await setGarrison(target, { levy: 25, spearman: 20, archer: 15 });
    const marchRes = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { spearman: 30, swordsman: 20, archer: 20, cavalry: 10, catapult: 5 },
      goal: 'occupy',
      formation: {
        cells: [
          { unit: 'spearman', size: 30, col: 0, row: 2 },
          { unit: 'swordsman', size: 20, col: 0, row: 1 },
          { unit: 'cavalry', size: 10, col: 0, row: 3 },
          { unit: 'archer', size: 20, col: 1, row: 2 },
          { unit: 'catapult', size: 5, col: 2, row: 2 },
        ],
      },
    });
    expect(marchRes.statusCode).toBe(200);
    clock = marchRes.json().army.arrivesAt as number;
    await run();

    const [b] = await db.query<{ sim_version: number; log: SimLog }>(
      "select sim_version, log from battles where kind = 'march'",
    );
    expect(b?.sim_version).toBe(6);
    expect(b?.log.sim_version).toBe(6);
    const events = b?.log.rounds.flat() ?? [];
    expect(events.some((e) => e.t === 'cohesion')).toBe(true);
    expect(events.some((e) => e.t === 'synergy')).toBe(true);
    expect(events.some((e) => e.t === 'charge')).toBe(true);

    for (const side of [b?.log.summary.attacker, b?.log.summary.defender]) {
      for (const u of ALL_SIM_UNITS) {
        expect((side?.remaining[u] ?? 0) + (side?.fled[u] ?? 0) + (side?.lost[u] ?? 0)).toBe(
          side?.start[u] ?? 0,
        );
      }
    }
    const cavFielded = (b?.log.squads ?? []).filter((s) => s.side === 'attacker' && s.unit === 'cavalry');
    expect(b?.log.summary.attacker.start.cavalry ?? 0).toBeGreaterThan(0);
    expect(b?.log.summary.attacker.start.cavalry).toBe(cavFielded.reduce((n, s) => n + s.size, 0));

    const att = b?.log.summary.attacker;
    if (b?.log.summary.winner === 'attacker') {
      expect((await garrisonOf(target)).cavalry ?? 0).toBe(
        (att?.remaining.cavalry ?? 0) + (att?.fled.cavalry ?? 0),
      );
    }
  });

  it('caps defender squads at 8 when 7-unit garrison + fortLevel 3 home guard would otherwise emit 9 squads', async () => {
    await setup('v3');
    // Assign target to B so home guard militia applies (bandits have no home guard).
    const kB = (await getMap(B)).myKingdomId as string;
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, target]);
    await db.query(
      `insert into region_slots (region_id, position, building, level) values ($1, 0, 'fort', 3)
       on conflict (region_id, position) do update set building = 'fort', level = 3`,
      [target],
    );
    const mixed = {
      levy: 20,
      spearman: 10,
      swordsman: 10,
      archer: 10,
      healer: 5,
      catapult: 5,
      cavalry: 5,
    };
    await setGarrison(target, mixed);

    const { side, fortLevel, militia } = await resolveRegionDefence(db, target);
    expect(fortLevel).toBe(3);
    expect(militia).toBe(11); // homeGuardSize(3) = 76; 76 - 65 = 11
    expect(side.squads.length).toBeLessThanOrEqual(BATTLE_SIM.maxSquads);
    expect(side.squads.at(-1)).toMatchObject({ unit: 'levy', size: 11, col: null, row: null });

    const sim = simulateBattle(
      SAMPLE_FORMATION,
      side,
      { terrain: 'plain', fortLevel },
      'cap-8-seed',
      BATTLE_SIM_V3,
    );
    expect(sim.log.sim_version).toBe(6);
    for (const u of ALL_SIM_UNITS) {
      const d = sim.log.summary.defender;
      expect((d.remaining[u] ?? 0) + (d.fled[u] ?? 0) + (d.lost[u] ?? 0)).toBe(d.start[u] ?? 0);
    }

    // Also verify a saved 8-squad formation totaling 65 (< 76) preserves all 65 + 11 = 76 troops in <= 8 squads.
    await db.query(
      `insert into formations (kingdom_id, region_id, cells, fort_pieces, updated_at)
       values ($1, $2, $3::jsonb, '[]'::jsonb, now())
       on conflict (region_id) do update set cells = excluded.cells, fort_pieces = excluded.fort_pieces`,
      [
        kB,
        target,
        JSON.stringify([
          { unit: 'levy', size: 10, col: 0, row: 0 },
          { unit: 'levy', size: 10, col: 0, row: 4 },
          { unit: 'spearman', size: 10, col: 0, row: 1 },
          { unit: 'swordsman', size: 10, col: 0, row: 2 },
          { unit: 'archer', size: 10, col: 1, row: 1 },
          { unit: 'healer', size: 5, col: 1, row: 2 },
          { unit: 'cavalry', size: 5, col: 1, row: 0 },
          { unit: 'catapult', size: 5, col: 2, row: 2 },
        ]),
      ],
    );
    const saved = await resolveRegionDefence(db, target);
    expect(saved.militia).toBe(11);
    expect(saved.side.squads.length).toBe(BATTLE_SIM.maxSquads);
    expect(saved.side.squads.reduce((n, s) => n + s.size, 0)).toBe(76);
    expect(saved.side.squads.at(-1)).toMatchObject({ unit: 'levy', size: 11, col: null, row: null });
    const simSaved = simulateBattle(
      SAMPLE_FORMATION,
      saved.side,
      { terrain: 'plain', fortLevel: saved.fortLevel },
      'cap-8-saved-seed',
      BATTLE_SIM_V3,
    );
    expect(simSaved.log.sim_version).toBe(6);

    // Also verify live raid arrival + R3 guardRemaining tracking succeeds without RangeError.
    await setGarrison(home, { spearman: 40, swordsman: 20, cavalry: 10 });
    const raid = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { spearman: 40, swordsman: 20, cavalry: 10 },
      goal: 'raid',
      raidAction: 'loot',
    });
    expect(raid.statusCode).toBe(200);
    const armyId = raid.json().army.armyId as string;
    clock = raid.json().army.arrivesAt as number;
    const [aRow] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [armyId]);
    const guardRemaining = new Map<string, number>();
    await db.transaction((tx) => completeWarning(tx, { armyId, legId: aRow?.leg_id }, clock));
    await db.transaction((tx) => completeArrival(tx, { armyId, legId: aRow?.leg_id }, clock, guardRemaining));
    const [b] = await db.query<{ sim_version: number; log: SimLog }>(
      'select sim_version, log from battles where army_id = $1',
      [armyId],
    );
    expect(b?.sim_version).toBe(6);
    expect(guardRemaining.get(target)).toBeGreaterThanOrEqual(0);
    expect(guardRemaining.get(target)).toBeLessThanOrEqual(11);
    const left = await garrisonOf(target);
    const def = b?.log.summary.defender;
    expect(left.levy ?? 0).toBe(
      Math.max(0, (def?.remaining.levy ?? 0) + (def?.fled.levy ?? 0) - (guardRemaining.get(target) ?? 0)),
    );
  });
});
