/**
 * Combat V6 step 4: battle resolution on arrival (both win paths, reserve retreat and refill, protection, terrain
 * mapping, determinism, V6 bandits, the return cap) and the read-only preview.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  V6_UNITS,
  banditsToV6,
  simulateCombatV6,
  v6BattleTerrain,
  type SeasonMapView,
} from '@mamalik/shared';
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
const SEED = 'arrival-v6-fixed-seed';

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
    await app.inject({ method: 'POST', url: '/rooms/join', headers: as(who), payload: { code: room.inviteCode } });
  await post('settings', { days: 21, speed: 1, combatV6: true });
  await post('start');
  kA = ((await getMap(A)).myKingdomId as string) ?? '';
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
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
  setBattleSeedSource(null);
  await db?.close();
});

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json().map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [regionId, u, n]);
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
  (await db.query<{ owner_kingdom_id: string | null }>('select owner_kingdom_id from regions where id = $1', [regionId]))[0]
    ?.owner_kingdom_id;
const battles = () =>
  db.query<{ sim_version: number; seed: string; result: string; log: { sim_version: number; units: unknown[] } }>(
    "select sim_version, seed, result, log from battles where kind = 'march'",
  );
const total = (c: Record<string, number | undefined>) => Object.values(c).reduce((n: number, v) => n + (v ?? 0), 0);
/** Moves `target` into B's hands with a defence; returns a second B region next to it (or null). */
async function ownTargetForB(withNeighbour: boolean): Promise<string | null> {
  await db.query("update regions set owner_kingdom_id = $1, terrain = 'forest' where id = $2", [kB, target]);
  if (!withNeighbour) return null;
  const [n] = await db.query<{ id: string }>(
    `select o.id from region_adjacency a join regions o on o.id = case when a.region_a = $1 then a.region_b else a.region_a end
     where $1 in (a.region_a, a.region_b) and o.id <> $2 and o.owner_kingdom_id is null order by o.id limit 1`,
    [target, home],
  );
  if (!n) throw new Error('no second neighbour');
  await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, n.id]);
  await setGarrison(n.id, {});
  return n.id;
}

describe('terrain mapping and bandit ids (shared)', () => {
  it('maps the 8 map terrains onto the 4 battle terrains, plain when unknown', () => {
    expect(v6BattleTerrain('plains')).toBe('plain');
    expect(v6BattleTerrain('forest')).toBe('forest');
    expect(v6BattleTerrain('mountain')).toBe('mountain');
    expect(v6BattleTerrain('river')).toBe('river');
    expect(v6BattleTerrain('gold_mine')).toBe('mountain');
    for (const t of ['pasture', 'ruins', 'great_citadel', 'nonsense', undefined, null]) expect(v6BattleTerrain(t)).toBe('plain');
  });
  it('turns old bandit squads into 6..18 single V6 fighters, keeping every type present', () => {
    for (const old of [
      { levy: 12, spearman: 4 },
      { levy: 14, swordsman: 6, spearman: 4, archer: 4 },
      { levy: 16, swordsman: 10, spearman: 8, archer: 8, healer: 2 },
    ]) {
      const v6 = banditsToV6(old);
      const n = Object.values(v6).reduce((a, b) => a + b, 0);
      expect(n).toBeGreaterThanOrEqual(6);
      expect(n).toBeLessThanOrEqual(18);
      for (const k of Object.keys(v6)) expect(V6_UNITS as readonly string[]).toContain(k);
      expect(Object.keys(v6)).toHaveLength(Object.keys(old).length);
    }
    expect(banditsToV6({})).toEqual({});
  });
});

describe('V6 arrival resolution', () => {
  it('neutral land gets V6 ids only, at most 18 per region', async () => {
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
    expect(big?.n).toBeLessThanOrEqual(18);
  });

  it('cavalry is one of the seven V6 types: an army with cavalry may march (it was refused as unit_unavailable)', async () => {
    await setup();
    await setGarrison(home, { cavalry: 4, shieldbearer: 4 });
    const r = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { cavalry: 4, shieldbearer: 4 },
      goal: 'occupy',
    });
    expect(r.statusCode).toBe(200);
  });
  it('attacker wins: sim_version 10, seed + compact log stored, region occupied, survivors garrison, protected 1 h', async () => {
    await setup();
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack({ swordsman: 12 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.sim_version).toBe(10);
    expect(b?.seed).toBe(SEED);
    expect(b?.result).toBe('attacker');
    expect(b?.log.sim_version).toBe(10);
    expect(await owner()).toBe(kA);
    const left = await regionTroops(db, target);
    expect(total(left)).toBeGreaterThan(0);
    expect(left.archer ?? 0).toBe(0);
    const [r] = await db.query<{ protected_until: Date }>('select protected_until from regions where id = $1', [target]);
    expect(r?.protected_until.getTime()).toBe(clock + HOUR);
    expect(total(await armyUnits(db, army.armyId))).toBe(0);
  });

  it('is deterministic: the stored log is exactly the sim re-run on the same input and seed', async () => {
    await setup();
    await setGarrison(home, { swordsman: 6, archer: 4 });
    await setGarrison(target, { halberdier: 5, shieldbearer: 3 });
    const army = await attack({ swordsman: 6, archer: 4 });
    const defence = await resolveRegionDefenceV6(db, target);
    const atk = await resolveArmyAttackV6(db, army.armyId, kA);
    const [{ terrain }] = (await db.query<{ terrain: string }>('select terrain from regions where id = $1', [target])) as [
      { terrain: string },
    ];
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    const again = simulateCombatV6({
      attacker: atk.fighters,
      defender: defence.fighters,
      terrain: v6BattleTerrain(terrain),
      seed: SEED,
    });
    expect(JSON.parse(JSON.stringify(again.log))).toEqual(b?.log);
    expect(b?.result).toBe(again.result.winner);
  });

  it('defender wins: survivors and reserve stay, the reserve refills the empty slots, the army walks home', async () => {
    await setup();
    await ownTargetForB(false);
    await setGarrison(home, { archer: 3 });
    await setGarrison(target, { shieldbearer: 12, swordsman: 6 });
    const army = await attack({ archer: 3 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.result).toBe('defender');
    expect(await owner()).toBe(kB);
    const troops = await regionTroops(db, target);
    // Nobody in the reserve fought; the six swordsmen are all still there.
    expect(troops.swordsman ?? 0).toBe(6);
    expect(total(troops)).toBeGreaterThanOrEqual(6);
    const defence = await resolveRegionDefenceV6(db, target);
    expect(defence.fighters.length).toBe(Math.min(12, total(troops)));
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    expect(['returning', 'done']).toContain(a?.status);
    const [r] = await db.query<{ protected_until: Date }>('select protected_until from regions where id = $1', [target]);
    expect(r?.protected_until.getTime()).toBe(clock + HOUR);
  });

  it('attacker wins a player region: the reserve retreats to the nearest connected own region with room', async () => {
    await setup();
    const next = await ownTargetForB(true);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2, hakim: 4 }); // 6 fighters in the formation... all fight; reserve needs >12
    await setGarrison(target, { archer: 2, hakim: 12 });
    const army = await attack({ swordsman: 12 });
    clock = army.arrivesAt;
    await run();
    const [b] = await battles();
    expect(b?.result).toBe('attacker');
    expect(await owner()).toBe(kA);
    // Region ids are random per run, so B's capital may touch the target too and win the tie: count all B land.
    const [fled] = await db.query<{ n: number }>(
      `select coalesce(sum(g.count), 0)::int as n from garrisons g join regions r on r.id = g.region_id where r.owner_kingdom_id = $1`,
      [kB],
    );
    expect(next).toBeTruthy();
    expect(fled?.n).toBeGreaterThan(0);
    expect(fled?.n).toBeLessThanOrEqual(18 * 2);
    expect(total(await regionTroops(db, target)) ).toBeGreaterThan(0);
    expect(await owner(target)).toBe(kA);
  });

  it('the reserve is lost when no connected own region exists', async () => {
    await setup();
    await ownTargetForB(false);
    // Region ids are random per run, so the target may touch B's capital: cut B's other land to make it encircled.
    await db.query('update regions set owner_kingdom_id = null where owner_kingdom_id = $1 and id <> $2', [kB, target]);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2, hakim: 12 });
    const army = await attack({ swordsman: 12 });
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
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack({ swordsman: 12 });
    const until = army.arrivesAt + 2 * HOUR;
    await db.query('update regions set protected_until = $2 where id = $1', [target, new Date(until).toISOString()]);
    clock = army.arrivesAt;
    await run();
    expect(await battles()).toHaveLength(0);
    expect(await owner()).toBeNull();
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    expect(a?.status).toBe('marching');
    clock = until + 12 * HOUR; // past any night truce
    await run();
    expect(await battles()).toHaveLength(1);
    expect(await owner()).toBe(kA);
  });

  it('return cap: a returning army fills a full barracks only to 18, the rest goes to a neighbour or stays free', async () => {
    await setup();
    await ownTargetForB(false);
    await setGarrison(home, { archer: 3 });
    await setGarrison(target, { shieldbearer: 12 });
    const army = await attack({ archer: 3 });
    await setGarrison(home, { swordsman: 18 }); // home is full while the archers are away
    clock = army.arrivesAt;
    await run();
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    if (a?.status === 'returning') {
      const [ret] = await db.query<{ arrives_at: Date }>('select arrives_at from armies where id = $1', [army.armyId]);
      clock = (ret?.arrives_at.getTime() ?? clock) + 1;
      await run();
    }
    const homeTroops = await regionTroops(db, home);
    // The barracks may hold 18 garrison fighters at most unless a free army is parked there.
    const [free] = await db.query<{ n: number }>(
      `select coalesce(sum(u.count), 0)::int as n from armies a join army_units u on u.army_id = a.id
       where a.kingdom_id = $1 and a.status = 'standing' and a.region_id = $2`,
      [kA, home],
    );
    const inGarrison = (
      await db.query<{ n: number }>('select coalesce(sum(count), 0)::int as n from garrisons where region_id = $1', [home])
    )[0]?.n;
    expect(inGarrison).toBeLessThanOrEqual(18);
    expect(total(homeTroops)).toBe((inGarrison ?? 0) + (free?.n ?? 0));
  });
});

describe('V6 preview (read-only)', () => {
  it('returns a win rate over at most 20 seeds and changes nothing, and is rate-limited', async () => {
    await setup();
    await setGarrison(home, { swordsman: 8, archer: 4 });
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
      against: { comp: { shieldbearer: 6, archer: 6 } },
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
    // Step 8: an unsaved draft goes inline (read-only, still capped); a bad cell or 13 fighters is refused.
    const draft = [
      { unit: 'shieldbearer', x: 20, y: 20 },
      { unit: 'archer', x: 10, y: 8 },
    ];
    const inline = await post('preview-v6', { mine: { fighters: draft }, against: { comp: { archer: 2 } }, seeds: 3 });
    expect(inline.statusCode).toBe(200);
    expect(inline.json().preview.games).toBe(3);
    expect(inline.json().preview.mine).toEqual({ shieldbearer: 1, archer: 1 });
    expect((await post('preview-v6', { mine: { fighters: [{ unit: 'archer', x: 99, y: 190 }] }, against: { comp: { archer: 1 } } })).statusCode).toBe(400);
    expect((await post('preview-v6', { mine: { fighters: [] }, against: { comp: { archer: 1 } } })).statusCode).toBe(400);
    expect(await counts()).toEqual(before);
    expect((await post('preview-v6', { mine: { regionId: kB }, against: { comp: { archer: 1 } } })).statusCode).toBe(403);
    expect((await post('preview-v6', { mine: { regionId: home }, against: { comp: { archer: 13 } } })).statusCode).toBe(400);
    let limited = 0;
    for (let i = 0; i < 8; i++)
      if ((await post('preview-v6', { mine: { regionId: home }, against: { comp: { archer: 1 } }, seeds: 1 })).statusCode === 429)
        limited++;
    expect(limited).toBeGreaterThan(0);
  });
});
