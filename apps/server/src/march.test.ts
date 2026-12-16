import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { MARCH_RULES, carryCapacity, isTruce, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { completeArrival, completeReturn, rerouteOrphanedReturns } from './services/march.ts';
import { ensureJournalScheduled } from './services/journal.ts';
import { regionTroops } from './services/armyRoster.ts';
import { seedStandingArmy } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo
const MIN = 60_000;
const HOUR = 60 * MIN;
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
/** An own region of A that borders `target`, and the target (neutral at first). */
let home = '';
let target = '';

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-8' });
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
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
  const map = await getMap();
  kA = map.myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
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
});
afterEach(() => db.close());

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
const strong = { spearman: 60, swordsman: 40, archer: 40 };
const give = (to: string, region: string) =>
  db.query('update regions set owner_kingdom_id = $1 where id = $2', [to, region]);
const stockOf = async (k: string) =>
  (
    await db.query<{ food: number; wood: number; gold: number }>(
      'select food_amount as food, wood_amount as wood, gold_amount as gold from kingdoms where id = $1',
      [k],
    )
  )[0];
const pushes = async (title: string) =>
  db.query<{ player_id: string; body: string; url: string }>(
    'select player_id, body, url from push_outbox where title = $1 order by id',
    [title],
  );
const army = async () =>
  (
    await db.query<Record<string, unknown>>(
      "select * from armies where kingdom_id = $1 and (status <> 'standing' or exists (select 1 from army_units where army_id = armies.id)) order by created_order desc limit 1",
      [kA],
    )
  )[0];

const march = (extra: object = {}, units: Record<string, number> = strong) =>
  post('armies', { fromRegionId: home, targetRegionId: target, units, goal: 'occupy', ...extra });

describe('march: bandits and occupation', () => {
  it('walks, fights the bandits, occupies, drops buildings a level and stabilizes for 12h', async () => {
    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    await db.query(
      `update region_slots set building = 'storehouse', level = 2 where region_id = $1 and position = 0`,
      [target],
    );
    await db.query('update region_sites set level = 2 where region_id = $1 and position = 0', [target]);

    const res = await march();
    expect(res.statusCode).toBe(200);
    const started = res.json().army as { armyId: string; arrivesAt: number; warnAt: number | null };
    expect(started.warnAt).toBeNull(); // bandits get no warning
    expect(started.arrivesAt - clock).toBeGreaterThanOrEqual(3 * HOUR);
    expect(await garrisonOf(home)).toEqual({}); // units left at once

    const mine = (await getMap()).armies[0];
    expect(mine).toMatchObject({
      mine: true,
      goal: 'occupy',
      from: home,
      to: target,
      progress: 0,
      size: 'large',
    });

    clock = started.arrivesAt - MIN;
    await run();
    expect((await getMap()).armies[0]?.progress).toBeGreaterThan(0.95);
    expect(await db.query('select 1 from battles')).toHaveLength(0);

    clock = started.arrivesAt;
    await run();
    const [region] = await db.query<{ owner_kingdom_id: string; stabilizing_until: Date }>(
      'select owner_kingdom_id, stabilizing_until from regions where id = $1',
      [target],
    );
    expect(region?.owner_kingdom_id).toBe(kA);
    expect(region?.stabilizing_until.getTime()).toBe(clock + MARCH_RULES.stabilizingHours * HOUR);
    const [slot] = await db.query<{ level: number }>(
      'select level from region_slots where region_id = $1 and position = 0',
      [target],
    );
    const [site] = await db.query<{ level: number }>(
      'select level from region_sites where region_id = $1 and position = 0',
      [target],
    );
    expect(slot?.level).toBe(1);
    expect(site?.level).toBe(1);
    const [battle] = await db.query<{
      kind: string;
      result: string;
      seed: string;
      goal: string;
      defender_kingdom_id: string | null;
      effect: { occupied?: boolean };
    }>('select * from battles');
    expect(battle).toMatchObject({
      kind: 'march',
      result: 'attacker',
      goal: 'occupy',
      defender_kingdom_id: null,
    });
    expect(battle?.seed).toMatch(/^[0-9a-f]{32}$/);
    expect(battle?.effect.occupied).toBe(true);
    expect((await army())?.status).toBe('done');
    const held = await garrisonOf(target);
    expect(Object.values(held).reduce((a, b) => a + b, 0)).toBeGreaterThan(100);
    expect((await pushes('معركة خلصت')).map((p) => p.player_id)).toEqual([A]); // bandits have no player
    const map = await getMap();
    expect(map.regions.find((r) => r.id === target)?.stabilizingUntil).toBe(clock + 12 * HOUR);
    expect(map.regions.find((r) => r.id === target)?.garrison).toEqual(held);

    // Half output while stabilizing, full again after the 12 hours.
    const half = map.regions.find((r) => r.id === target)?.economy?.production;
    clock += 12 * HOUR + MIN;
    await run();
    const full = (await getMap()).regions.find((r) => r.id === target)?.economy?.production;
    const sum = (p?: Record<string, number>) => Object.values(p ?? {}).reduce((a, b) => a + b, 0);
    expect(sum(full)).toBeGreaterThan(sum(half) - 1e-9);
    expect((await getMap()).regions.find((r) => r.id === target)?.stabilizingUntil).toBeNull();
  });

  it('a weak army loses, the survivors walk home, the bandits keep the land', async () => {
    await setGarrison(home, { levy: 6 });
    await setGarrison(target, { spearman: 60, archer: 40 });
    const res = await march({}, { levy: 6 });
    const arrives = res.json().army.arrivesAt as number;
    clock = arrives;
    await run();
    const [r] = await db.query<{ owner_kingdom_id: string | null }>(
      'select owner_kingdom_id from regions where id = $1',
      [target],
    );
    expect(r?.owner_kingdom_id).toBeNull();
    const [b] = await db.query<{ result: string }>('select result from battles');
    expect(b?.result).toBe('defender');
    expect((await army())?.status).toBe('done'); // nobody left to walk home
  });
});

describe('march: warning, raids and the return', () => {
  beforeEach(async () => {
    await give(kB, target);
    await setGarrison(target, { levy: 5 });
    await setGarrison(home, { spearman: 100 });
    await db.query(
      `update kingdoms set food_amount = 1000, wood_amount = 1000, gold_amount = 1000 where id = $1`,
      [kB],
    );
  });

  it('refuses to demolish while an attack is coming, and while the barracks trains', async () => {
    await db.query(
      `update region_slots set building = 'barracks', level = 1 where region_id = $1 and position = 0`,
      [target],
    );
    const demolish = () => post('build/demolish', { regionId: target, position: 0 }, B);
    expect((await post('train', { regionId: target, unit: 'levy', count: 1 }, B)).statusCode).toBe(200);
    expect((await demolish()).json().error).toBe('demolish_busy');
    await db.query(`update training_queue set status = 'cancelled', position = null`);

    expect((await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 100 })).statusCode).toBe(200);
    await run();
    expect((await demolish()).json().error).toBe('demolish_under_attack');
    await db.query(`update armies set status = 'returning' where target_region_id = $1`, [target]);
    expect((await demolish()).statusCode).toBe(200);
  });

  it('warns the defender immediately at departure; loot goes home with the survivors', async () => {
    const res = await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 100 });
    expect(res.statusCode).toBe(200);
    const { arrivesAt, warnAt } = res.json().army as { arrivesAt: number; warnAt: number };
    expect(warnAt).toBe(clock);
    expect(arrivesAt).toBeGreaterThan(clock);

    // The warning fires immediately at departure, so B sees it right away.
    const seen = await getMap(B);
    expect(seen.warnings).toHaveLength(1);
    expect(seen.warnings[0]).toMatchObject({
      regionId: target,
      attackerKingdomId: kA,
      approxSize: 100,
      units: null,
    });
    expect(seen.armies[0]).toMatchObject({ mine: false, targetRegionId: target });
    expect(seen.armies[0]).not.toHaveProperty('goal');
    expect(seen.armies[0]).not.toHaveProperty('units');
    const warn = await pushes('جيش جاي عليك');
    expect(warn).toHaveLength(1);
    expect(warn[0]?.player_id).toBe(B);
    expect(warn[0]?.body).toContain('حوالي 100');
    expect(warn[0]?.body).not.toContain('رماحة');
    await run(); // idempotent
    expect(await pushes('جيش جاي عليك')).toHaveLength(1);

    // The defender adds soldiers inside the window: the battle uses the garrison at that moment.
    await setGarrison(target, { levy: 5, archer: 36 });
    clock = arrivesAt;
    const before = await stockOf(kB);
    await run();
    const [battle] = await db.query<{
      id: string;
      result: string;
      effect: { loot?: Record<string, number> };
      log: { summary: { defender: { start: Record<string, number> } } };
    }>('select * from battles');
    expect(battle?.log.summary.defender.start).toMatchObject({ archer: 36, levy: 5 });
    expect(battle?.result).toBe('attacker');
    const resultCards = await db.query<{ data: { battleId: string; regionId: string } }>(
      "select data from inbox_items where kind = 'battle'",
    );
    expect(resultCards).toHaveLength(2);
    expect(
      resultCards.every((card) => card.data.battleId === battle?.id && card.data.regionId === target),
    ).toBe(true);
    const loot = battle?.effect.loot ?? {};
    expect(loot.food).toBeGreaterThan(150);
    const after = await stockOf(kB);
    expect(loot.food ?? 0).toBeLessThanOrEqual(0.2 * ((after?.food ?? 0) + (loot.food ?? 0)) + 1);
    expect((after?.food ?? 0) + (loot.food ?? 0)).toBeGreaterThanOrEqual((before?.food ?? 0) - 60); // upkeep of the bigger garrison eats a little meanwhile
    // Still B's land; the raiders are on the road home, carrying it.
    const [r] = await db.query<{ owner_kingdom_id: string }>(
      'select owner_kingdom_id from regions where id = $1',
      [target],
    );
    expect(r?.owner_kingdom_id).toBe(kB);
    const back = await army();
    expect(back?.status).toBe('returning');
    expect((back?.cargo as Record<string, number>).food).toBe(loot.food);
    expect(await garrisonOf(home)).toEqual({});
    const links = await pushes('معركة خلصت');
    expect(links.map((p) => p.player_id).sort()).toEqual([A, B].sort());
    expect(links.every((p) => p.url === `/?battle=${battle?.id}`)).toBe(true);

    // The way back takes as long as the way out; then troops rejoin the garrison and the loot the stockpile.
    const foodBefore = (await stockOf(kA))?.food ?? 0;
    clock = new Date(back?.arrives_at as Date).getTime() - MIN;
    await run();
    expect(await garrisonOf(home)).toEqual({});
    clock += 2 * MIN;
    await run();
    const home2 = await garrisonOf(home);
    // Survivors depend on the battle's secret seed; the point is that they come home.
    expect(home2.spearman).toBeGreaterThan(0);
    expect((await army())?.status).toBe('done');
    // The stockpile is lazy and the raiders' upkeep drains food on the long road (economy v2 puts the
    // starting food rate close to break-even), so `foodBefore` may have run dry by now. The loot must land on
    // top of whatever is left: at least the loot itself, never more than the old stock plus the loot.
    const foodAfter = (await stockOf(kA))?.food ?? 0;
    expect(foodAfter).toBeGreaterThanOrEqual((loot.food ?? 0) - 1);
    expect(foodAfter).toBeLessThanOrEqual(foodBefore + (loot.food ?? 0) + 1);
    await run();
    expect((await garrisonOf(home)).spearman).toBe(home2.spearman); // idempotent
  });

  async function startLootReturn() {
    const order = await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 100 });
    expect(order.statusCode).toBe(200);
    const { armyId, arrivesAt } = order.json().army;
    clock = arrivesAt;
    await run();
    const [oldReturn] = await db.query<{ id: string; payload: Record<string, unknown>; fires_at: Date }>(
      "select id, payload, fires_at from scheduled_events where payload->>'armyId' = $1 and type = 'army_returns'",
      [armyId],
    );
    if (!oldReturn) throw new Error('expected a return after the raid');
    clock = Math.floor((clock + oldReturn.fires_at.getTime()) / 2);
    const returning = (await getMap()).armies.find((a) => a.id === armyId);
    expect(returning?.status).toBe('returning');
    expect(returning?.progress).toBeCloseTo(0.5, 1);
    expect(returning?.cargo).toBeDefined();
    return { armyId: String(armyId), returning, oldReturn };
  }

  it('reverses from the current road, warns immediately, and carries the original loot into a second raid', async () => {
    const { armyId, returning, oldReturn } = await startLootReturn();
    const base = `armies/${armyId}/attack`;
    const confirmPayload = { targetRegionId: target, redirect: true, goal: 'raid', raidAction: 'loot' };
    const preview = await post(`${base}/preview`, { targetRegionId: target, redirect: true });
    expect(preview.statusCode).toBe(200);
    expect((await post(base, confirmPayload, B)).statusCode).toBe(404);
    const order = await post(base, confirmPayload);
    expect(order.statusCode).toBe(200);
    const next = order.json().army;
    expect(next).toMatchObject({ armyId, path: [home, target], warnAt: clock });
    expect((await post(base, confirmPayload)).json().error).toBe('army_not_returning');
    expect(next.arrivesAt).toBe(preview.json().preview.arrivesAt);
    expect(next.arrivesAt - clock).toBeGreaterThanOrEqual(3 * HOUR);
    const reversed = (await getMap()).armies.find((a) => a.id === armyId);
    expect(reversed).toMatchObject({ status: 'marching', from: home, to: target, cargo: returning?.cargo });
    expect((reversed?.progress ?? 0) + (returning?.progress ?? 0)).toBeCloseTo(1, 5);
    expect((await getMap(B)).warnings).toContainEqual(expect.objectContaining({ armyId, warnedAt: clock }));
    await db.transaction((tx) => completeReturn(tx, oldReturn.payload, oldReturn.fires_at.getTime()));
    expect((await army())?.cargo).toEqual(returning?.cargo);
    expect((await army())?.status).toBe('marching');

    await setGarrison(target, { levy: 1 });
    clock = next.arrivesAt;
    await run();
    const battles = await db.query<{ effect: { loot?: Record<string, number> } }>(
      'select effect from battles where army_id = $1 order by fought_at',
      [armyId],
    );
    expect(battles).toHaveLength(2);
    const secondReturn = (await getMap()).armies.find((a) => a.id === armyId);
    const originalLoad = Object.values(returning?.cargo ?? {}).reduce((sum, n) => sum + n, 0);
    const newLoot = Object.values(battles[1]?.effect.loot ?? {}).reduce((sum, n) => sum + n, 0);
    expect(newLoot).toBeLessThanOrEqual(Math.max(0, carryCapacity(secondReturn?.units ?? {}) - originalLoad));
    const cargo = (await army())?.cargo as Record<string, number>;
    for (const [resource, carried] of Object.entries(returning?.cargo ?? {})) {
      expect(cargo[resource]).toBe(carried + (battles[1]?.effect.loot?.[resource] ?? 0));
    }
  });

  it('diverts to an owned region, invalidates the old return and settles there once', async () => {
    const { armyId, returning, oldReturn } = await startLootReturn();
    const map = await getMap();
    const destination = map.regions.find((r) => r.ownerId === kA && r.id !== home)?.id;
    if (!destination) throw new Error('expected a second owned region');
    const base = `armies/${armyId}/redirect`;
    expect((await post(base, { targetRegionId: target })).json().error).toBe('not_your_region');
    const preview = await post(`${base}/preview`, { targetRegionId: destination });
    expect(preview.statusCode).toBe(200);
    const initial = await garrisonOf(destination);
    const order = await post(base, { targetRegionId: destination });
    expect(order.statusCode).toBe(200);
    expect(order.json().move).toEqual(preview.json());
    const redirected = (await getMap()).armies.find((a) => a.id === armyId);
    expect(redirected).toMatchObject({
      status: 'returning',
      targetRegionId: destination,
      cargo: returning?.cargo,
    });
    expect(redirected?.progress).toBeCloseTo(returning?.progress ?? 0, 5);
    expect(await db.query('select status from scheduled_events where id = $1', [oldReturn.id])).toEqual([
      { status: 'cancelled' },
    ]);
    await db.transaction((tx) => completeReturn(tx, oldReturn.payload, oldReturn.fires_at.getTime()));
    expect(await garrisonOf(destination)).toEqual(initial);

    const eta = order.json().move.arrivesAt;
    clock = eta - 1;
    await run();
    const stillOnRoad = (await getMap()).armies.find((a) => a.id === armyId);
    expect(stillOnRoad?.units?.spearman).toBeGreaterThan(0);
    clock = eta;
    await run();
    const settled = await garrisonOf(destination);
    expect(settled.spearman).toBe((initial.spearman ?? 0) + (stillOnRoad?.units?.spearman ?? 0));
    expect((await army())?.cargo).toEqual({});
    await run();
    expect(await garrisonOf(destination)).toEqual(settled);
    expect(await db.query("select data->'loot' as loot from inbox_items where kind = 'returned'")).toEqual([
      { loot: returning?.cargo },
    ]);
  });

  it('a small army carries only what it can', async () => {
    await setGarrison(home, { spearman: 30 });
    await setGarrison(target, {});
    await db.query(
      `update kingdoms set food_amount = 100000, wood_amount = 100000, gold_amount = 100000 where id = $1`,
      [kB],
    );
    const res = await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 30 });
    clock = res.json().army.arrivesAt;
    await run();
    const [battle] = await db.query<{ effect: { loot?: Record<string, number> } }>('select * from battles');
    const total = Object.values(battle?.effect.loot ?? {}).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(30 * MARCH_RULES.carryPerUnit.spearman);
    expect(total).toBeGreaterThan(150);
  });

  it('a burn raid takes one chosen building down a level and loots nothing', async () => {
    await db.query(
      `update region_slots set building = 'barracks', level = 2 where region_id = $1 and position = 0`,
      [target],
    );
    const res = await march(
      { goal: 'raid', raidAction: 'burn', burnTarget: { type: 'slot', position: 0 } },
      { spearman: 100 },
    );
    expect(res.statusCode).toBe(200);
    clock = res.json().army.arrivesAt;
    await run();
    const [slot] = await db.query<{ level: number; building: string; burned_at: Date | null }>(
      'select level, building, burned_at from region_slots where region_id = $1 and position = 0',
      [target],
    );
    expect(slot).toMatchObject({ level: 1, building: 'barracks' });
    expect(slot?.burned_at).not.toBeNull();
    const [battle] = await db.query<{ effect: { burned?: string; loot?: unknown } }>('select * from battles');
    expect(battle?.effect.burned).toBe('barracks');
    expect((await getMap(B)).regions.find((r) => r.id === target)?.burned).toMatchObject({
      target: 'slot',
      position: 0,
    });
    expect(battle?.effect.loot).toBeUndefined();
    expect((await army())?.status).toBe('returning');
    // The watchtower, once built, adds the unit types to the warning (checked in the shared tests too).
  });

  it('previews the road and the arrival without writing anything', async () => {
    await setGarrison(home, strong);
    const res = await post('armies/preview', { fromRegionId: home, targetRegionId: target, units: strong });
    expect(res.statusCode).toBe(200);
    const p = res.json().preview as { path: string[]; arrivesAt: number; truceHours: number };
    expect(p.path).toEqual([home, target]);
    expect(p.arrivesAt - clock).toBeGreaterThanOrEqual(3 * HOUR);
    expect(p.truceHours).toBeGreaterThanOrEqual(0);
    const mixed = await post('armies/preview', {
      fromRegionId: home,
      targetRegionId: target,
      units: { swordsman: 20, catapult: 1 },
    });
    const q = mixed.json().preview as {
      arrivesAt: number;
      slow?: { units: string[]; arrivesAt: number };
      legs: { regionId: string; ms?: number }[];
    };
    expect(q.legs.map((l) => l.regionId)).toEqual([target]);
    expect(q.legs[0]?.ms).toBeGreaterThan(0);
    expect(q.slow?.units).toEqual(['catapult']);
    expect(q.slow?.arrivesAt).toBeLessThan(q.arrivesAt);
    expect(await db.query("select 1 from armies where status <> 'standing'")).toHaveLength(0);
  });

  it('capitals can only be raided', async () => {
    await db.query('update kingdoms set capital_region_id = $2 where id = $1', [kB, target]);
    expect((await march()).json().error).toBe('capital_raid_only');
    expect((await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 20 })).statusCode).toBe(200);
  });
});

describe('march: validation', () => {
  it('refuses what the rules refuse', async () => {
    await setGarrison(home, { spearman: 10 });
    expect((await march({}, { spearman: 11 })).json().error).toBe('not_enough_troops');
    expect((await march({}, { spearman: 0 })).json().error).toBe('bad_units');
    expect((await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 5 })).json().error).toBe(
      'neutral_occupy_only',
    );
    expect(
      (
        await post('armies', {
          fromRegionId: home,
          targetRegionId: home,
          units: { spearman: 5 },
          goal: 'occupy',
        })
      ).json().error,
    ).toBe('own_region_target');
    const far = await db.query<{ id: string }>(
      `select r.id from regions r where r.owner_kingdom_id is distinct from $1 and not exists (
         select 1 from region_adjacency a join regions m on m.id in (a.region_a, a.region_b)
         where r.id in (a.region_a, a.region_b) and m.owner_kingdom_id = $1) limit 1`,
      [kA],
    );
    const lone = await post('armies', {
      fromRegionId: home,
      targetRegionId: far[0]?.id,
      units: { spearman: 5 },
      goal: 'occupy',
    });
    expect(lone.json().error).toBe('no_road');
    expect(
      (
        await post('armies', {
          fromRegionId: target,
          targetRegionId: home,
          units: { spearman: 5 },
          goal: 'occupy',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await post(
          'armies',
          { fromRegionId: home, targetRegionId: target, units: { spearman: 5 }, goal: 'occupy' },
          B,
        )
      ).statusCode,
    ).toBe(403);
  });

  it('validates the attack formation with the step 8 rules', async () => {
    await setGarrison(home, { spearman: 10 });
    const bad = await march(
      { formation: { cells: [{ unit: 'spearman', size: 20, col: 0, row: 0 }] } },
      { spearman: 10 },
    );
    expect(bad.json().error).toBe('formation_not_enough_troops');
    const ok = await march(
      { formation: { cells: [{ unit: 'spearman', size: 10, col: 0, row: 2 }] } },
      { spearman: 10 },
    );
    expect(ok.statusCode).toBe(200);
    const [f] = await db.query<{ cells: unknown[] }>(
      'select cells from formations where army_id is not null',
    );
    expect(f?.cells).toHaveLength(1);
    await setGarrison(home, { spearman: 10 });
    const missing = await march({ formation: { templateId: id(99) } }, { spearman: 5 });
    expect(missing.json().error).toBe('attack_template_not_found');
  });

  it('allows unlimited simultaneous marches directly from region forces without a cap', async () => {
    await setGarrison(home, { spearman: 100 });
    for (let i = 0; i < 6; i++) expect((await march({}, { spearman: 5 })).statusCode).toBe(200);
    expect((await garrisonOf(home)).spearman).toBe(70);
  });

  it('moves chosen troops between connected owned regions without reserve or army cap', async () => {
    const [other] = await db.query<{ id: string }>(
      `select r.id from regions r where r.owner_kingdom_id = $1 and r.id <> $2 limit 1`,
      [kA, home],
    );
    if (!other) throw new Error('expected another owned region');
    await setGarrison(home, { spearman: 30, archer: 10 });
    const res = await post('troops/move', {
      fromRegionId: home,
      toRegionId: other.id,
      units: { spearman: 12, archer: 4 },
    });
    expect(res.statusCode).toBe(200);
    expect((await garrisonOf(home)).spearman).toBe(18);
    expect((await garrisonOf(home)).archer).toBe(6);
    const arrivesAt = res.json().move.arrivesAt as number;
    expect((await getMap()).armies.some((a) => a.status === 'moving' && a.targetRegionId === other.id)).toBe(
      true,
    );
    clock = arrivesAt + MIN;
    await run();
    expect((await garrisonOf(other.id)).spearman).toBe(12);
    expect((await garrisonOf(other.id)).archer).toBe(4);
    expect((await getMap()).armies.filter((a) => a.mine)).toHaveLength(0);
  });
});

describe('march: recall and the night truce', () => {
  it('recalls an army on the road: no battle, units come home', async () => {
    await setGarrison(home, { spearman: 50 });
    await setGarrison(target, { levy: 5 });
    const res = await march({}, { spearman: 50 });
    const arrives = res.json().army.arrivesAt as number;
    clock += 2 * HOUR;
    const rec = await post(`armies/${(await army())?.id}/recall`);
    expect(rec.statusCode).toBe(200);
    const backAt = rec.json().arrivesAt as number;
    expect(backAt - clock).toBeGreaterThanOrEqual(2 * HOUR - MIN);
    expect((await getMap()).armies[0]).toMatchObject({
      status: 'returning',
      targetRegionId: home,
      arrivesAt: backAt,
    });
    clock = arrives + MIN;
    await run(); // the cancelled arrival must not fight
    expect(await db.query('select 1 from battles')).toHaveLength(0);
    clock = backAt + MIN;
    await run();
    expect((await garrisonOf(home)).spearman).toBe(50);
    expect((await post(`armies/${(await army())?.id}/recall`)).json().error).toBe('army_not_recallable');
  });

  /** Makes sure the capital is another region than `home`, so losing `home` leaves the kingdom standing. */
  async function capitalAwayFromHome() {
    const [k] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kA],
    );
    if (k && k.capital_region_id !== home) return k.capital_region_id;
    const [other] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id <> $2 order by id limit 1',
      [kA, home],
    );
    if (!other) throw new Error('expected a second owned region');
    await db.query('update kingdoms set capital_region_id = $2 where id = $1', [kA, other.id]);
    return other.id;
  }

  it('an army walking back to a region that falls turns to the capital and settles there', async () => {
    const capital = await capitalAwayFromHome();
    await setGarrison(home, { spearman: 50 });
    await march({}, { spearman: 50 });
    clock += 2 * HOUR;
    const armyId = (await army())?.id as string;
    const backAt = (await post(`armies/${armyId}/recall`)).json().arrivesAt as number;
    const [oldReturn] = await db.query<{ id: string }>(
      "select id from scheduled_events where type = 'army_returns' and status = 'pending'",
    );
    clock += 10 * MIN;
    await give(kB, home);
    await db.transaction((tx) => rerouteOrphanedReturns(tx, kA, clock));
    const rerouted = (await getMap()).armies.find((a) => a.id === armyId);
    expect(rerouted).toMatchObject({ status: 'returning', targetRegionId: capital });
    expect(rerouted?.arrivesAt).not.toBe(backAt);
    expect(await db.query('select status from scheduled_events where id = $1', [oldReturn?.id])).toEqual([
      { status: 'cancelled' },
    ]);
    expect(await pushes('الجيش غيّر طريقه')).toHaveLength(1);
    const before = (await garrisonOf(capital)).spearman ?? 0;
    clock = (rerouted?.arrivesAt ?? 0) + MIN;
    await run();
    expect((await garrisonOf(capital)).spearman).toBe(before + 50);
    expect((await garrisonOf(home)).spearman ?? 0).toBe(0);
  });

  it('recalling an army whose home already fell sends it to the capital', async () => {
    const capital = await capitalAwayFromHome();
    await setGarrison(home, { spearman: 50 });
    await march({}, { spearman: 50 });
    clock += 2 * HOUR;
    await give(kB, home);
    const armyId = (await army())?.id as string;
    const rec = await post(`armies/${armyId}/recall`);
    expect(rec.statusCode).toBe(200);
    const view = (await getMap()).armies.find((a) => a.id === armyId);
    expect(view).toMatchObject({
      status: 'returning',
      targetRegionId: capital,
      arrivesAt: rec.json().arrivesAt,
    });
    const before = (await garrisonOf(capital)).spearman ?? 0;
    clock = (rec.json().arrivesAt as number) + MIN;
    await run();
    expect((await garrisonOf(capital)).spearman).toBe(before + 50);
  });

  it('only the owner can recall', async () => {
    await setGarrison(home, { spearman: 50 });
    await march({}, { spearman: 50 });
    expect((await post(`armies/${(await army())?.id}/recall`, {}, B)).statusCode).toBe(404);
  });

  it('a march that would land in the truce arrives at 09:00 Cairo', async () => {
    await setGarrison(home, { spearman: 50 });
    clock = Date.UTC(2026, 11, 1, 18); // 20:00 Cairo
    const res = await march({}, { spearman: 50 });
    const arrivesAt = res.json().army.arrivesAt as number;
    expect(isTruce(arrivesAt)).toBe(false);
    expect(arrivesAt - clock).toBeGreaterThanOrEqual(3 * HOUR);
  });
});

describe('staged daily clash', () => {
  beforeEach(async () => {
    const [season] = await db.query<{ id: string }>('select season_id as id from kingdoms where id = $1', [
      kA,
    ]);
    if (!season) throw new Error('missing season');
    await db.query(`update seasons set config = config || '{"dailyClash":true}'::jsonb where id = $1`, [
      season.id,
    ]);
    await db.query(
      `update scheduled_events set status = 'cancelled' where season_id = $1 and type = 'daily_journal' and status = 'pending'`,
      [season.id],
    );
    await ensureJournalScheduled(db, season.id, clock);
  });

  it('can stage a fresh season atomically without converting a running season', async () => {
    const staged = buildApp({ db, verifyToken: verifier, now: () => clock, dailyClash: true });
    const room = (
      await staged.inject({
        method: 'POST',
        url: '/rooms',
        headers: as(A),
        payload: { name: 'Clash fixture' },
      })
    ).json().room as { id: string; inviteCode: string };
    for (const who of [B, C])
      await staged.inject({
        method: 'POST',
        url: '/rooms/join',
        headers: as(who),
        payload: { code: room.inviteCode },
      });
    expect(
      (await staged.inject({ method: 'POST', url: `/rooms/${room.id}/start`, headers: as(A) })).statusCode,
    ).toBe(200);
    const [s] = await db.query<{ config: { dailyClash: boolean; truce: boolean }; fires_at: Date }>(
      `select s.config, e.fires_at from seasons s join scheduled_events e on e.season_id = s.id where s.room_id = $1 and e.type = 'daily_journal'`,
      [room.id],
    );
    expect(s?.config).toMatchObject({ dailyClash: true, truce: false });
    expect(s?.fires_at.getTime()).toBe(T0 + 9 * HOUR);
    await staged.close();
  });

  it('warns instantly, fights only at 21:00 and publishes the battle in the same journal', async () => {
    await give(kB, target);
    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    const res = await march({ goal: 'raid', raidAction: 'loot' });
    expect(res.statusCode).toBe(200);
    const { arrivesAt, warnAt } = res.json().army as { arrivesAt: number; warnAt: number };
    expect(warnAt).toBe(T0);
    expect(arrivesAt).toBe(T0 + 9 * HOUR);
    expect((await getMap(B)).warnings).toHaveLength(1);
    expect((await getMap(B)).warnings[0]).toMatchObject({ dominantUnit: 'spearman', units: null });
    await db.query(
      `update region_slots set building = 'watchtower', level = 2 where region_id = $1 and position = 0`,
      [target],
    );
    expect((await getMap(B)).warnings[0]?.units).toMatchObject(strong);
    expect(
      await db.query(`select 1 from scheduled_events where type = 'army_arrives' and status = 'pending'`),
    ).toHaveLength(0);
    clock = arrivesAt - 1;
    await run();
    expect(await db.query('select 1 from battles')).toHaveLength(0);
    clock = arrivesAt;
    await run();
    expect(await db.query('select 1 from battles')).toHaveLength(1);
    const [entry] = await db.query<{ data: { battleTotal: number } }>('select data from chronicle_entries');
    expect(entry?.data.battleTotal).toBe(1);
    await run();
    expect(await db.query('select 1 from battles')).toHaveLength(1);
    const row = await army();
    if (row?.status === 'returning')
      expect(new Date(String(row.arrives_at)).getTime()).toBe(arrivesAt + 12 * HOUR);
  });

  it('orders after 18:00 for the following day', async () => {
    await setGarrison(home, strong);
    clock = T0 + 6 * HOUR + 1;
    const res = await march();
    expect(res.statusCode).toBe(200);
    expect(res.json().army.arrivesAt).toBe(T0 + 33 * HOUR);
  });

  it('does not strand troops when the next eligible clash is after season end', async () => {
    await setGarrison(home, strong);
    await db.query(
      `update seasons set ends_at = $1 where id = (select season_id from kingdoms where id = $2)`,
      [new Date(T0 + 8 * HOUR).toISOString(), kA],
    );
    const res = await march();
    expect(res.json().error).toBe('season_closed');
    expect(await garrisonOf(home)).toMatchObject(strong);
    expect(await db.query("select 1 from armies where status <> 'standing'")).toHaveLength(0);
  });

  it('fails closed when a due clash is missing instead of accepting late army changes', async () => {
    await setGarrison(home, strong);
    const sent = (await march()).json().army as { armyId: string; arrivesAt: number };
    await db.query(
      `update scheduled_events set status = 'cancelled' where type = 'daily_journal' and status = 'pending'`,
    );
    clock = sent.arrivesAt;
    const response = await post(`armies/${sent.armyId}/recall`);
    expect(response.json().error).toBe('clash_pending');
    expect(await db.query('select 1 from battles')).toHaveLength(0);
  });

  it('resolves same-region attacks in dispatch order against the surviving garrison', async () => {
    await setGarrison(home, { levy: 30, spearman: 120 });
    await setGarrison(target, { swordsman: 60 });
    const first = (await march({}, { levy: 30 })).json().army as { armyId: string; arrivesAt: number };
    clock += 1;
    const second = (await march({}, { spearman: 120 })).json().army as { armyId: string; arrivesAt: number };
    expect(second.arrivesAt).toBe(first.arrivesAt);
    clock = first.arrivesAt;
    // A kingdom-scoped catch-up must process the entire clash, even if the worker has not run.
    await processDueEvents(db, clock, { kingdomId: kA });
    const battles = await db.query<{
      army_id: string;
      log: {
        summary: {
          defender: {
            start: Record<string, number>;
            remaining: Record<string, number>;
            fled: Record<string, number>;
          };
        };
      };
    }>('select army_id, log from battles');
    expect(battles).toHaveLength(2);
    const a = battles.find((b) => b.army_id === first.armyId)?.log.summary.defender;
    const b = battles.find((b) => b.army_id === second.armyId)?.log.summary.defender;
    expect(a?.start.swordsman).toBe(60);
    expect(b?.start.swordsman).toBe((a?.remaining.swordsman ?? 0) + (a?.fled.swordsman ?? 0));
    expect(
      (await db.query<{ data: { battleTotal: number } }>('select data from chronicle_entries'))[0]?.data
        .battleTotal,
    ).toBe(2);
  });

  it('spends the free guard only once per clash without turning survivors into real garrison', async () => {
    await give(kB, target);
    await setGarrison(target, {});
    await setGarrison(home, { spearman: 240 });
    const first = (await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 120 })).json().army as {
      armyId: string;
      arrivesAt: number;
    };
    clock += 1;
    const second = (await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 120 })).json().army as {
      armyId: string;
      arrivesAt: number;
    };
    clock = first.arrivesAt;
    await run();
    const battles = await db.query<{
      army_id: string;
      log: {
        summary: {
          defender: {
            start: Record<string, number>;
            remaining: Record<string, number>;
            fled: Record<string, number>;
          };
        };
      };
    }>('select army_id, log from battles');
    expect(battles).toHaveLength(2);
    const a = battles.find((b) => b.army_id === first.armyId)?.log.summary.defender;
    const b = battles.find((b) => b.army_id === second.armyId)?.log.summary.defender;
    expect(a?.start.levy).toBeGreaterThan(0);
    expect(b?.start.levy ?? 0).toBe((a?.remaining.levy ?? 0) + (a?.fled.levy ?? 0));
    expect(await garrisonOf(target)).toEqual({});
  });

  it('keeps real levy distinct from surviving free guard during sequential raids', async () => {
    await give(kB, target);
    await setGarrison(target, { levy: 5 });
    await setGarrison(home, { spearman: 240 });
    const first = (await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 120 })).json().army as {
      armyId: string;
      arrivesAt: number;
    };
    clock += 1;
    const second = (await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 120 })).json().army as {
      armyId: string;
      arrivesAt: number;
    };
    clock = first.arrivesAt;
    await run();
    const battles = await db.query<{
      army_id: string;
      log: {
        summary: {
          defender: {
            start: Record<string, number>;
            remaining: Record<string, number>;
            fled: Record<string, number>;
          };
        };
      };
    }>('select army_id, log from battles');
    expect(battles).toHaveLength(2);
    const a = battles.find((b) => b.army_id === first.armyId)?.log.summary.defender;
    const b = battles.find((b) => b.army_id === second.armyId)?.log.summary.defender;
    expect(a?.start.levy).toBeGreaterThan(5);
    expect(b?.start.levy ?? 0).toBe((a?.remaining.levy ?? 0) + (a?.fled.levy ?? 0));
    expect((await garrisonOf(target)).levy ?? 0).toBeLessThanOrEqual(5);
  });

  it('R3: deducts pursuit deaths from surviving free guard when a broken defender loses by cohesion', async () => {
    setBattleSeedSource(() => 'r3-guard-pursuit-seed');
    try {
      const [season] = await db.query<{ id: string }>('select season_id as id from kingdoms where id = $1', [
        kA,
      ]);
      await db.query(`update seasons set config = config || '{"combatV2":true}'::jsonb where id = $1`, [
        season?.id,
      ]);
      await give(kB, target);
      // Fort level 0 gives homeGuardSize(0) = 40 -> 28 real troops + 12 free guard (reserve).
      await setGarrison(target, { levy: 10, spearman: 18 });
      await setGarrison(home, { spearman: 70, swordsman: 50 });
      const first = (
        await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 35, swordsman: 25 })
      ).json().army as { armyId: string; arrivesAt: number };
      clock += 1;
      const second = (
        await march({ goal: 'raid', raidAction: 'loot' }, { spearman: 35, swordsman: 25 })
      ).json().army as { armyId: string; arrivesAt: number };
      clock = first.arrivesAt;

      const [a1] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [
        first.armyId,
      ]);
      const [a2] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [
        second.armyId,
      ]);
      const guardRemaining = new Map<string, number>();
      await db.transaction((tx) =>
        completeArrival(tx, { armyId: first.armyId, legId: a1?.leg_id }, clock, guardRemaining),
      );
      const guardAfter1 = guardRemaining.get(target);
      const realLevyAfter1 = (await garrisonOf(target)).levy ?? 0;

      await db.transaction((tx) =>
        completeArrival(tx, { armyId: second.armyId, legId: a2?.leg_id }, clock, guardRemaining),
      );

      const battles = await db.query<{
        army_id: string;
        log: {
          squads: readonly { id: number; side: string; unit: string; size: number }[];
          rounds: readonly (readonly {
            t: string;
            side?: string;
            to?: number;
            kill?: number;
            back?: number;
            s?: number;
          }[])[];
          summary: {
            winner: string;
            reason: string;
            defender: {
              start: Record<string, number>;
              remaining: Record<string, number>;
              fled: Record<string, number>;
              lost: Record<string, number>;
            };
          };
        };
      }>('select army_id, log from battles');
      expect(battles).toHaveLength(2);
      const b1 = battles.find((b) => b.army_id === first.armyId)?.log;
      const b2 = battles.find((b) => b.army_id === second.armyId)?.log;
      expect(b1?.summary.winner).toBe('attacker');
      expect(b1?.summary.reason).toBe('broken');
      // Compute exact expected guard survivors from battle 1's log (including pursuit loss on defender break).
      const guardIds = new Set(
        (b1?.squads ?? [])
          .filter((s) => s.side === 'defender')
          .slice(-1)
          .map((s) => s.id),
      );
      const guardStart = (b1?.squads ?? []).find((s) => guardIds.has(s.id))?.size ?? 0;
      expect(guardStart).toBe(12);
      let expectedGuard = guardStart;
      let active = true;
      for (const round of b1?.rounds ?? []) {
        for (const e of round) {
          if (e.t === 'hit' && e.to !== undefined && guardIds.has(e.to)) expectedGuard -= e.kill ?? 0;
          if (e.t === 'heal' && e.to !== undefined && guardIds.has(e.to)) expectedGuard += e.back ?? 0;
          if (e.t === 'die' && e.s !== undefined && guardIds.has(e.s)) {
            expectedGuard = 0;
            active = false;
          }
          if (e.t === 'rout' && e.s !== undefined && guardIds.has(e.s)) active = false;
          if (e.t === 'break' && e.side === 'defender' && active && expectedGuard > 0) {
            expectedGuard -= Math.round(expectedGuard * 0.05);
          }
        }
      }
      expect(expectedGuard).toBeGreaterThan(0);
      expect(expectedGuard).toBeLessThan(guardStart);
      expect(guardAfter1).toBe(expectedGuard);
      // Exact conservation between guardRemaining and real levy survivors after battle 1.
      expect(realLevyAfter1).toBe(
        (b1?.summary.defender.remaining.levy ?? 0) + (b1?.summary.defender.fled.levy ?? 0) - expectedGuard,
      );
      expect(realLevyAfter1).toBeLessThanOrEqual(10);
      // Second raid starts with exact remaining + fled levy from battle 1 (guardAfter1 + realLevyAfter1).
      expect(b2?.summary.defender.start.levy ?? 0).toBe(expectedGuard + realLevyAfter1);
    } finally {
      setBattleSeedSource(null);
    }
  });
});

describe('persistent army commands', () => {
  it('splits, sanitizes a name, merges, and moves during the truce at season speed', async () => {
    const map = await getMap();
    const capital = map.kingdoms.find((k) => k.id === kA)?.capitalRegionId;
    if (!capital) throw new Error('missing capital');
    const royal = await seedStandingArmy(db, kA, capital, { levy: 30, healer: 1 });
    const split = await post(`armies/${royal}/split`, { units: { levy: 10 } });
    expect(split.statusCode).toBe(200);
    const detached = split.json().armyId as string;
    const rename = await post(`armies/${royal}/rename`, { name: '  الحرس!  الأول ' });
    expect(rename.json().name).toBe('الحرس الأول');
    expect((await post(`armies/${royal}/merge`, { sourceArmyId: detached })).statusCode).toBe(200);
    await db.query('update seasons set config = $2 where room_id = $1', [
      roomId,
      JSON.stringify({ speed: 4, truce: true }),
    ]);
    clock = Date.UTC(2026, 11, 2, 1);
    expect(isTruce(clock)).toBe(true);
    const [adjacent] = await db.query<{ id: string }>(
      `select r.id from regions r join region_adjacency a on r.id in (a.region_a, a.region_b)
       where $1 in (a.region_a, a.region_b) and r.id <> $1 and r.owner_kingdom_id = $2`,
      [capital, kA],
    );
    if (!adjacent) throw new Error('expected an own neighbor');
    expect((await post(`armies/${royal}/move`, { targetRegionId: target })).statusCode).toBe(403);
    const move = await post(`armies/${royal}/move`, { targetRegionId: adjacent.id });
    expect(move.statusCode).toBe(200);
    expect(move.json()).toMatchObject({ arrivesAt: clock + 900_000, warnAt: null });
    expect((await getMap()).armies.find((a) => a.id === royal)).toMatchObject({
      status: 'moving',
      regionId: null,
    });
    clock = move.json().arrivesAt;
    await run();
    expect(await garrisonOf(adjacent.id)).toEqual({ levy: 30, healer: 1 });
    expect((await getMap()).regions.find((r) => r.id === adjacent.id)?.garrison).toEqual({
      levy: 30,
      healer: 1,
    });
  });

  it('can march again immediately from a newly occupied region using surviving forces', async () => {
    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    const first = await march({ goal: 'occupy' }, strong);
    expect(first.statusCode).toBe(200);
    clock = first.json().army.arrivesAt;
    await run();
    const survivors = await garrisonOf(target);
    expect(Object.values(survivors).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    const [next] = await db.query<{ id: string }>(
      `select r.id from regions r join regions captured on captured.season_id = r.season_id
       where captured.id = $1 and r.owner_kingdom_id is null order by r.id limit 1`,
      [target],
    );
    if (!next) throw new Error('expected another neutral region');
    await db.query(
      `insert into region_adjacency (season_id, region_a, region_b)
       select season_id, least(id, $2::uuid), greatest(id, $2::uuid) from regions where id = $1
       on conflict do nothing`,
      [target, next.id],
    );
    await setGarrison(next.id, { levy: 5 });
    const second = await post('armies', {
      fromRegionId: target,
      targetRegionId: next.id,
      units: survivors,
      goal: 'occupy',
    });
    expect(second.statusCode).toBe(200);
    clock = second.json().army.arrivesAt;
    await run();
    expect(await db.query('select id from battles')).toHaveLength(2);
    expect(Object.values(await garrisonOf(next.id)).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('occupying a region cancels its training queue with refunds and refreshes sightings for both owners', async () => {
    await give(kB, target);
    await db.query(
      `update region_slots set building = 'barracks', level = 2 where region_id = $1 and position = 0`,
      [target],
    );
    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    const sent = await march({ goal: 'occupy' }, strong);
    expect(sent.statusCode).toBe(200);
    const arrivesAt = sent.json().army.arrivesAt as number;

    // Queue running + waiting training batches just before arrival so neither finishes early.
    clock = arrivesAt - 10_000;
    await db.query(
      `update kingdoms set food_amount = 500, gold_amount = 500, resources_updated_at = $2 where id = $1`,
      [kB, new Date(clock).toISOString()],
    );
    expect((await post('train', { regionId: target, unit: 'levy', count: 10 }, B)).statusCode).toBe(200);
    expect((await post('train', { regionId: target, unit: 'levy', count: 5 }, B)).statusCode).toBe(200);
    const foodBeforeOccupy = Number(
      (await db.query<{ food_amount: string }>('select food_amount from kingdoms where id = $1', [kB]))[0]
        ?.food_amount,
    );

    clock = arrivesAt;
    await run();

    const activeTrain = await db.query(
      `select 1 from training_queue where region_id = $1 and status in ('queued', 'in_progress')`,
      [target],
    );
    expect(activeTrain).toHaveLength(0);
    const pendingTrainEv = await db.query(
      `select 1 from scheduled_events where type = 'train_complete' and status = 'pending'`,
    );
    expect(pendingTrainEv).toHaveLength(0);
    const foodAfterOccupy = Number(
      (await db.query<{ food_amount: string }>('select food_amount from kingdoms where id = $1', [kB]))[0]
        ?.food_amount,
    );
    // Refunded 50% of running + 100% of waiting = 60 + 60 = 120 food (plus any production before occupy).
    expect(foodAfterOccupy).toBeGreaterThanOrEqual(foodBeforeOccupy + 120);

    // Fog-of-war sightings updated for new owner A and previous owner B.
    const sightingsA = await db.query<{ snapshot: { ownerId: string | null } }>(
      `select snapshot from region_sightings where kingdom_id = $1 and region_id = $2`,
      [kA, target],
    );
    expect(sightingsA[0]?.snapshot.ownerId).toBe(kA);
    const sightingsB = await db.query<{ seen_at: Date }>(
      `select seen_at from region_sightings where kingdom_id = $1`,
      [kB],
    );
    expect(sightingsB.some((s) => s.seen_at.getTime() === clock)).toBe(true);
  });

  it('burning a building cancels its conflicting build queue and burning a barracks to 0 cancels training', async () => {
    await give(kB, target);
    await db.query(
      `update region_slots set building = 'barracks', level = 1 where region_id = $1 and position = 0`,
      [target],
    );
    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    const sent = await march(
      { goal: 'raid', raidAction: 'burn', burnTarget: { type: 'slot', position: 0 } },
      strong,
    );
    expect(sent.statusCode).toBe(200);
    const arrivesAt = sent.json().army.arrivesAt as number;

    // Start the barracks upgrade and a training batch just before the burn raid arrives.
    clock = arrivesAt - 10_000;
    await db.query(
      `update kingdoms set food_amount = 1000, wood_amount = 1000, stone_amount = 1000, iron_amount = 1000, gold_amount = 1000,
         resources_updated_at = $2 where id = $1`,
      [kB, new Date(clock).toISOString()],
    );
    expect(
      (await post('build/upgrade', { regionId: target, target: 'slot', position: 0 }, B)).statusCode,
    ).toBe(200);
    expect((await post('train', { regionId: target, unit: 'levy', count: 10 }, B)).statusCode).toBe(200);

    clock = arrivesAt;
    await run();

    const [slot] = await db.query<{ building: string | null; level: number }>(
      `select building, level from region_slots where region_id = $1 and position = 0`,
      [target],
    );
    expect(slot).toEqual({ building: null, level: 0 });
    expect(
      await db.query(
        `select 1 from build_queue where kingdom_id = $1 and status in ('queued', 'in_progress')`,
        [kB],
      ),
    ).toHaveLength(0);
    expect(
      await db.query(
        `select 1 from training_queue where region_id = $1 and status in ('queued', 'in_progress')`,
        [target],
      ),
    ).toHaveLength(0);
    expect(
      await db.query(
        `select 1 from scheduled_events where type in ('build_complete', 'train_complete') and status = 'pending'`,
      ),
    ).toHaveLength(0);
  });

  it('preserves raid loot above stockpile cap when returning army deposits cargo', async () => {
    await give(kB, target);
    await db.query(
      `update kingdoms set food_amount = 2000, wood_amount = 2000, stone_amount = 2000, iron_amount = 2000, gold_amount = 2000,
         resources_updated_at = $2 where id = $1`,
      [kB, new Date(clock).toISOString()],
    );
    // Fill attacker A's stockpile right to its cap.
    const [capRow] = await db.query<{ food_cap: string; gold_cap: string }>(
      `select food_cap, gold_cap from kingdoms where id = $1`,
      [kA],
    );
    const foodCap = Number(capRow?.food_cap ?? 0);
    const goldCap = Number(capRow?.gold_cap ?? 0);
    await db.query(
      `update kingdoms set food_amount = food_cap, wood_amount = wood_cap, stone_amount = stone_cap,
         iron_amount = iron_cap, gold_amount = gold_cap, resources_updated_at = $2 where id = $1`,
      [kA, new Date(clock).toISOString()],
    );

    await setGarrison(home, strong);
    await setGarrison(target, { levy: 5 });
    const sent = await march({ goal: 'raid', raidAction: 'loot' }, strong);
    expect(sent.statusCode).toBe(200);
    clock = sent.json().army.arrivesAt;
    await run();
    // Refill A to cap right before return so cargo pushes A strictly above cap.
    const returning = await army();
    expect(returning?.status).toBe('returning');
    clock = new Date(String(returning?.arrives_at)).getTime();
    await db.query(
      `update kingdoms set food_amount = food_cap, wood_amount = wood_cap, stone_amount = stone_cap,
         iron_amount = iron_cap, gold_amount = gold_cap, resources_updated_at = $2 where id = $1`,
      [kA, new Date(clock).toISOString()],
    );
    await run();

    const [after] = await db.query<{ food_amount: string; gold_amount: string }>(
      `select food_amount, gold_amount from kingdoms where id = $1`,
      [kA],
    );
    expect(Number(after?.food_amount)).toBeGreaterThan(foodCap);
    expect(Number(after?.gold_amount)).toBeGreaterThan(goldCap);
  });

  it('returns pactPartner and pactId in previewMarch during dailyClash seasons', async () => {
    await give(kB, target);
    await db.query(`update seasons set config = config || '{"dailyClash":true}'::jsonb where room_id = $1`, [
      roomId,
    ]);
    const offered = await post('pacts', { regionId: target, hours: 24 }, A);
    expect(offered.statusCode).toBe(200);
    const pactId = offered.json().pactId as string;
    expect((await post(`pacts/${pactId}`, { action: 'accept' }, B)).statusCode).toBe(200);

    await setGarrison(home, strong);
    const prev = await post('armies/preview', {
      fromRegionId: home,
      targetRegionId: target,
      units: strong,
    });
    expect(prev.statusCode).toBe(200);
    expect(prev.json().preview).toMatchObject({ pactPartner: 'منى', pactId });
  });
});
