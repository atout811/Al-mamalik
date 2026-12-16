/**
 * Combat V2 seasons (owner decision 2026-12-05): the room owner switches the ruleset on in the lobby; only then can the
 * catapult be trained and every battle runs by `BATTLE_SIM_V2` (cohesion, sim version 5). Other seasons are unchanged.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { TRAIN_UNITS, trainMs, type SeasonMapView, type SimLog } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { regionTroops } from './services/armyRoster.ts';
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

async function setup(combatV2: boolean | undefined): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'combat-v2-fixed-seed');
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
  if (combatV2 !== undefined) {
    const res = await post('settings', { combatV2 });
    expect(res.statusCode).toBe(200);
  }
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

/** A finished barracks in the capital at `level`, and a stockpile that can pay for catapults. */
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
    `update kingdoms set food_amount = 2000, wood_amount = 2000, iron_amount = 1000, gold_amount = 1000,
       resources_updated_at = $2 where id = $1`,
    [kA, new Date(clock).toISOString()],
  );
  return capitalId;
}

describe('a season without Combat V2 (the default)', { timeout: 30_000 }, () => {
  it('cannot train or field a catapult and fights by the version 4 rules', async () => {
    await setup(undefined);
    expect((await lobby()).combatV2).toBeUndefined();
    const capitalId = await barracks(3);
    const train = await post('train', { regionId: capitalId, unit: 'catapult', count: 5 });
    expect(train.statusCode).toBe(409);
    expect(train.json().error).toBe('unit_unavailable');

    await setGarrison(home, { spearman: 40, swordsman: 20, archer: 20 });
    const march = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { spearman: 40, catapult: 5 },
      goal: 'occupy',
    });
    expect(march.statusCode).toBe(409);
    const formation = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { spearman: 40 },
      goal: 'occupy',
      formation: { cells: [{ unit: 'catapult', size: 5, col: 2, row: 2 }] },
    });
    expect(formation.json().error).toBe('formation_bad_cell');

    await setGarrison(target, { levy: 5 });
    const ok = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { spearman: 40, swordsman: 20, archer: 20 },
      goal: 'occupy',
    });
    clock = ok.json().army.arrivesAt as number;
    await run();
    const [b] = await db.query<{ sim_version: number; log: SimLog }>('select sim_version, log from battles');
    expect(b?.sim_version).toBe(4);
    expect(b?.log.rounds.flat().some((e) => e.t === 'cohesion' || e.t === 'break')).toBe(false);
    expect(b?.log.summary.attacker.start).not.toHaveProperty('catapult');
  });

  it('refuses a bad combatV2 option and a non-owner', async () => {
    await setup(undefined);
    expect((await post('settings', { combatV2: 'yes' })).json().error).toBe('bad_combat_v2');
    expect((await post('settings', { combatV2: true }, B)).statusCode).toBe(403);
    expect((await lobby()).combatV2).toBeUndefined();
  });
});

describe('a Combat V2 season', { timeout: 30_000 }, () => {
  it('shows the flag in the lobby, trains the catapult at the barracks, and keeps it off other seasons', async () => {
    await setup(true);
    expect((await lobby()).combatV2).toBe(true);
    const capitalId = await barracks(1);
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 5 })).json().error).toBe(
      'unit_locked',
    );
    await db.query(`update region_slots set level = 2 where region_id = $1 and building = 'barracks'`, [
      capitalId,
    ]);
    const before = (
      await db.query<{ food: number; wood: number; iron: number; gold: number }>(
        `select food_amount as food, wood_amount as wood, iron_amount as iron, gold_amount as gold
       from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 5 })).statusCode).toBe(200);
    const after = (
      await db.query<{ food: number; wood: number; iron: number; gold: number }>(
        `select food_amount as food, wood_amount as wood, iron_amount as iron, gold_amount as gold
       from kingdoms where id = $1`,
        [kA],
      )
    )[0];
    const cost = TRAIN_UNITS.catapult.cost;
    expect((before?.food ?? 0) - (after?.food ?? 0)).toBeCloseTo((cost.food ?? 0) * 5, 0);
    expect((before?.iron ?? 0) - (after?.iron ?? 0)).toBeCloseTo((cost.iron ?? 0) * 5, 0);
    clock += trainMs('catapult', 5, 2) + MIN;
    await run();
    expect(await garrisonOf(capitalId)).toMatchObject({ catapult: 5 });
    await db.query(
      `update kingdoms set food_amount = 2000, wood_amount = 2000, iron_amount = 1000, gold_amount = 1000, resources_updated_at = $2 where id = $1`,
      [kA, new Date(clock).toISOString()],
    );
    // more than one squad's worth may be trained: there is no cap
    expect((await post('train', { regionId: capitalId, unit: 'catapult', count: 10 })).statusCode).toBe(200);
  });

  it('marches and fights with catapults: version 5 log, cohesion events, exact accounting', async () => {
    await setup(true);
    await setGarrison(home, { spearman: 40, swordsman: 20, archer: 20, catapult: 10 });
    await setGarrison(target, { levy: 30, spearman: 20 });
    const army = { spearman: 40, swordsman: 20, archer: 20, catapult: 10 };
    const res = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: army,
      goal: 'occupy',
      formation: {
        cells: [
          { unit: 'spearman', size: 40, col: 0, row: 2 },
          { unit: 'swordsman', size: 20, col: 0, row: 1 },
          { unit: 'archer', size: 20, col: 1, row: 2 },
          { unit: 'catapult', size: 5, col: 2, row: 2 },
          { unit: 'catapult', size: 5, col: 2, row: 1 },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(await garrisonOf(home)).toEqual({});
    clock = res.json().army.arrivesAt as number;
    await run();
    const [b] = await db.query<{ sim_version: number; log: SimLog }>('select sim_version, log from battles');
    expect(b?.sim_version).toBe(5);
    expect(b?.log.sim_version).toBe(5);
    const events = b?.log.rounds.flat() ?? [];
    expect(events.some((e) => e.t === 'cohesion')).toBe(true);
    const sides = [b?.log.summary.attacker, b?.log.summary.defender];
    for (const s of sides)
      for (const u of ['levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult'] as const)
        expect((s?.remaining[u] ?? 0) + (s?.fled[u] ?? 0) + (s?.lost[u] ?? 0)).toBe(s?.start[u] ?? 0);
    // Road upkeep may cost a few men of every type on the way; the catapults that arrive all take the field.
    const fielded = (b?.log.squads ?? []).filter((s) => s.side === 'attacker' && s.unit === 'catapult');
    expect(b?.log.summary.attacker.start.catapult ?? 0).toBeGreaterThan(0);
    expect(b?.log.summary.attacker.start.catapult).toBe(fielded.reduce((n, s) => n + s.size, 0));
    // The map (terrain) is random per season, so the fight ends either way; the log must agree with its reason.
    expect(events.filter((e) => e.t === 'break')).toHaveLength(b?.log.summary.reason === 'broken' ? 1 : 0);
    // The army that won holds the land with exactly the catapults that came through.
    const att = b?.log.summary.attacker;
    if (b?.log.summary.winner === 'attacker')
      expect((await garrisonOf(target)).catapult ?? 0).toBe(
        (att?.remaining.catapult ?? 0) + (att?.fled.catapult ?? 0),
      );
  });
});
