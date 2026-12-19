/**
 * Combat V5 seasons ("Free-form Warfare", `sim_version: 8`): the room owner switches `combatV5` on in the lobby
 * (exclusive with V2/V3/V4); formations are free-form cells `{unit, size, x, y}` checked against the region's
 * arena; marches, the training arena and the daily-clash guard accounting run on `simulateBattleV5`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ALL_SIM_UNITS,
  BATTLE_SIM_V5,
  FORMATION_V5,
  arenaForRegion,
  autoFormationV5,
  isSimV5Log,
  placementProblemV5,
  survivorsOf,
  type BattleReplayView,
  type SeasonMapView,
  type SimCounts,
  type SimV5Arena,
  type SimV5Log,
  type TerrainId,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { armyUnits, regionTroops } from './services/armyRoster.ts';
import { completeArrival, completeWarning } from './services/march.ts';
import { resolveArmyAttackV5, resolveRegionDefenceV5 } from './services/formations.ts';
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

async function setup(mode: 'default' | 'v5', opts: { start?: boolean } = {}): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'combat-v5-fixed-seed');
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
  if (mode === 'v5') expect((await post('settings', { combatV5: true })).statusCode).toBe(200);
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
const get = (path: string, who = A) =>
  app.inject({ method: 'GET', url: `/rooms/${roomId}/${path}`, headers: as(who) });
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const put = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'PUT', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});
const lobby = async () =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}`, headers: as(A) })).json().room.season;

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

/** The arena the server uses for a region (same key, same terrain). */
async function arenaOf(regionId: string, fortLevel?: number): Promise<SimV5Arena> {
  const [r] = await db.query<{ season_id: string; terrain: TerrainId }>(
    'select season_id, terrain from regions where id = $1',
    [regionId],
  );
  if (!r) throw new Error('no such region');
  return arenaForRegion(r.season_id, { id: regionId, terrain: r.terrain }, fortLevel);
}

async function ownTarget(): Promise<void> {
  await db.query("update regions set owner_kingdom_id = $1, terrain = 'plains' where id = $2", [kB, target]);
}

const men = (cells: readonly { size: number }[]) => cells.reduce((n, c) => n + c.size, 0);

describe('Combat V5 lobby settings & mutual exclusivity', { timeout: 30_000 }, () => {
  it('V5 is exclusive with V2/V3/V4, owner only, and survives into the next season', async () => {
    await setup('default', { start: false });
    expect((await lobby()).combatV5).toBeUndefined();
    expect((await post('settings', { combatV5: 'yes' })).statusCode).toBe(400);
    expect((await post('settings', { combatV5: true }, B)).statusCode).toBe(403);

    expect((await post('settings', { combatV4: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV4: true });
    // V5 on clears V4; each older ruleset on clears V5.
    expect((await post('settings', { combatV5: true })).statusCode).toBe(200);
    expect(await lobby()).toMatchObject({ combatV5: true });
    expect((await lobby()).combatV4).toBeUndefined();
    for (const older of ['combatV2', 'combatV3', 'combatV4'] as const) {
      expect((await post('settings', { [older]: true })).statusCode).toBe(200);
      expect(await lobby()).toMatchObject({ [older]: true });
      expect((await lobby()).combatV5).toBeUndefined();
      expect((await post('settings', { combatV5: true })).statusCode).toBe(200);
      expect((await lobby())[older]).toBeUndefined();
    }
    // Switching V5 off leaves no ruleset on.
    expect((await post('settings', { combatV5: false })).statusCode).toBe(200);
    expect((await lobby()).combatV5).toBeUndefined();

    expect((await post('settings', { combatV5: true })).statusCode).toBe(200);
    await post('start');
    const [s] = await db.query<{ ends_at: Date }>('select ends_at from seasons limit 1');
    clock = (s?.ends_at.getTime() ?? clock) + MIN;
    await run();
    const next = await post('seasons');
    expect(next.statusCode).toBe(200);
    expect(next.json().room.season.combatV5).toBe(true);
    expect(next.json().room.season.combatV4).toBeUndefined();
  });
});

describe('a Combat V5 season: formations', { timeout: 60_000 }, () => {
  it('saves valid V5 formations, rejects invalid ones, and serves the arena', async () => {
    await setup('v5');
    const map = await getMap();
    const capitalId = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId as string;
    await setGarrison(capitalId, { spearman: 40, archer: 20, cavalry: 8, catapult: 4 });
    const arena = await arenaOf(capitalId);
    const auto = autoFormationV5(arena, 'defender', { spearman: 40, archer: 20, cavalry: 8, catapult: 4 });
    const url = `regions/${capitalId}/formation`;

    const ok = await put(url, { cells: auto, fortPieces: [] });
    expect(ok.statusCode).toBe(200);
    const view = ok.json().formation;
    expect(view).toMatchObject({ combat: 'v5', source: 'saved', regionId: capitalId });
    expect(view.arena.version).toBe(arena.version);
    expect(view.arena.rows).toEqual(arena.rows);
    expect(view.cells).toEqual(auto);

    const bad = async (cells: unknown, fortPieces: unknown = []) => {
      const res = await put(url, { cells, fortPieces });
      return [res.statusCode, res.json().error] as const;
    };
    // Old col/row cells do not belong in a V5 season.
    expect(await bad([{ unit: 'spearman', size: 5, col: 0, row: 0 }])).toEqual([409, 'formation_bad_cell']);
    // Outside the defender band, on top of another squad, or past what stands there.
    expect(await bad([{ unit: 'spearman', size: 5, x: 18, y: 40 }])).toEqual([409, 'formation_bad_cell']);
    expect(
      await bad([
        { unit: 'spearman', size: 5, x: 18, y: 5 },
        { unit: 'spearman', size: 5, x: 19, y: 5 },
      ]),
    ).toEqual([409, 'formation_bad_cell']);
    expect(await bad([{ unit: 'spearman', size: 41, x: 18, y: 5 }])).toEqual([
      409,
      'formation_not_enough_troops',
    ]);
    // A piece the fort level does not allow (fort level 0 here).
    expect(await bad([], [{ piece: 'wall', x: 18, y: 10 }])).toEqual([409, 'formation_bad_piece']);
    // Schema limits are 400s.
    expect(
      (await put(url, { cells: [{ unit: 'spearman', size: 5, x: 99, y: 5 }], fortPieces: [] })).statusCode,
    ).toBe(400);
    expect(
      (
        await put(url, {
          cells: Array.from({ length: FORMATION_V5.maxSquads + 1 }, () => ({
            unit: 'levy',
            size: 1,
            x: 1,
            y: 1,
          })),
          fortPieces: [],
        })
      ).statusCode,
    ).toBe(400);
    // The region keeps the last good formation.
    expect((await get(url)).json().formation.cells).toEqual(auto);
  });

  it('refuses V5 cells in an older season and V4 cells in a V5 season for templates too', async () => {
    await setup('v5');
    const v4cells = [{ unit: 'levy', share: 1, col: 0, row: 1 }];
    expect((await post('formation-templates', { name: 'قديم', cells: v4cells })).statusCode).toBe(409);
    const tpl = await post('formation-templates', {
      name: 'جديد',
      kind: 'attack',
      cells: [
        { unit: 'spearman', share: 0.5, x: 10, y: 36 },
        { unit: 'spearman', share: 0.5, x: 25, y: 36 },
        { unit: 'archer', share: 1, x: 18, y: 42 },
      ],
    });
    expect(tpl.statusCode).toBe(200);
    expect(tpl.json().templates[0].cells[0]).toMatchObject({ x: 10, y: 36 });
    // A defence template needs the defender band (rows 0..13).
    const wrongBand = await post('formation-templates', {
      name: 'غلط',
      kind: 'defence',
      cells: [{ unit: 'spearman', share: 1, x: 10, y: 36 }],
    });
    expect(wrongBand.statusCode).toBe(409);
    expect(wrongBand.json().error).toBe('formation_bad_cell');

    await teardownAndSetupDefault();
    expect(
      (
        await post('formation-templates', {
          name: 'v5-في-قديم',
          cells: [{ unit: 'levy', share: 1, x: 10, y: 5 }],
        })
      ).statusCode,
    ).toBe(409);
  });

  async function teardownAndSetupDefault() {
    await db.close();
    await setup('default');
  }

  it('serves a region arena to its owner and to who has seen it, never an unseen one', async () => {
    await setup('v5');
    const own = await get(`regions/${home}/arena`);
    expect(own.statusCode).toBe(200);
    const arena = own.json().arena as SimV5Arena;
    expect(arena.rows).toHaveLength(arena.height);
    expect(arena.fortLevel).toBeTypeOf('number');
    expect(arena.rows).toEqual((await arenaOf(home)).rows);
    // A neutral neighbour of my land is visible: same geometry the battle would use.
    const seen = await get(`regions/${target}/arena`);
    expect(seen.statusCode).toBe(200);
    expect(seen.json().arena.fortLevel).toBeUndefined();
    expect(seen.json().arena.rows).toEqual((await arenaOf(target)).rows);
    // A region B owns and A has never seen.
    const [far] = await db.query<{ id: string }>(
      `select r.id from regions r where r.id not in (
         select region_a from region_adjacency where region_b in (select id from regions where owner_kingdom_id = $1)
         union select region_b from region_adjacency where region_a in (select id from regions where owner_kingdom_id = $1)
         union select id from regions where owner_kingdom_id = $1) limit 1`,
      [kA],
    );
    expect((await get(`regions/${far?.id}/arena`)).statusCode).toBe(404);
  });

  it('is a 409 outside Combat V5 seasons', async () => {
    await setup('default');
    const res = await get(`regions/${home}/arena`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('not_combat_v5');
  });

  it('never fails a battle because of a saved formation: stale or impossible cells are repaired', async () => {
    await setup('v5');
    await ownTarget();
    await setGarrison(target, { levy: 40, archer: 25, healer: 6 });
    const arena = await arenaOf(target);
    const first = autoFormationV5(arena, 'defender', { levy: 40, archer: 25, healer: 6 });
    expect((await put(`regions/${target}/formation`, { cells: first, fortPieces: [] }, B)).statusCode).toBe(
      200,
    );
    // Troops change after saving: more men, one unit gone.
    await setGarrison(target, { levy: 90, healer: 6, swordsman: 12 });
    const def = await resolveRegionDefenceV5(db, target);
    expect(men(def.cells)).toBe(108 + def.militia);
    expect(placementProblemV5(def.arena, 'defender', def.side.squads, def.side.fortPieces ?? [])).toBeNull();
    // Garbage straight in the database (the check constraints allow any cell inside 0..63): still deployable.
    await db.query(`update formations set cells = $2::jsonb where region_id = $1`, [
      target,
      JSON.stringify([
        { unit: 'levy', size: 500, x: 60, y: 60 },
        { unit: 'archer', size: 3, x: 0, y: 0 },
      ]),
    ]);
    const repaired = await resolveRegionDefenceV5(db, target);
    expect(men(repaired.cells)).toBe(108 + repaired.militia);
    expect(
      placementProblemV5(repaired.arena, 'defender', repaired.side.squads, repaired.side.fortPieces ?? []),
    ).toBeNull();
  });
});

describe('a Combat V5 season: battles', { timeout: 120_000 }, () => {
  it('trains cavalry and catapults, and the practice arena fights as sim_version 8', async () => {
    await setup('v5');
    const capital = await barracksCapital();
    expect((await post('train', { regionId: capital, unit: 'cavalry', count: 5 })).statusCode).toBe(200);
    expect((await post('train', { regionId: capital, unit: 'catapult', count: 3 })).statusCode).toBe(200);

    const res = await post('training', {
      dummy: 'balanced',
      terrain: 'river',
      squads: [
        { unit: 'spearman', size: 30, col: 0, row: 2 },
        { unit: 'cavalry', size: 10, col: 0, row: 1 },
        { unit: 'archer', size: 15, col: 1, row: 2 },
      ],
    });
    expect(res.statusCode).toBe(200);
    const battle = res.json().battle as BattleReplayView;
    expect(battle.log.sim_version).toBe(8);
    const log = battle.log as unknown as SimV5Log;
    expect(isSimV5Log(log)).toBe(true);
    expect(log.arena.terrain).toBe('river');
    expect(log.events.some((e) => e.kind === 'end')).toBe(true);

    const replay = await app.inject({ method: 'GET', url: `/battles/${battle.id}`, headers: as(A) });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().battle.log.sim_version).toBe(8);

    // Compare runs both formations on the same seed.
    const compared = await post('training/compare', {
      dummy: 'fenced',
      terrain: 'plain',
      original: [{ unit: 'spearman', size: 20, col: 0, row: 2 }],
      revised: [
        { unit: 'spearman', size: 20, col: 0, row: 2 },
        { unit: 'archer', size: 20, col: 1, row: 2 },
      ],
    });
    expect(compared.statusCode).toBe(200);
    expect(compared.json().original.log.sim_version).toBe(8);
    expect(compared.json().revised.log.sim_version).toBe(8);

    // Compare with V5 free-form coordinates preserves submitted squad placements instead of overwriting with autoFormationV5.
    const comparedV5 = await post('training/compare', {
      dummy: 'fenced',
      terrain: 'plain',
      original: [
        { unit: 'spearman', size: 20, x: 8, y: 36 },
        { unit: 'archer', size: 15, x: 8, y: 42 },
      ],
      revised: [
        { unit: 'spearman', size: 20, x: 26, y: 36 },
        { unit: 'archer', size: 15, x: 26, y: 42 },
      ],
    });
    expect(comparedV5.statusCode).toBe(200);
    const origLog = comparedV5.json().original.log as SimV5Log;
    const revLog = comparedV5.json().revised.log as SimV5Log;
    const origAtk = origLog.squads.filter((s) => s.side === 'attacker');
    const revAtk = revLog.squads.filter((s) => s.side === 'attacker');
    expect(origAtk.map((s) => [s.x, s.y])).toEqual([
      [8, 36],
      [8, 42],
    ]);
    expect(revAtk.map((s) => [s.x, s.y])).toEqual([
      [26, 36],
      [26, 42],
    ]);
  });

  async function barracksCapital(): Promise<string> {
    const map = await getMap();
    const capitalId = map.kingdoms.find((k) => k.id === map.myKingdomId)?.capitalRegionId as string;
    expect(
      (await post('build/slot', { regionId: capitalId, position: 1, building: 'barracks' })).statusCode,
    ).toBe(200);
    clock += 11 * MIN;
    await run();
    await db.query(`update region_slots set level = 3 where region_id = $1 and building = 'barracks'`, [
      capitalId,
    ]);
    await db.query(
      `update kingdoms set food_amount = 3000, wood_amount = 3000, iron_amount = 2000, gold_amount = 2000,
         resources_updated_at = $2 where id = $1`,
      [kA, new Date(clock).toISOString()],
    );
    return capitalId;
  }

  it('a march into a V5 region resolves as sim_version 8 and applies survivors', async () => {
    await setup('v5');
    const units: SimCounts = { spearman: 30, swordsman: 20, archer: 20, cavalry: 10, catapult: 5 };
    await setGarrison(home, units);
    await setGarrison(target, { levy: 25, spearman: 20, archer: 15 });
    const arena = await arenaOf(target);
    const cells = autoFormationV5(arena, 'attacker', units);

    // Invalid attack formations are refused with the V5 problem codes.
    const refused = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units,
      goal: 'occupy',
      formation: { cells: [{ unit: 'spearman', size: 30, x: 18, y: 3 }] },
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe('formation_bad_cell');
    const oldShape = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units,
      goal: 'occupy',
      formation: { cells: [{ unit: 'spearman', size: 30, col: 0, row: 1 }] },
    });
    expect(oldShape.statusCode).toBe(409);

    const march = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units,
      goal: 'occupy',
      formation: { cells },
    });
    expect(march.statusCode).toBe(200);
    const armyId = march.json().army.armyId as string;
    // The army's formation reads back with the arena of its target.
    const view = (await get(`armies/${armyId}/formation`)).json().formation;
    expect(view).toMatchObject({ combat: 'v5', armyId });
    expect(view.arena.rows).toEqual(arena.rows);
    expect(view.cells).toEqual(cells);

    clock = march.json().army.arrivesAt as number;
    await run();
    const [b] = await db.query<{ sim_version: number; log: SimV5Log; result: string }>(
      "select sim_version, log, result from battles where kind = 'march'",
    );
    expect(b?.sim_version).toBe(8);
    if (!b || !isSimV5Log(b.log)) throw new Error('expected a V5 march log');
    expect(b.log.arena.key).toContain(target);
    expect(b.log.events.some((e) => e.kind === 'end')).toBe(true);
    for (const side of [b.log.summary.attacker, b.log.summary.defender])
      for (const u of ALL_SIM_UNITS)
        expect((side.remaining[u] ?? 0) + (side.fled[u] ?? 0) + (side.lost[u] ?? 0)).toBe(side.start[u] ?? 0);
    // Wages and food may thin the army on the road; everyone who is left fights (V5 deploys every soldier).
    for (const u of ALL_SIM_UNITS)
      expect(b.log.summary.attacker.start[u] ?? 0).toBeLessThanOrEqual(units[u] ?? 0);
    expect(men(b.log.squads.filter((s) => s.side === 'attacker'))).toBe(
      Object.values(b.log.summary.attacker.start).reduce((n, v) => n + (v ?? 0), 0),
    );
    // Survivors are applied to the army exactly as for the older rulesets.
    const left = survivorsOf(b.log.summary.attacker);
    const kept: SimCounts = { ...(await armyUnits(db, armyId)) };
    // An occupying army becomes the garrison of the new land.
    if (b.result === 'attacker')
      for (const [u, n] of Object.entries(await regionTroops(db, target)))
        kept[u as keyof SimCounts] = (kept[u as keyof SimCounts] ?? 0) + n;
    for (const u of ALL_SIM_UNITS) expect(kept[u] ?? 0).toBe(left[u] ?? 0);
    if (b.result === 'defender') {
      expect(await regionTroops(db, target)).not.toEqual({ levy: 25, spearman: 20, archer: 15 });
    }
  });

  it('repeats the same battle from the same seed and region geometry', async () => {
    await setup('v5');
    const units: SimCounts = { spearman: 40, archer: 20 };
    await setGarrison(home, units);
    await setGarrison(target, { levy: 30 });
    const march = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units,
      goal: 'occupy',
    });
    expect(march.statusCode).toBe(200);
    clock = march.json().army.arrivesAt as number;
    await run();
    const [b] = await db.query<{ log: SimV5Log }>("select log from battles where kind = 'march'");
    const def = await resolveRegionDefenceV5(db, target);
    expect(def.arena.rows).toEqual(b?.log.arena.rows);
  });

  it('daily clash: free home guard is the last defender squad and its losses are tracked from V5 logs', async () => {
    await setup('v5');
    setBattleSeedSource(() => 'v5-guard-seed');
    await ownTarget();
    await db.query(
      "update region_slots set building = 'fort', level = 3 where region_id = $1 and position = 0",
      [target],
    );
    // A level-3 fort holds 76 defenders: 71 free guards stand beside five spearmen.
    await setGarrison(target, { spearman: 5 });
    await setGarrison(home, { archer: 80 });
    const def = await resolveRegionDefenceV5(db, target);
    expect(def.militia).toBe(71);
    expect(def.side.squads.at(-1)).toMatchObject({ unit: 'levy', size: 71 });
    expect(def.arena.fortLevel).toBe(3);
    expect(def.side.fortPieces?.length).toBe(5);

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
    const [battle] = await db.query<{ sim_version: number; log: SimV5Log }>(
      'select sim_version, log from battles',
    );
    expect(battle?.sim_version).toBe(8);
    const log = battle?.log as SimV5Log;
    const lastDefender = log.squads.filter((s) => s.side === 'defender').at(-1);
    expect(lastDefender).toMatchObject({ unit: 'levy', size: 71 });
    const state = new Map([[lastDefender?.id ?? -1, { alive: 71, active: true }]]);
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
          if (x.active && x.alive > 0) x.alive -= Math.round(x.alive * BATTLE_SIM_V5.cohesion.pursuit);
    }
    const alive = [...state.values()].reduce((n, g) => n + g.alive, 0);
    expect(guardRemaining.get(target)).toBe(alive);
    expect(alive).toBeGreaterThanOrEqual(0);
    expect(alive).toBeLessThanOrEqual(71);
  });

  it('resolves the army attack against the target arena even after its troops changed', async () => {
    await setup('v5');
    await ownTarget();
    const units: SimCounts = { spearman: 30, archer: 20 };
    await setGarrison(home, units);
    const arena = await arenaOf(target);
    const march = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units,
      goal: 'raid',
      raidAction: 'loot',
      formation: { cells: autoFormationV5(arena, 'attacker', units) },
    });
    const armyId = march.json().army.armyId as string;
    await db.query('update army_units set count = 12 where army_id = $1 and unit_type = $2', [
      armyId,
      'spearman',
    ]);
    const side = await resolveArmyAttackV5(db, armyId, arena);
    expect(men(side.squads)).toBe(32);
    expect(placementProblemV5(arena, 'attacker', side.squads)).toBeNull();
  });
});

describe('Combat V5 database constraints', { timeout: 30_000 }, () => {
  it('accepts V5 cells, keeps accepting V4 cells, and rejects malformed ones', async () => {
    await setup('v5');
    const [k] = await db.query<{ id: string; capital_region_id: string }>(
      'select id, capital_region_id from kingdoms where id = $1',
      [kA],
    );
    const rejects = async (cells: unknown, regionId: string | null = null) => {
      try {
        await db.transaction(async (tx) => {
          await tx.query(
            `insert into formations (kingdom_id, region_id, army_id, cells) values ($1, $2, null, $3::jsonb)`,
            [k?.id, regionId ?? k?.capital_region_id, JSON.stringify(cells)],
          );
          throw new Error('rollback');
        });
        return false;
      } catch (err) {
        return !(err instanceof Error && err.message === 'rollback');
      }
    };
    const v5 = (x: unknown, y: unknown, unit = 'spearman') => ({ unit, size: 20, x, y });
    // The capital has no formation yet, so the first insert in each probe is the only one.
    expect(await rejects([v5(18, 36)])).toBe(false);
    expect(await rejects(Array.from({ length: 48 }, (_, i) => v5(i % 36, 40)))).toBe(false);
    expect(await rejects([{ unit: 'cavalry', size: 5, col: 2, row: 4 }])).toBe(false); // V4 cell
    expect(await rejects([{ unit: 'levy', size: 5, col: null, row: null }])).toBe(false); // V4 reserve
    expect(await rejects(Array.from({ length: 49 }, (_, i) => v5(i % 36, 40)))).toBe(true);
    expect(await rejects([v5(101, 10)])).toBe(true); // the V6 migration widened the DB bound from 63 to 100 x 200 (the app still bounds V5 cells)
    expect(await rejects([v5(-1, 10)])).toBe(true);
    expect(await rejects([v5(3.5, 10)])).toBe(true);
    expect(await rejects([v5('3', 10)])).toBe(true);
    expect(await rejects([{ unit: 'spearman', size: 20, x: 3 }])).toBe(true); // x without y
    expect(await rejects([v5(3, 10, 'dragon')])).toBe(true);
    expect(await rejects([{ unit: 'spearman', size: 0, x: 3, y: 3 }])).toBe(true);
    expect(await rejects([{ unit: 'spearman', size: 5, col: 3, row: 0 }])).toBe(true); // old board still bounded

    const tpl = async (cells: unknown) => {
      try {
        await db.transaction(async (tx) => {
          await tx.query(
            `insert into formation_templates (kingdom_id, slot, name, kind, cells) values ($1, 1, 't', 'attack', $2::jsonb)`,
            [kA, JSON.stringify(cells)],
          );
          throw new Error('rollback');
        });
        return false;
      } catch (err) {
        return !(err instanceof Error && err.message === 'rollback');
      }
    };
    expect(await tpl([{ unit: 'archer', share: 0.5, x: 10, y: 40 }])).toBe(false);
    expect(await tpl([{ unit: 'archer', share: 0.5, col: 1, row: 2 }])).toBe(false);
    expect(await tpl([{ unit: 'archer', share: 0.5, x: 101, y: 40 }])).toBe(true);
    expect(await tpl([{ unit: 'archer', share: 1.5, x: 10, y: 40 }])).toBe(true);
    expect(await tpl([{ unit: 'archer', x: 10, y: 40 }])).toBe(true);
  });
});
