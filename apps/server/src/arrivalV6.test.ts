/**
 * Tactical Ranks arrival (`sim_version: 15`): battle resolution on arrival (both win paths, reserve retreat & refill,
 * 1h protection, terrain mapping, determinism, 35–90 bandits, 150 return cap, expeditions + trap placement/consumption)
 * and read-only preview.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  V6_UNITS,
  autoFormationRanks,
  banditsToV6,
  computeExpeditionCharges,
  newExpedition,
  simulateCombatRanks,
  toCombatRanksSide,
  v6BattleTerrain,
  type SeasonMapView,
} from '@mamalik/shared';
import { resolveExpedition } from './services/expeditions.ts';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { armyUnits, regionTroops } from './services/armyRoster.ts';
import { resolveArmyAttackV6, resolveRegionDefenceV6 } from './services/formationsV6.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
let home = '';
let target = '';
const SEED = 'arrival-ranks-fixed-seed';

async function setup(): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => SEED);
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-v6-arrival' });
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
  await post('settings', { days: 21, speed: 1, combatV6: true });
  await post('start');
  kA = ((await getMap(A)).myKingdomId as string) ?? '';
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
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
  setBattleSeedSource(null);
  await db?.close();
});

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
async function attack(units: Record<string, number>, goal: 'occupy' | 'raid' = 'occupy') {
  const r = await post('armies', {
    fromRegionId: home,
    targetRegionId: target,
    units,
    goal,
    ...(goal === 'raid' ? { raidAction: 'loot' } : {}),
  });
  expect(r.statusCode).toBe(200);
  return r.json().army as { armyId: string; arrivesAt: number };
}
const owner = async (regionId = target) =>
  (
    await db.query<{ owner_kingdom_id: string | null }>(
      'select owner_kingdom_id from regions where id = $1',
      [regionId],
    )
  )[0]?.owner_kingdom_id;
const battles = () =>
  db.query<{
    sim_version: number;
    seed: string;
    result: string;
    log: { sim_version: number; squads: unknown[] };
  }>("select sim_version, seed, result, log from battles where kind = 'march'");
const total = (c: Record<string, number | undefined>) =>
  Object.values(c).reduce((n: number, v) => n + (v ?? 0), 0);
async function ownTargetForB(withNeighbour: boolean): Promise<string | null> {
  await db.query("update regions set owner_kingdom_id = $1, terrain = 'forest' where id = $2", [kB, target]);
  if (!withNeighbour) return null;
  const [n] = await db.query<{ id: string }>(
    `select o.id from region_adjacency a join regions o on o.id = case when a.region_a = $1 then a.region_b else a.region_a end
     where $1 in (a.region_a, a.region_b) and o.id <> $2 and o.owner_kingdom_id is null order by o.map_x, o.map_y limit 1`,
    [target, home],
  );
  if (!n) throw new Error('no second neighbour');
  await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, n.id]);
  await setGarrison(n.id, {});
  return n.id;
}

describe('terrain mapping and bandit scaling (shared)', () => {
  it('maps the 8 map terrains onto the 4 battle terrains, plain when unknown', () => {
    expect(v6BattleTerrain('plains')).toBe('plain');
    expect(v6BattleTerrain('forest')).toBe('forest');
    expect(v6BattleTerrain('mountain')).toBe('mountain');
    expect(v6BattleTerrain('river')).toBe('river');
    expect(v6BattleTerrain('gold_mine')).toBe('mountain');
    for (const t of ['pasture', 'ruins', 'great_citadel', 'nonsense', undefined, null])
      expect(v6BattleTerrain(t)).toBe('plain');
  });
  it('scales neutral bandits to 35..90 soldiers in active unit types', () => {
    for (const old of [
      { levy: 12, spearman: 4 },
      { levy: 14, swordsman: 6, spearman: 4, archer: 4 },
      { levy: 16, swordsman: 10, spearman: 8, archer: 8, healer: 2 },
    ]) {
      const v6 = banditsToV6(old);
      const n = Object.values(v6).reduce((a, b) => a + b, 0);
      expect(n).toBeGreaterThanOrEqual(35);
      expect(n).toBeLessThanOrEqual(90);
      for (const k of Object.keys(v6)) expect(V6_UNITS as readonly string[]).toContain(k);
      expect(Object.keys(v6)).toHaveLength(Object.keys(old).length);
    }
    expect(banditsToV6({})).toEqual({});
  });
});

describe('Tactical Ranks arrival resolution', () => {
  it('persists an expedition exactly once, keeps losses free, and rejects early gear', async () => {
    await setup();
    // The ruin's seed holds the random season id, so this army must win on any seed (40 of 40 sampled).
    const strongRoster = async () =>
      toCombatRanksSide(autoFormationRanks({ shieldbearer: 40, sapper: 60 }, 'plain'), {
        shieldbearer: 4,
        sapper: 4,
      });
    await expect(resolveExpedition(db, kA, 'djinn_crucible', 0, clock, strongRoster)).rejects.toMatchObject({
      code: 'unit_unavailable',
    });
    const weak = async () => toCombatRanksSide(autoFormationRanks({ archer: 5 }, 'plain'), {});
    await resolveExpedition(db, kA, 'phalanx_tomb', 0, clock, weak);
    expect((await getMap()).expedition).toMatchObject({ revision: 1, charges: 2, unlockedRelics: [] });

    const win = () => resolveExpedition(db, kA, 'phalanx_tomb', 1, clock, strongRoster);
    const tries = await Promise.allSettled([win(), win()]);
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1);
    const state = (await getMap()).expedition;
    expect(state).toMatchObject({
      charges: 1,
      revision: 2,
      unlockedRelics: ['iron_tether'],
      clearedRuins: ['phalanx_tomb'],
      trapCharges: { quicksand_sigil: 1 },
    });
    expect((await getMap(B)).expedition).toMatchObject({ charges: 2, unlockedRelics: [] });
    expect(
      (await post('expedition', { revision: 2, action: { kind: 'equip', relic: 'iron_tether' } })).statusCode,
    ).toBe(409);
    expect(await db.query("select id from battles where kind = 'training'")).toHaveLength(2);
    if (!state) throw new Error('no state');
    expect(computeExpeditionCharges(state.charges, state.updatedAtMs, clock + 12 * HOUR).charges).toBe(2);
  });

  it('freezes the dispatched relic, places & consumes the defence trap once and serves the same v15 log to both players', async () => {
    await setup();
    clock += 7 * 24 * HOUR;
    await run();
    await ownTargetForB(false);
    await setGarrison(home, { shieldbearer: 40, archer: 40 });
    await setGarrison(target, { halberdier: 50, shieldbearer: 30 });
    const trap = { id: 'quicksand_sigil' as const, x: 200, y: 245 };
    const equip = (who: string, relic: string, revision = 0) =>
      post('expedition', { revision, action: { kind: 'equip', relic } }, who);
    expect((await equip(A, 'iron_tether')).statusCode).toBe(409);
    for (const [kid, unlockedRelics, trapCharges] of [
      [kA, ['iron_tether', 'ember_banner'], {}],
      [kB, ['mirage_veil'], { quicksand_sigil: 1 }],
    ] as const) {
      await db.query('update kingdoms set expedition = $2::jsonb where id = $1', [
        kid,
        JSON.stringify({ ...newExpedition(T0), unlockedRelics, trapCharges }),
      ]);
    }
    const concurrent = await Promise.all([equip(A, 'iron_tether'), equip(A, 'iron_tether')]);
    expect(concurrent.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await getMap(A)).expedition?.selectedRelic).toBe('iron_tether');
    expect((await getMap(B)).expedition?.selectedRelic).toBeNull();
    expect((await equip(B, 'mirage_veil')).statusCode).toBe(200);
    // Place trap via the real expedition command
    expect(
      (await post('expedition', { revision: 1, action: { kind: 'place_trap', regionId: target, trap } }, B))
        .statusCode,
    ).toBe(200);
    expect((await getMap(B)).expedition?.trapCharges.quicksand_sigil).toBe(0);

    const army = await attack({ shieldbearer: 40, archer: 40 }, 'raid');
    expect((await equip(A, 'ember_banner', 1)).statusCode).toBe(200);
    clock = army.arrivesAt;
    await run();
    await run();
    const rows = await db.query<{ id: string; sim_version: number; log: unknown }>(
      "select id, sim_version, log from battles where kind = 'march'",
    );
    expect(rows).toHaveLength(1);
    const [stored] = rows;
    if (!stored) throw new Error('missing battle');
    expect(stored).toMatchObject({
      sim_version: 15,
      log: {
        sim_version: 15,
        loadout: { attackerRelic: 'iron_tether', defenderRelic: 'mirage_veil', defenderTrap: trap },
      },
    });
    expect(await db.query('select defence_trap from regions where id = $1', [target])).toEqual([
      { defence_trap: null },
    ]);
    for (const who of [A, B]) {
      const replay = await app.inject({ method: 'GET', url: `/battles/${stored.id}`, headers: as(who) });
      expect(replay.statusCode).toBe(200);
      expect(replay.json().battle.log).toEqual(stored.log);
    }
  });

  it('neutral land gets active unit ids only, 35..90 soldiers per region', async () => {
    await setup();
    const rows = await db.query<{ unit_type: string; n: number }>(
      `select g.unit_type, sum(g.count)::int as n from garrisons g join regions r on r.id = g.region_id
       where r.owner_kingdom_id is null group by g.unit_type, g.region_id`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(V6_UNITS as readonly string[]).toContain(r.unit_type);
    const [big] = await db.query<{ n: number }>(
      `select max(t)::int as n from (select sum(count) as t from garrisons group by region_id) x`,
    );
    expect(big?.n).toBeLessThanOrEqual(90);
    expect(big?.n).toBeGreaterThanOrEqual(35);
  });

  it('cavalry is one of the seven active types: an army with cavalry may march', async () => {
    await setup();
    await setGarrison(home, { cavalry: 20, shieldbearer: 30 });
    const r = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { cavalry: 20, shieldbearer: 30 },
      goal: 'occupy',
    });
    expect(r.statusCode).toBe(200);
  });

  it('attacker wins: sim_version 15, seed + ranks log stored, region occupied, survivors garrison, protected 1 h', async () => {
    await setup();
    await setGarrison(home, { swordsman: 100 });
    await setGarrison(target, { archer: 15 });
    const army = await attack({ swordsman: 100 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.sim_version).toBe(15);
    expect(b?.seed).toBe(SEED);
    expect(b?.result).toBe('attacker');
    expect(b?.log.sim_version).toBe(15);
    expect(await owner()).toBe(kA);
    const left = await regionTroops(db, target);
    expect(total(left)).toBeGreaterThan(0);
    expect(left.archer ?? 0).toBe(0);
    const [r] = await db.query<{ protected_until: Date }>(
      'select protected_until from regions where id = $1',
      [target],
    );
    expect(r?.protected_until.getTime()).toBe(clock + HOUR);
    expect(total(await armyUnits(db, army.armyId))).toBe(0);
  });

  it('is deterministic: the stored log is exactly the sim re-run on the same input and seed', async () => {
    await setup();
    await setGarrison(home, { swordsman: 50, archer: 30 });
    await setGarrison(target, { halberdier: 40, shieldbearer: 30 });
    const army = await attack({ swordsman: 50, archer: 30 });
    const [{ terrain }] = (await db.query<{ terrain: string }>('select terrain from regions where id = $1', [
      target,
    ])) as [{ terrain: string }];
    const battleTerrain = v6BattleTerrain(terrain);
    const defence = await resolveRegionDefenceV6(db, target);
    const atk = await resolveArmyAttackV6(db, army.armyId, kA, battleTerrain);
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    const again = simulateCombatRanks({
      attacker: atk.squads,
      defender: defence.squads,
      terrain: battleTerrain,
      seed: SEED,
      defenderFortLevel: defence.fortLevel,
    });
    expect(JSON.parse(JSON.stringify(again.log))).toEqual(b?.log);
    expect(b?.result).toBe(again.result.winner);
  });

  it('defender wins: survivors and reserve stay, reserve refills up to 100, army walks home', async () => {
    await setup();
    await ownTargetForB(false);
    await setGarrison(home, { archer: 20 });
    await setGarrison(target, { shieldbearer: 100, swordsman: 50 });
    const army = await attack({ archer: 20 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.result).toBe('defender');
    expect(await owner()).toBe(kB);
    const troops = await regionTroops(db, target);
    expect(total(troops)).toBeGreaterThanOrEqual(50);
    const defence = await resolveRegionDefenceV6(db, target);
    const defenceCount = defence.squads.reduce((s, sq) => s + sq.count, 0);
    expect(defenceCount).toBe(Math.min(100, total(troops)));
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    expect(['returning', 'done']).toContain(a?.status);
    const [r] = await db.query<{ protected_until: Date }>(
      'select protected_until from regions where id = $1',
      [target],
    );
    expect(r?.protected_until.getTime()).toBe(clock + HOUR);
  });

  it('attacker wins a player region: survivors + reserve retreat to nearest connected own region with room under 150', async () => {
    await setup();
    const next = await ownTargetForB(true);
    await setGarrison(home, { cavalry: 60, swordsman: 40 });
    await setGarrison(target, { archer: 120 });
    const army = await attack({ cavalry: 60, swordsman: 40 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.result).toBe('attacker');
    expect(await owner()).toBe(kA);
    const [fled] = await db.query<{ n: number }>(
      `select coalesce(sum(g.count), 0)::int as n from garrisons g join regions r on r.id = g.region_id where r.owner_kingdom_id = $1`,
      [kB],
    );
    expect(next).toBeTruthy();
    expect(fled?.n).toBeGreaterThan(0);
    expect(fled?.n).toBeLessThanOrEqual(150 * 2);
    expect(total(await regionTroops(db, target))).toBeGreaterThan(0);
    expect(await owner(target)).toBe(kA);
  });

  it('the reserve is lost when no connected own region exists', async () => {
    await setup();
    await ownTargetForB(false);
    await db.query('update regions set owner_kingdom_id = null where owner_kingdom_id = $1 and id <> $2', [
      kB,
      target,
    ]);
    await setGarrison(home, { cavalry: 60, swordsman: 40 });
    await setGarrison(target, { archer: 120 });
    const army = await attack({ cavalry: 60, swordsman: 40 });
    clock = army.arrivesAt;
    await run();
    expect((await battles())[0]?.result).toBe('attacker');
    const [ef] = await db.query<{ effect: { retreated?: number; lostInRetreat?: number } }>(
      "select effect from battles where kind = 'march'",
    );
    expect(ef?.effect.retreated).toBe(0);
    expect(ef?.effect.lostInRetreat).toBeGreaterThan(0);
    const [bTroops] = await db.query<{ n: number }>(
      `select coalesce(sum(g.count), 0)::int as n from garrisons g join regions r on r.id = g.region_id where r.owner_kingdom_id = $1`,
      [kB],
    );
    expect(bTroops?.n).toBe(0);
  });

  it('protection: an army arriving inside the hour waits, then fights when it ends', async () => {
    await setup();
    await setGarrison(home, { swordsman: 100 });
    await setGarrison(target, { archer: 15 });
    const army = await attack({ swordsman: 100 });
    const until = army.arrivesAt + 2 * HOUR;
    await db.query('update regions set protected_until = $2 where id = $1', [
      target,
      new Date(until).toISOString(),
    ]);
    clock = army.arrivesAt;
    await run();
    expect(await battles()).toHaveLength(0);
    expect(await owner()).toBeNull();
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    expect(a?.status).toBe('marching');
    clock = until + 12 * HOUR;
    await run();
    expect(await battles()).toHaveLength(1);
    expect(await owner()).toBe(kA);
  });

  it('return cap: a returning army fills a full non-capital barracks only to 150, overflowing to neighbours or the capital', async () => {
    await setup();
    await ownTargetForB(false);
    await setGarrison(home, { archer: 20 });
    await setGarrison(target, { shieldbearer: 100 });
    const army = await attack({ archer: 20 });
    await setGarrison(home, { swordsman: 150 });
    clock = army.arrivesAt;
    await run();
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    if (a?.status === 'returning') {
      const [ret] = await db.query<{ arrives_at: Date }>('select arrives_at from armies where id = $1', [
        army.armyId,
      ]);
      clock = (ret?.arrives_at.getTime() ?? clock) + 1;
      await run();
    }
    const [capRow] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kA],
    );
    const nonCap = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id <> $2',
      [kA, capRow?.capital_region_id],
    );
    for (const r of nonCap) {
      expect(total(await regionTroops(db, r.id))).toBeLessThanOrEqual(150);
    }
    const [standing] = await db.query<{ n: number }>(
      `select coalesce(sum(u.count), 0)::int as n from armies a join army_units u on u.army_id = a.id
       where a.kingdom_id = $1 and a.status = 'standing'`,
      [kA],
    );
    expect(standing?.n).toBe(0);
  });
});

describe('Tactical Ranks preview (read-only)', () => {
  it('returns a win rate over at most 20 seeds and changes nothing, and is rate-limited', async () => {
    await setup();
    await setGarrison(home, { swordsman: 60, archer: 40 });
    const counts = async () =>
      (
        await db.query<{ b: number; e: number; g: number; s: number }>(
          `select (select count(*) from battles)::int b, (select count(*) from scheduled_events)::int e,
                  (select coalesce(sum(count), 0) from garrisons)::int g, (select count(*) from armies)::int s`,
        )
      )[0];
    const before = await counts();
    const r = await post('preview-v6', {
      mine: { regionId: home },
      against: { comp: { shieldbearer: 50, archer: 50 } },
      terrain: 'forest',
      seeds: 500,
    });
    expect(r.statusCode).toBe(200);
    const p = r.json().preview;
    expect(p.games).toBe(20);
    expect(p.winPct).toBeGreaterThanOrEqual(0);
    expect(p.winPct).toBeLessThanOrEqual(100);
    expect(p.terrain).toBe('forest');
    expect(p.enemyEstimated).toBe(false);
    expect(await counts()).toEqual(before);

    const draft = [
      { unit: 'shieldbearer', count: 20, rows: 4, x: 160, y: 340 },
      { unit: 'archer', count: 15, rows: 3, x: 240, y: 450 },
    ];
    const inline = await post('preview-v6', {
      mine: { squads: draft },
      against: { comp: { archer: 20 } },
      seeds: 3,
    });
    expect(inline.statusCode).toBe(200);
    expect(inline.json().preview.games).toBe(3);
    expect(inline.json().preview.mine).toEqual({ shieldbearer: 20, archer: 15 });
    expect(
      (
        await post('preview-v6', {
          mine: { squads: [{ unit: 'archer', count: 10, rows: 2, x: 200, y: 100 }] },
          against: { comp: { archer: 10 } },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await post('preview-v6', { mine: { squads: [] }, against: { comp: { archer: 10 } } })).statusCode,
    ).toBe(400);
    expect(await counts()).toEqual(before);
    expect(
      (await post('preview-v6', { mine: { regionId: kB }, against: { comp: { archer: 10 } } })).statusCode,
    ).toBe(403);
    expect(
      (await post('preview-v6', { mine: { regionId: home }, against: { comp: { archer: 101 } } })).statusCode,
    ).toBe(400);
    let limited = 0;
    for (let i = 0; i < 8; i++)
      if (
        (await post('preview-v6', { mine: { regionId: home }, against: { comp: { archer: 10 } }, seeds: 1 }))
          .statusCode === 429
      )
        limited++;
    expect(limited).toBeGreaterThan(0);
  });
});
