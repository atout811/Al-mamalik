/** Buffs, paid traps and preparations (2026-12-23) through the real API and event handlers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  BATTLE_KIT,
  eraOpenings,
  newExpedition,
  type CombatRanksLog,
  type RegionFormationViewRanks,
  type RegionKit,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { createShare, getShared } from './services/share.ts';
import { resolveExpedition } from './services/expeditions.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const as = (who: string) => ({ authorization: `Bearer user:${who}` });
const TRENCH = { id: 'fire_trench', x: 200, y: 250 } as const;

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
let home = '';
let target = '';

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const gold = async (kingdom: string) =>
  Number(
    (await db.query<{ g: number }>('select gold_amount as g from kingdoms where id = $1', [kingdom]))[0]?.g,
  );
const setGold = (kingdom: string, n: number) =>
  db.query(
    'update kingdoms set gold_amount = $2, gold_rate_per_hour = 0, gold_cap = 5000, resources_updated_at = $3 where id = $1',
    [kingdom, n, new Date(clock).toISOString()],
  );
const setProgress = (kingdom: string, more: object) =>
  db.query('update kingdoms set expedition = $2::jsonb where id = $1', [
    kingdom,
    JSON.stringify({ ...newExpedition(T0), ...more }),
  ]);
const defend = async (kit: RegionKit, who = B, regionId = target) =>
  post(
    'expedition',
    {
      revision: (await getMap(who)).expedition?.revision,
      action: { kind: 'defence_kit', regionId, kit },
    },
    who,
  );
const stored = async (regionId = target) =>
  (
    await db.query<{ k: RegionKit | null }>('select defence_kit as k from regions where id = $1', [regionId])
  )[0]?.k;
const setGarrison = async (regionId: string, units: Record<string, number>) => {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
};
const attack = (units: Record<string, number>, kit?: object, goal = 'raid') =>
  post('armies', {
    fromRegionId: home,
    targetRegionId: target,
    units,
    goal,
    ...(goal === 'raid' ? { raidAction: 'loot' } : {}),
    ...(kit ? { kit } : {}),
  });
const fightNow = async (units: Record<string, number>, kit?: object, goal = 'raid') => {
  const r = await attack(units, kit, goal);
  expect(r.statusCode).toBe(200);
  clock = (r.json().army as { arrivesAt: number }).arrivesAt;
  await processDueEvents(db, clock, {});
  const [b] = await db.query<{ id: string; log: CombatRanksLog }>(
    "select id, log from battles where kind = 'march' order by fought_at desc limit 1",
  );
  if (!b) throw new Error('no battle');
  return b;
};
const replayLog = async (battleId: string, who: string) =>
  (await app.inject({ method: 'GET', url: `/battles/${battleId}`, headers: as(who) })).json().battle
    .log as CombatRanksLog;

beforeEach(async () => {
  clock = T0;
  setBattleSeedSource(() => 'kit-seed');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => clock,
    mapSeed: () => 'test-v6-arrival',
    eras: true,
    battleKit: true,
  });
  for (const who of [A, B, C]) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: `ل${who[7]}` } });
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
  kA = (await getMap(A)).myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neighbour');
  home = pair.mine;
  target = pair.other;
  await db.query("update regions set owner_kingdom_id = $1, terrain = 'plains' where id = $2", [kB, target]);
  await setGold(kA, 1000);
  await setGold(kB, 1000);
});
afterEach(async () => {
  setBattleSeedSource(null);
  await app.close();
  await db.close();
});
/** Past the land era, so players may attack each other. */
const war = async () => {
  clock = (await getMap()).season.eraPlan?.warAt ?? clock;
  await setGold(kA, 1000);
  await setGold(kB, 1000);
};

describe('battle kit in a season', () => {
  it('is open from the first day, and nothing opens on the old relic day', async () => {
    const { season } = await getMap();
    expect(season.battleKit).toBe(true);
    if (!season.eraPlan) throw new Error('no plan');
    expect(eraOpenings(season.eraPlan).map((o) => o.kind)).toEqual(['war', 'castle']);
    const rows = await db.query("select id from scheduled_events where type = 'era_opens'");
    expect(rows).toHaveLength(2);
    expect((await defend({ buff: 'mirror_shield', trap: TRENCH })).statusCode).toBe(200);
    // The relic commands of older seasons are closed here.
    expect(
      (await post('expedition', { revision: 0, action: { kind: 'equip', relic: null } })).statusCode,
    ).toBe(409);
  });

  it('charges a trap once, moves it for free, charges another kind, and refuses what is not allowed', async () => {
    const price = BATTLE_KIT.traps.fire_trench.gold;
    expect((await defend({ buff: 'mirror_shield', trap: TRENCH })).statusCode).toBe(200);
    expect(await gold(kB)).toBeCloseTo(1000 - price, 3);
    expect((await defend({ buff: 'mirror_shield', trap: { ...TRENCH, x: 120 } })).statusCode).toBe(200);
    expect(await gold(kB)).toBeCloseTo(1000 - price, 3);
    expect(
      (await defend({ buff: 'mirror_shield', trap: { id: 'sand_pit', x: 200, y: 250 } })).statusCode,
    ).toBe(200);
    expect(await gold(kB)).toBeCloseTo(1000 - 2 * price, 3);
    // Every buff is open to everyone.
    expect((await defend({ buff: 'steadfast', trap: { id: 'sand_pit', x: 200, y: 250 } })).statusCode).toBe(
      200,
    );
    expect(await gold(kB)).toBeCloseTo(1000 - 2 * price, 3);
    // Half outside the field, someone else's land, no gold.
    expect((await defend({ buff: 'mirror_shield', trap: { ...TRENCH, x: 20 } })).statusCode).toBe(409);
    expect((await defend({ buff: 'mirror_shield', trap: null }, A)).statusCode).toBe(403);
    await setGold(kB, 10);
    expect((await defend({ buff: 'mirror_shield', trap: TRENCH })).json().error).toBe('not_enough_resources');
    expect((await stored())?.trap?.id).toBe('sand_pit');
  });

  it('a double send pays once', async () => {
    const body = {
      revision: 0,
      action: { kind: 'defence_kit', regionId: target, kit: { buff: 'mirror_shield', trap: TRENCH } },
    };
    const both = await Promise.all([post('expedition', body, B), post('expedition', body, B)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await gold(kB)).toBeCloseTo(1000 - BATTLE_KIT.traps.fire_trench.gold, 3);
  });

  it('a free one from the ruins goes before gold', async () => {
    await setProgress(kB, { freeKits: 1 });
    expect((await defend({ buff: 'mirror_shield', trap: TRENCH })).statusCode).toBe(200);
    expect(await gold(kB)).toBeCloseTo(1000, 3);
    expect((await getMap(B)).expedition?.freeKits).toBe(0);
  });

  it('nobody but the owner sees the trap, the buffs or the preparation', async () => {
    await defend({ buff: 'mirror_shield', trap: TRENCH });
    await war();
    await setGarrison(home, { shieldbearer: 40, halberdier: 40 });
    await setGarrison(target, { archer: 30 });
    expect((await attack({ shieldbearer: 40 }, { buff: 'victory_call', prep: 'war_drums' })).statusCode).toBe(
      200,
    );
    expect((await getMap(A)).armies.find((a) => a.mine)?.kit).toEqual({
      buff: 'victory_call',
      prep: 'war_drums',
    });
    for (const [who, words] of [
      [A, ['fire_trench', 'mirror_shield']],
      [B, ['war_drums', 'victory_call', 'march_kit']],
      [C, ['fire_trench', 'mirror_shield', 'war_drums', 'victory_call']],
    ] as const) {
      const text = JSON.stringify(await getMap(who));
      for (const w of words) expect(text).not.toContain(w);
    }
    const mine = await app.inject({
      method: 'GET',
      url: `/rooms/${roomId}/regions/${target}/formation`,
      headers: as(B),
    });
    expect((mine.json().formation as RegionFormationViewRanks).kit?.trap).toEqual(TRENCH);
    const spy = await app.inject({
      method: 'GET',
      url: `/rooms/${roomId}/regions/${target}/formation`,
      headers: as(A),
    });
    expect(spy.statusCode).toBe(403);
  });

  it('the army takes its buff and paid preparation, and a trap somebody steps on is spent', async () => {
    await defend({ buff: 'mirror_shield', trap: TRENCH });
    await war();
    await setGarrison(home, { shieldbearer: 50, swordsman: 50 });
    await setGarrison(target, { archer: 40, halberdier: 40 });
    const b = await fightNow(
      { shieldbearer: 50, swordsman: 50 },
      { buff: 'victory_call', prep: 'trap_guard' },
    );
    expect(b.log.kit).toEqual({
      attackerBuff: 'victory_call',
      attackerPrep: 'trap_guard',
      defenderBuff: 'mirror_shield',
      trap: TRENCH,
    });
    expect(b.log.events.some((e) => e.kind === 'kittrap')).toBe(true);
    expect((await stored())?.trap ?? null).toBeNull();
    expect((await stored())?.buff).toBe('mirror_shield');
    expect((await replayLog(b.id, A)).kit?.trap?.id).toBe('fire_trench');
  });

  it('a trap nobody touched stays, unseen in the attacker replay and in the share link', async () => {
    const stakes = { id: 'wood_stakes', x: 200, y: 250 } as const;
    await defend({ buff: 'mirror_shield', trap: stakes });
    await war();
    await setGarrison(home, { shieldbearer: 20 });
    await setGarrison(target, { halberdier: 60 });
    await setGold(kA, 500);
    // No kit sent, as from an older client: the first buff and no preparation, for free.
    const before = await gold(kA);
    const b = await fightNow({ shieldbearer: 20 });
    expect(await gold(kA)).toBeGreaterThanOrEqual(before);
    expect(b.log.kit?.attackerBuff).toBe('victory_call');
    expect((await stored())?.trap).toEqual(stakes);
    expect((await replayLog(b.id, B)).kit?.trap).toEqual(stakes);
    expect((await replayLog(b.id, A)).kit?.trap).toBeUndefined();
    const shared = await getShared(db, await createShare(db, A, b.id));
    expect((shared.log as CombatRanksLog).kit?.trap).toBeUndefined();
  });

  it('lost land keeps nothing of its old owner', async () => {
    const stakes = { id: 'wood_stakes', x: 200, y: 250 } as const;
    await defend({ buff: 'mirror_shield', trap: stakes });
    await war();
    await setGarrison(home, { swordsman: 100 });
    await setGarrison(target, { archer: 10 });
    await fightNow({ swordsman: 100 }, { buff: 'victory_call', prep: null }, 'occupy');
    const [r] = await db.query<{ owner_kingdom_id: string; defence_kit: unknown }>(
      'select owner_kingdom_id, defence_kit from regions where id = $1',
      [target],
    );
    expect(r).toEqual({ owner_kingdom_id: kA, defence_kit: null });
  });

  it('refuses an army with a preparation it cannot pay, and sends nobody', async () => {
    await war();
    await setGarrison(home, { shieldbearer: 50 });
    await setGold(kA, 10);
    const poor = await attack({ shieldbearer: 50 }, { buff: 'victory_call', prep: 'war_drums' });
    expect(poor.json().error).toBe('not_enough_resources');
    expect((await getMap()).armies.filter((a) => a.mine && a.status === 'marching')).toHaveLength(0);
    expect((await attack({ shieldbearer: 50 }, { buff: 'sandstorm', prep: null })).statusCode).toBe(200);
  });

  it('a ruin pays a free one on every win', async () => {
    const win = async () =>
      resolveExpedition(db, kA, 'phalanx_tomb', (await getMap()).expedition?.revision ?? 0, clock, async () =>
        [100, 200, 300].map((x) => ({
          unit: 'shieldbearer' as const,
          level: 3,
          count: 100,
          rows: 10,
          x,
          y: 420,
          angle: 0,
        })),
      );
    await win();
    expect((await getMap()).expedition).toMatchObject({
      freeKits: 1,
      unlockedRelics: [],
      trapCharges: {},
    });
    await win();
    expect((await getMap()).expedition).toMatchObject({ freeKits: 2 });
  });
});
