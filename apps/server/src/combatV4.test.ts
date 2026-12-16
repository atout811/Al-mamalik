/**
 * Combat V4 seasons (Stage 4): the room owner switches `combatV4` on in the lobby; `cavalry` and `catapult`
 * are unlocked alongside continuous tactical combat (`simulateBattleV4`, `sim_version: 7`). Mutual
 * exclusivity with `combatV2` / `combatV3`, readability of mixed `sim_version: 6` + `7` battles, and R3
 * home-guard pursuit accounting on V4 logs are verified here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ALL_SIM_UNITS,
  BATTLE_SIM_V3,
  BATTLE_SIM_V4,
  FORMATION,
  TRAIN_UNITS,
  isSimV4Log,
  simulateBattle,
  trainMs,
  type AnySimLog,
  type BattleReplayView,
  type SeasonMapView,
  type SimV4Log,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { regionTroops } from './services/armyRoster.ts';
import { completeArrival, completeWarning } from './services/march.ts';
import { resolveArmyAttack, resolveRegionDefence } from './services/formations.ts';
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
let kB = '';

async function setup(mode: 'default' | 'v4', opts: { start?: boolean } = {}): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'combat-v4-fixed-seed');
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
  if (mode === 'v4') {
    expect((await post('settings', { combatV4: true })).statusCode).toBe(200);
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
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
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

describe('Combat V4 lobby settings & mutual exclusivity', { timeout: 30_000 }, () => {
  it('defaults to v4, toggles mutual exclusivity with combatV2/combatV3, and preserves across seasons', async () => {
    await setup('default', { start: false });
    expect((await lobby()).combatV2).toBeUndefined();
    expect((await lobby()).combatV3).toBeUndefined();
    expect((await lobby()).combatV4).toBeUndefined();

    expect((await post('settings', { combatV4: 'yes' })).statusCode).toBe(400);
    expect((await post('settings', { combatV4: 'yes' })).json().error).toBe('bad_request');
    expect((await post('settings', { combatV4: true }, B)).statusCode).toBe(403);

    expect((await post('settings', { combatV2: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV2: true });
    expect((await lobby()).combatV4).toBeUndefined();

    // Switching combatV4 on clears combatV2.
    expect((await post('settings', { combatV4: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV4: true });
    expect((await lobby()).combatV2).toBeUndefined();
    expect((await lobby()).combatV3).toBeUndefined();

    // Switching combatV3 on clears combatV4.
    expect((await post('settings', { combatV3: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV3: true });
    expect((await lobby()).combatV4).toBeUndefined();

    // Switching combatV4 on clears combatV3; switching combatV2 on clears combatV4.
    expect((await post('settings', { combatV4: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV4: true });
    expect((await lobby()).combatV3).toBeUndefined();

    expect((await post('settings', { combatV2: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV2: true });
    expect((await lobby()).combatV4).toBeUndefined();

    // Preserves combatV4 across openNextSeason.
    expect((await post('settings', { combatV4: true })).statusCode).toBe(200);
    await post('start');
    const [s] = await db.query<{ id: string; ends_at: Date }>('select id, ends_at from seasons limit 1');
    clock = (s?.ends_at.getTime() ?? clock) + MIN;
    await run();
    expect((await lobby()).status).toBe('ended');
    const next = await post('seasons');
    expect(next.statusCode).toBe(200);
    expect(next.json().room.season.combatV4).toBe(true);
    expect(next.json().room.season.combatV2).toBeUndefined();
    expect(next.json().room.season.combatV3).toBeUndefined();
  });
});

describe('a Combat V4 season', { timeout: 30_000 }, () => {
  it('trains cavalry & catapult, runs training + march as sim_version 7, and keeps v6 replays readable', async () => {
    await setup('v4');
    expect((await lobby()).combatV4).toBe(true);

    const capitalId = await barracks(3);
    const before = (
      await db.query<{ food: number; iron: number; gold: number }>(
        `select food_amount as food, iron_amount as iron, gold_amount as gold from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    expect((await post('train', { regionId: capitalId, unit: 'cavalry', count: 5 })).statusCode).toBe(200);
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 3 })).statusCode).toBe(200);
    const after = (
      await db.query<{ food: number; iron: number; gold: number }>(
        `select food_amount as food, iron_amount as iron, gold_amount as gold from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    const cavCost = TRAIN_UNITS.cavalry.cost;
    const catCost = TRAIN_UNITS.catapult.cost;
    expect((before?.food ?? 0) - (after?.food ?? 0)).toBeCloseTo(
      (cavCost.food ?? 0) * 5 + (catCost.food ?? 0) * 3,
      0,
    );
    expect((before?.iron ?? 0) - (after?.iron ?? 0)).toBeCloseTo(
      (cavCost.iron ?? 0) * 5 + (catCost.iron ?? 0) * 3,
      0,
    );

    clock += trainMs('cavalry', 5, 3) + trainMs('catapult', 3, 3) + MIN;
    await run();
    expect(await garrisonOf(capitalId)).toMatchObject({ cavalry: 5, catapult: 3 });

    // Templates & region formation accept cavalry + catapult in combatV4.
    const tpl = await post('formation-templates', {
      name: 'تشكيل ٤',
      cells: [
        { unit: 'cavalry', share: 1, col: 0, row: 1 },
        { unit: 'catapult', share: 1, col: 2, row: 2 },
      ],
    });
    expect(tpl.statusCode).toBe(200);
    expect(
      (
        await put(`regions/${capitalId}/formation`, {
          cells: [
            { unit: 'cavalry', size: 5, col: 0, row: 1 },
            { unit: 'catapult', size: 3, col: 2, row: 2 },
          ],
          fortPieces: [],
        })
      ).statusCode,
    ).toBe(200);

    // Training arena produces sim_version 7 and is readable via GET /battles/:id and public share routes.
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
    const arenaBattle = arenaRes.json().battle as BattleReplayView;
    expect(isSimV4Log(arenaBattle.log)).toBe(true);
    expect(arenaBattle.log.sim_version).toBe(7);
    if (!isSimV4Log(arenaBattle.log)) throw new Error('expected V4 log');
    expect(arenaBattle.log.events.length).toBeGreaterThan(0);
    expect(arenaBattle.log.durationMs).toBeGreaterThan(0);

    const replayGet = await app.inject({
      method: 'GET',
      url: `/battles/${arenaBattle.id}`,
      headers: as(A),
    });
    expect(replayGet.statusCode).toBe(200);
    expect(replayGet.json().battle.log.sim_version).toBe(7);

    const shareRes = await app.inject({
      method: 'POST',
      url: `/battles/${arenaBattle.id}/share`,
      headers: as(A),
    });
    expect(shareRes.statusCode).toBe(200);
    const token = shareRes.json().token as string;
    const sharedGet = await app.inject({ method: 'GET', url: `/shared/${token}` });
    expect(sharedGet.statusCode).toBe(200);
    expect(sharedGet.json().battle.log.sim_version).toBe(7);

    // Live march & battle with cavalry + catapult produces sim_version 7.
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

    const [b] = await db.query<{ id: string; sim_version: number; log: AnySimLog }>(
      "select id, sim_version, log from battles where kind = 'march'",
    );
    expect(b?.sim_version).toBe(7);
    expect(b?.log.sim_version).toBe(7);
    if (!b || !isSimV4Log(b.log)) throw new Error('expected V4 march battle log');
    expect(b.log.events.some((e) => e.kind === 'end')).toBe(true);
    for (const side of [b.log.summary.attacker, b.log.summary.defender]) {
      for (const u of ALL_SIM_UNITS) {
        expect((side.remaining[u] ?? 0) + (side.fled[u] ?? 0) + (side.lost[u] ?? 0)).toBe(side.start[u] ?? 0);
      }
    }

    // Readability of both sim_version 7 and legacy sim_version 6 battles in the same season.
    const [season] = await db.query<{ id: string }>('select season_id as id from kingdoms where id = $1', [
      kA,
    ]);
    const legacyV3 = simulateBattle(
      { squads: [{ unit: 'spearman', size: 20, col: 0, row: 2 }] },
      { squads: [{ unit: 'levy', size: 15, col: 0, row: 2 }] },
      { terrain: 'plain' },
      'legacy-v6-in-v4-season',
      BATTLE_SIM_V3,
    );
    const [legacyRow] = await db.query<{ id: string }>(
      `insert into battles (season_id, kind, region_id, attacker_kingdom_id, defender_kingdom_id, goal,
         result, effect, seed, sim_version, log, fought_at)
       values ($1, 'march', $2, $3, $4, 'raid', $5, '{}'::jsonb, 'legacy-seed', $6, $7::jsonb, $8) returning id`,
      [
        season?.id,
        target,
        kA,
        kB,
        legacyV3.result.winner,
        legacyV3.log.sim_version,
        JSON.stringify(legacyV3.log),
        new Date(clock).toISOString(),
      ],
    );
    const v7Replay = await app.inject({ method: 'GET', url: `/battles/${b.id}`, headers: as(A) });
    expect(v7Replay.statusCode).toBe(200);
    expect(v7Replay.json().battle.log.sim_version).toBe(7);

    const v6Replay = await app.inject({
      method: 'GET',
      url: `/battles/${legacyRow?.id}`,
      headers: as(A),
    });
    expect(v6Replay.statusCode).toBe(200);
    expect(v6Replay.json().battle.log.sim_version).toBe(6);
    expect(Array.isArray(v6Replay.json().battle.log.rounds)).toBe(true);

    const v6Share = await app.inject({
      method: 'POST',
      url: `/battles/${legacyRow?.id}/share`,
      headers: as(A),
    });
    expect(v6Share.statusCode).toBe(200);
    const v6Shared = await app.inject({ method: 'GET', url: `/shared/${v6Share.json().token}` });
    expect(v6Shared.statusCode).toBe(200);
    expect(v6Shared.json().battle.log.sim_version).toBe(6);
  });

  it('R3: deducts pursuit deaths from surviving free guard on V4 logs without leaking guard into real garrison', async () => {
    await setup('v4');
    setBattleSeedSource(() => 'full-guard-4');
    await db.query("update regions set owner_kingdom_id = $1, terrain = 'plains' where id = $2", [
      kB,
      target,
    ]);
    await db.query(
      "update region_slots set building = 'fort', level = 3 where region_id = $1 and position = 0",
      [target],
    );
    // The level-3 fort gives 76 total defenders. This setup leaves enough of the 56 free guards
    // alive at cohesion break for the 2% pursuit loss to round to at least one.
    await setGarrison(target, { levy: 4, spearman: 16 });
    await setGarrison(home, { archer: 70 });
    const setupDefence = await app.inject({
      method: 'PUT',
      url: `/rooms/${roomId}/regions/${target}/formation`,
      headers: as(B),
      payload: {
        cells: [
          { unit: 'levy', size: 4, col: 2, row: 2 },
          { unit: 'spearman', size: 16, col: 0, row: 4 },
        ],
        fortPieces: [],
      },
    });
    expect(setupDefence.statusCode).toBe(200);

    const first = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { archer: 35 },
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    clock += 1;
    const second = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { archer: 35 },
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    clock = first.arrivesAt;

    const [a1] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [
      first.armyId,
    ]);
    const [a2] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [
      second.armyId,
    ]);
    const guardRemaining = new Map<string, number>();
    // Direct arrival calls skip the scheduled warnings; fire them first, as the worker would.
    await db.transaction((tx) => completeWarning(tx, { armyId: first.armyId, legId: a1?.leg_id }, clock));
    await db.transaction((tx) => completeWarning(tx, { armyId: second.armyId, legId: a2?.leg_id }, clock));

    await db.transaction((tx) =>
      completeArrival(tx, { armyId: first.armyId, legId: a1?.leg_id }, clock, guardRemaining),
    );
    const guardAfter1 = guardRemaining.get(target);
    const realLevyAfter1 = (await garrisonOf(target)).levy ?? 0;

    await db.transaction((tx) =>
      completeArrival(tx, { armyId: second.armyId, legId: a2?.leg_id }, clock, guardRemaining),
    );

    const battles = await db.query<{ army_id: string; sim_version: number; log: SimV4Log }>(
      'select army_id, sim_version, log from battles',
    );
    expect(battles).toHaveLength(2);
    const row1 = battles.find((b) => b.army_id === first.armyId);
    const row2 = battles.find((b) => b.army_id === second.armyId);
    expect(row1?.sim_version).toBe(7);
    expect(row2?.sim_version).toBe(7);
    const b1 = row1?.log;
    const b2 = row2?.log;
    expect(b1?.summary.winner).toBe('attacker');
    expect(b1?.summary.reason).toBe('broken');

    // Compute exact expected guard survivors from V4 events (including pursuit on defender break).
    const guardIds = new Set(
      (b1?.squads ?? [])
        .filter((s) => s.side === 'defender')
        .slice(-1)
        .map((s) => s.id),
    );
    const guardStart = (b1?.squads ?? []).find((s) => guardIds.has(s.id))?.size ?? 0;
    expect(guardStart).toBe(56);
    let expectedGuard = guardStart;
    let pursuitDeaths = 0;
    let active = true;
    for (const e of b1?.events ?? []) {
      if (e.kind === 'hit' && guardIds.has(e.target)) expectedGuard -= e.killed;
      else if (e.kind === 'heal' && guardIds.has(e.target)) expectedGuard += e.back;
      else if (e.kind === 'death' && guardIds.has(e.s)) {
        expectedGuard = 0;
        active = false;
      } else if (e.kind === 'rout' && guardIds.has(e.s)) active = false;
      else if (e.kind === 'break' && e.side === 'defender' && active && expectedGuard > 0) {
        pursuitDeaths = Math.round(expectedGuard * BATTLE_SIM_V4.cohesion.pursuit);
        expectedGuard -= pursuitDeaths;
      }
    }
    expect(pursuitDeaths).toBeGreaterThan(0);
    expect(expectedGuard).toBeGreaterThan(0);
    expect(expectedGuard).toBeLessThan(guardStart);
    expect(guardAfter1).toBe(expectedGuard);
    expect(realLevyAfter1).toBe(
      (b1?.summary.defender.remaining.levy ?? 0) + (b1?.summary.defender.fled.levy ?? 0) - expectedGuard,
    );
    expect(realLevyAfter1).toBeGreaterThan(0);
    expect(realLevyAfter1).toBeLessThanOrEqual(4);
    expect(b2?.summary.defender.start.levy ?? 0).toBe(expectedGuard + realLevyAfter1);
  });
});

describe('Combat V4 full deployment', { timeout: 30_000 }, () => {
  const MIX = {
    levy: 120,
    spearman: 140,
    swordsman: 120,
    archer: 140,
    healer: 40,
    cavalry: 30,
    catapult: 10,
  };
  const LEGACY_MIX = { levy: 150, spearman: 180, swordsman: 140, archer: 120, healer: 10 };
  const men = (cells: readonly { size: number }[]) => cells.reduce((n, c) => n + c.size, 0);

  async function ownTarget(): Promise<void> {
    await db.query("update regions set owner_kingdom_id = $1, terrain = 'plains' where id = $2", [
      kB,
      target,
    ]);
  }

  it('V4: a big garrison and a big army both start with every soldier deployed', async () => {
    await setup('v4');
    await ownTarget();
    await setGarrison(target, MIX);
    const def = await resolveRegionDefence(db, target);
    expect(def.side.squads.length).toBeGreaterThan(FORMATION.maxSquads);
    expect(men(def.side.squads)).toBe(600);
    expect(def.side.squads.every((s) => s.col !== null && s.row !== null)).toBe(true);

    await setGarrison(home, MIX);
    const army = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: MIX,
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string };
    const atk = await resolveArmyAttack(db, army.armyId);
    expect(atk.squads.length).toBeGreaterThan(FORMATION.maxSquads);
    expect(men(atk.squads)).toBe(600);
    expect(atk.squads.every((s) => s.col !== null && s.row !== null)).toBe(true);
    const trial = await post('training', {
      dummy: 'balanced',
      squads: atk.squads.map(({ unit, size, col, row }) => ({ unit, size, col, row })),
    });
    expect(trial.statusCode).toBe(200);
    const log = trial.json().battle.log as SimV4Log;
    expect(men(log.squads.filter((s) => s.side === 'attacker'))).toBe(600);
    expect(log.squads.every((s) => s.x !== null && s.y !== null)).toBe(true);
  });

  it('legacy seasons keep the 8-squad cap, so a big side leaves troops out', async () => {
    await setup('default');
    await ownTarget();
    await setGarrison(target, LEGACY_MIX);
    const def = await resolveRegionDefence(db, target);
    expect(def.side.squads.length).toBeLessThanOrEqual(FORMATION.maxSquads);
    expect(men(def.side.squads)).toBeLessThan(600);
    // More than 8 cells is refused outright (reserves count inside the 8).
    const nine = Array.from({ length: 9 }, () => ({ unit: 'levy', size: 20, col: null, row: null }));
    const res = await app.inject({
      method: 'PUT',
      url: `/rooms/${roomId}/regions/${target}/formation`,
      headers: as(B),
      payload: { cells: nine, fortPieces: [] },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('formation_too_many_squads');
  });

  it('V4: a saved formation gets later reinforcements on the board and accepts more than eight cells', async () => {
    await setup('v4');
    await ownTarget();
    await setGarrison(target, { levy: 180 });
    const cells = Array.from({ length: 9 }, (_, i) => ({
      unit: 'levy',
      size: 20,
      col: i % 3,
      row: Math.floor(i / 3),
    }));
    const saved = await db.query<{ id: string }>('select id from kingdoms where id = $1', [kB]);
    expect(saved).toHaveLength(1);
    const res = await app.inject({
      method: 'PUT',
      url: `/rooms/${roomId}/regions/${target}/formation`,
      headers: as(B),
      payload: { cells, fortPieces: [] },
    });
    expect(res.statusCode).toBe(200);
    await setGarrison(target, { levy: 300 });
    const def = await resolveRegionDefence(db, target);
    expect(men(def.side.squads)).toBe(300);
    expect(def.side.squads.every((s) => s.col !== null)).toBe(true);
    expect(def.side.squads.length).toBeGreaterThan(8);
  });

  it('V4: guard accounting counts the distinct guard squad deployed with the stationed troops', async () => {
    await setup('v4');
    setBattleSeedSource(() => 'v4-open-guard-seed');
    await ownTarget();
    await db.query(
      "update region_slots set building = 'fort', level = 3 where region_id = $1 and position = 0",
      [target],
    );
    // 76 - 5 = 71 free guards form a distinct squad alongside five spearmen.
    await setGarrison(target, { spearman: 5 });
    await setGarrison(home, { archer: 80 });
    const def = await resolveRegionDefence(db, target);
    expect(def.militia).toBe(71);
    expect(def.side.squads.at(-1)).toMatchObject({ unit: 'levy', size: 71, col: expect.any(Number) });
    const { armyId, arrivesAt } = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { archer: 60 },
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    clock = arrivesAt;
    const [row] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [armyId]);
    const guardRemaining = new Map<string, number>();
    await db.transaction((tx) => completeWarning(tx, { armyId, legId: row?.leg_id }, clock));
    await db.transaction((tx) => completeArrival(tx, { armyId, legId: row?.leg_id }, clock, guardRemaining));
    const [battle] = await db.query<{ log: SimV4Log }>('select log from battles');
    const log = battle?.log as SimV4Log;
    const guardIds = new Set(
      log.squads
        .filter((s) => s.side === 'defender')
        .slice(-1)
        .map((s) => s.id),
    );
    let alive = 71;
    const state = new Map([...guardIds].map((i) => [i, { alive: log.squads[i]?.size ?? 0, active: true }]));
    for (const e of log.events) {
      const g =
        'target' in e ? state.get(e.target as number) : 's' in e ? state.get(e.s as number) : undefined;
      if (e.kind === 'hit' && g) g.alive -= e.killed;
      else if (e.kind === 'heal' && g) g.alive += e.back;
      else if (e.kind === 'death' && g) {
        g.alive = 0;
        g.active = false;
      } else if (e.kind === 'rout' && g) g.active = false;
      else if (e.kind === 'break' && e.side === 'defender')
        for (const x of state.values())
          if (x.active && x.alive > 0) x.alive -= Math.round(x.alive * BATTLE_SIM_V4.cohesion.pursuit);
    }
    alive = [...state.values()].reduce((n, g) => n + g.alive, 0);
    expect(guardRemaining.get(target)).toBe(alive);
    expect(log.squads.every((s) => s.x !== null && s.y !== null)).toBe(true);
    expect(log.events.some((e) => e.kind === 'enter')).toBe(false);
  });
});
