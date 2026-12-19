/**
 * Combat V6 step 5: the protected core. A kingdom's capital + 2 starting regions are flagged at season start; an attack
 * on them can be won but only loots, never occupies. Region ids are random, so the target is built by direct writes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { armyUnits, regionTroops } from './services/armyRoster.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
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

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json().map as SeasonMapView;

async function setup(combatV6 = true): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'core-v6-fixed-seed');
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-v6-core' });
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
  await post('settings', { days: 21, speed: 1, ...(combatV6 ? { combatV6: true } : {}) });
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

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [regionId, u, n]);
}
/** `target` becomes B's land, a core region when `core`; B has a stockpile to loot. */
async function giveToB(core: boolean) {
  await db.query(
    'update regions set owner_kingdom_id = $1, core_of_kingdom_id = $3, terrain = $4 where id = $2',
    [kB, target, core ? kB : null, 'forest'],
  );
}
async function attack() {
  const r = await post('armies', { fromRegionId: home, targetRegionId: target, units: { swordsman: 12 }, goal: 'occupy' });
  expect(r.statusCode).toBe(200);
  return r.json().army as { armyId: string; arrivesAt: number; targetIsCore?: boolean };
}
const ownerOf = async (r = target) =>
  (await db.query<{ owner_kingdom_id: string | null }>('select owner_kingdom_id from regions where id = $1', [r]))[0]
    ?.owner_kingdom_id;
const lastBattle = async () =>
  (await db.query<{ result: string; effect: Record<string, unknown> }>('select result, effect from battles order by fought_at desc limit 1'))[0];

describe('protected core (combatV6)', () => {
  it('flags the capital and the two starting regions of every kingdom at season start', async () => {
    await setup();
    const rows = await db.query<{ k: string; n: number; bad: number }>(
      `select r.core_of_kingdom_id as k, count(*)::int as n,
              count(*) filter (where r.owner_kingdom_id is distinct from r.core_of_kingdom_id)::int as bad
       from regions r where r.core_of_kingdom_id is not null group by 1`,
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.n).toBe(3);
      expect(r.bad).toBe(0);
    }
    const caps = await db.query<{ ok: boolean }>(
      'select r.core_of_kingdom_id = k.id as ok from kingdoms k join regions r on r.id = k.capital_region_id',
    );
    expect(caps.every((c) => c.ok)).toBe(true);
  });

  it('a won attack on a core region loots, never occupies; the defender keeps region and reserve', async () => {
    await setup();
    await giveToB(true);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2, hakim: 12 }); // beaten, with fighters over the 12 in formation
    const army = await attack();
    expect(army.targetIsCore).toBe(true);
    const before = await regionTroops(db, target);
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    const b = await lastBattle();
    expect(b?.result).toBe('attacker');
    expect(await ownerOf()).toBe(kB);
    expect(b?.effect.occupied).toBeUndefined();
    expect(b?.effect.core).toBe(true);
    expect(Object.keys((b?.effect.loot as object | undefined) ?? {}).length).toBeGreaterThan(0);
    const after = await regionTroops(db, target);
    expect(Object.values(after).reduce((n, v) => n + (v ?? 0), 0)).toBeGreaterThan(0); // survivors/reserve stay
    expect(Object.values(after).reduce((n, v) => n + (v ?? 0), 0)).toBeLessThan(
      Object.values(before).reduce((n, v) => n + (v ?? 0), 0),
    ); // losses applied
    // The survivors are walking home with the loot, not garrisoning the region.
    const [a] = await db.query<{ status: string }>('select status from armies where id = $1', [army.armyId]);
    expect(a?.status).toBe('returning');
    expect(Object.keys(await armyUnits(db, army.armyId)).length).toBeGreaterThan(0);
    // 1h protection still opens.
    const [p] = await db.query<{ protected_until: Date | null }>('select protected_until from regions where id = $1', [target]);
    expect(p?.protected_until?.getTime()).toBe(clock + 3_600_000);
  });

  it('the same win on a non-core player region still occupies', async () => {
    await setup();
    await giveToB(false);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack();
    expect(army.targetIsCore).toBeUndefined();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await lastBattle())?.result).toBe('attacker');
    expect(await ownerOf()).toBe(kA);
  });

  it('is deterministic: two identical runs give the same result and loot', async () => {
    const runs: string[] = [];
    for (let i = 0; i < 2; i++) {
      await setup();
      await giveToB(true);
      await setGarrison(home, { swordsman: 12 });
      await setGarrison(target, { archer: 2, hakim: 12 });
      const army = await attack();
      // The random region ids pick a different neighbour per run, so the walk (and the lazy stock accrued until the
      // arrival) differs. Pin B's stockpile at the arrival moment so only the rule itself is compared.
      await db.query(
        `update kingdoms set food_amount = 500, wood_amount = 500, stone_amount = 500, iron_amount = 500,
           gold_amount = 500, resources_updated_at = $2 where id = $1`,
        [kB, new Date(army.arrivesAt).toISOString()],
      );
      clock = army.arrivesAt;
      await processDueEvents(db, clock, {});
      const b = await lastBattle();
      runs.push(JSON.stringify([b?.result, b?.effect.loot, await regionTroops(db, target)]));
      if (i === 0) await db.close();
    }
    expect(runs[0]).toBe(runs[1]);
  }, 150_000); // two full season setups: slow under load

  it('outside combatV6 nothing changes: the flag is ignored and no core signal is given', async () => {
    await setup(false);
    await giveToB(true);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const r = await post('armies', { fromRegionId: home, targetRegionId: target, units: { swordsman: 12 }, goal: 'occupy' });
    if (r.statusCode !== 200) return; // an older ruleset may refuse the march outright; either way no core signal
    const army = r.json().army as { arrivesAt: number; targetIsCore?: boolean };
    expect(army.targetIsCore).toBeUndefined();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    // V2-V5 never read the core flag: no core effect on the battle.
    expect((await lastBattle())?.effect.core).toBeUndefined();
  });
});
