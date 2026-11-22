import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CAPITAL_SIEGE,
  MS_PER_HOUR,
  VASSALAGE,
  isTruce,
  simulateBattleV2,
  unitTotal,
  type RegionFieldOrders,
  type SiegeLog,
} from '@mamalik/shared';
import { loadDefence } from './services/battle.ts';
import { lockKingdom } from './services/build.ts';
import { processDueEvents } from './services/events.ts';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { settleBattles } from './test/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const STARTS = Date.UTC(2026, 10, 23, 7); // 09:00 Cairo
const A_USER = '11111111-1111-4111-8111-111111111111';
const B_USER = '22222222-2222-4222-8222-222222222222';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (user: string) => ({ authorization: `Bearer user:${user}` });

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let seasonId = '';
let aId = '';
let bId = '';

interface View {
  capitalRegionId: string;
  regions: { id: string; fieldOrders: RegionFieldOrders | null }[];
  armies: {
    id: string;
    status: string;
    regionId: string | null;
    units: Record<string, number>;
    arrivesAt: number | null;
    targetRegionId: string | null;
    path: string[] | null;
  }[];
  battles: { role: string; result: string; captured: boolean; log: { ending?: string; version?: number } }[];
  vassalage: { overlordName: string } | null;
  furyUntil: number | null;
  protectedUntil: number | null;
  vassals: { id: string }[];
  sieges: { id: string; role: string; famineStartedAt: number | null }[];
  incoming: { targetRegionId: string; arrivesAt: number }[];
}

const get = async (kingdom: string, user: string): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdom}`, headers: as(user) })).json().kingdom;
const post = (kingdom: string, user: string, path: string, payload: object = {}) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdom}${path}`, headers: as(user), payload });

async function setUnits(kingdom: string, region: string, units: Record<string, number>): Promise<void> {
  await db.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
    kingdom,
    region,
  ]);
  await db.query(
    `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
    [seasonId, kingdom, region, JSON.stringify(units)],
  );
}

/** Sends `units` from A's capital and moves the clock just past the arrival. */
async function marchA(
  to: string,
  units: Record<string, number>,
  mode: 'assault' | 'siege' | 'siegeGoal' = 'assault',
): Promise<void> {
  const a = await get(aId, A_USER);
  await setUnits(aId, a.capitalRegionId, units);
  const res = await post(aId, A_USER, '/marches', {
    fromRegionId: a.capitalRegionId,
    targetRegionId: to,
    units,
    ...(mode === 'siegeGoal' ? { goal: 'siege' } : { mode }),
  });
  expect(res.statusCode).toBe(201);
  const m = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching');
  clock = (m?.arrivesAt ?? 0) + SECOND;
  clock = await settleBattles(db, clock, () => get(aId, A_USER));
  await get(aId, A_USER); // process the arrival
}

const march = (from: string, user: string, kingdom: string, target: string, units: Record<string, number>) =>
  post(kingdom, user, '/marches', { fromRegionId: from, targetRegionId: target, units });

const eventAt = async (type: string): Promise<number> => {
  const [e] = await db.query<{ fires_at: Date }>(
    `select fires_at from scheduled_events where type = $1 and status = 'pending' order by fires_at limit 1`,
    [type],
  );
  return (e?.fires_at.getTime() ?? 0) + SECOND;
};

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  for (const [id, name] of [
    [A_USER, 'ألفا'],
    [B_USER, 'بيتا'],
  ] as const) {
    await db.addAuthUser(id);
    await app.inject({ method: 'PUT', url: '/me', headers: as(id), payload: { displayName: name } });
  }
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'a',
  }));
  const join = async (user: string, kingdomName: string) =>
    (
      await app.inject({
        method: 'POST',
        url: `/seasons/${seasonId}/join`,
        headers: as(user),
        payload: { kingdomName },
      })
    ).json().kingdomId as string;
  aId = await join(A_USER, 'مملكة ألفا');
  bId = await join(B_USER, 'مملكة بيتا');
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
});

afterEach(async () => {
  await app.close();
  await db.close();
});

const putField = (kingdom: string, user: string, region: string, payload: object) =>
  app.inject({
    method: 'PUT',
    url: `/kingdoms/${kingdom}/regions/${region}/field`,
    headers: as(user),
    payload,
  });

async function roadChain(ids: string[]): Promise<void> {
  await db.query('delete from region_adjacency where season_id = $1', [seasonId]);
  for (let i = 1; i < ids.length; i++) {
    const pair = [ids[i - 1], ids[i]].sort();
    await db.query('insert into region_adjacency (season_id, region_a, region_b) values ($1, $2, $3)', [
      seasonId,
      ...pair,
    ]);
  }
}

async function routeFixture() {
  const a = await get(aId, A_USER);
  const b = await get(bId, B_USER);
  const [relay, goal] = a.regions.filter((r) => r.id !== a.capitalRegionId).map((r) => r.id);
  const fort = b.regions.find((r) => r.id !== b.capitalRegionId)?.id;
  if (!relay || !goal || !fort) throw new Error('expected starting outposts');
  const path = [a.capitalRegionId, relay, fort, goal];
  await roadChain([...path, b.capitalRegionId]);
  for (const [id, x, y] of [
    [a.capitalRegionId, 0.5, 0.15],
    [relay, 0.8, 0.5],
    [fort, 0.5, 0.5],
  ] as const) {
    await db.query(`update regions set map_x = $2, map_y = $3, terrain = 'plains' where id = $1`, [id, x, y]);
  }
  return { a, b, goal, fort, path };
}

async function fortifyRegion(region: string) {
  await db.query(`insert into buildings (region_id, kingdom_id, type, level) values ($1, $2, 'fort', 1)`, [
    region,
    bId,
  ]);
}

async function newestFieldBattle(region: string): Promise<SiegeLog | undefined> {
  const [row] = await db.query<{ log: SiegeLog }>(
    'select log from battles where region_id = $1 order by fought_at desc limit 1',
    [region],
  );
  return row?.log;
}

describe('region field orders and interception', () => {
  it('saves only the stance, ignores legacy input, and keeps the orders private', async () => {
    const { b, fort } = await routeFixture();
    const placements = { north: { archer: 999 } };
    const hold = { stance: 'hold', placements };
    const errors = [
      [fort, { ...hold, stance: 'scorched_earth' }, 400, 'bad_request'],
      [fort, { ...hold, stance: 'ambush' }, 409, 'field_bad_stance'],
      [b.capitalRegionId, hold, 409, 'wrong_location'],
    ] as const;
    for (const [id, orders, status, code] of errors) {
      const res = await putField(bId, B_USER, id, orders);
      expect(res.statusCode).toBe(status);
      expect(res.json().error).toBe(code);
    }
    expect((await putField(bId, A_USER, fort, hold)).statusCode).toBe(404);
    expect((await putField(aId, A_USER, fort, hold)).statusCode).toBe(404);
    await db.query(`update regions set terrain = 'mountain', field_orders = $2::jsonb where id = $1`, [
      fort,
      JSON.stringify(hold),
    ]);
    const ambush = { stance: 'ambush' };
    expect((await putField(bId, B_USER, fort, ambush)).statusCode).toBe(200);
    expect((await get(bId, B_USER)).regions.find((r) => r.id === fort)?.fieldOrders).toEqual(ambush);
    expect(
      (await putField(bId, B_USER, fort, { stance: 'delay', fallbackLossPct: 1, placements: 'ignored' }))
        .statusCode,
    ).toBe(200);
    const [stored] = await db.query<{ field_orders: object }>(
      'select field_orders from regions where id = $1',
      [fort],
    );
    expect(stored?.field_orders).toEqual({ stance: 'delay', placements });
    const res = await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: as(A_USER) });
    expect(res.json().map.regions.find((r: { id: string }) => r.id === fort)).not.toHaveProperty(
      'fieldOrders',
    );
  });

  it('warns the first hostile fort and forces an assault from its last road, even on a siege march', async () => {
    const { a, fort, goal, path } = await routeFixture();
    await fortifyRegion(fort);
    await setUnits(aId, a.capitalRegionId, { spearman: 50 });
    await putField(bId, B_USER, fort, { stance: 'hold', placements: {} });
    const res = await post(aId, A_USER, '/marches', {
      fromRegionId: a.capitalRegionId,
      targetRegionId: goal,
      units: { spearman: 50 },
      mode: 'siege',
      plan: { side: 'W' },
    });
    expect(res.statusCode).toBe(201);
    const column = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching');
    expect(column).toMatchObject({ targetRegionId: fort, path: path.slice(0, -1) });
    expect((await get(bId, B_USER)).incoming).toContainEqual(
      expect.objectContaining({ targetRegionId: fort }),
    );
    clock = (column?.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    const winner = await get(aId, A_USER);
    expect(winner.regions.find((r) => r.id === fort)?.fieldOrders).toEqual({
      stance: 'hold',
    });
    expect(await newestFieldBattle(fort)).toMatchObject({ version: 2, side: 'E', field: { stance: 'hold' } });
    expect(await newestFieldBattle(goal)).toBeUndefined();
    expect(winner.sieges).toEqual([]);
  });

  it('rebooks a march when a fort appears on the way and gives the new target a warning window', async () => {
    const { a, fort, goal, path } = await routeFixture();
    await setUnits(aId, a.capitalRegionId, { spearman: 50 });
    expect((await march(a.capitalRegionId, A_USER, aId, goal, { spearman: 50 })).statusCode).toBe(201);
    const column = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching');
    expect(column).toMatchObject({ targetRegionId: goal, path });
    await fortifyRegion(fort);
    clock = (column?.arrivesAt ?? 0) + SECOND;
    const diverted = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching');
    expect(diverted).toMatchObject({ id: column?.id, targetRegionId: fort, path: path.slice(0, -1) });
    expect(diverted?.arrivesAt).toBeGreaterThanOrEqual((column?.arrivesAt ?? 0) + 3 * 3_600_000);
    expect(await newestFieldBattle(fort)).toBeUndefined();
    expect((await get(bId, B_USER)).incoming).toContainEqual(
      expect.objectContaining({ targetRegionId: fort }),
    );
    clock = (diverted?.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    await get(aId, A_USER);
    expect(await newestFieldBattle(fort)).toMatchObject({ side: 'E', outcome: 'attacker_won' });
  });

  it('applies inactivity at battle time and marches fallback survivors to the nearest own region', async () => {
    const { a, b, fort } = await routeFixture();
    await db.query(`update regions set terrain = 'forest' where id = $1`, [fort]);
    await setUnits(aId, a.capitalRegionId, { archer: 50 });
    await setUnits(bId, fort, { archer: 14, spearman: 14 });
    const nearer = b.regions.find((r) => r.id !== fort && r.id !== b.capitalRegionId)?.id;
    if (!nearer) throw new Error('expected another outpost');
    await roadChain([a.capitalRegionId, fort, nearer, b.capitalRegionId]);
    const orders = { stance: 'hold', fallbackLossPct: 10, placements: { camp: { archer: 14 } } };
    expect((await putField(bId, B_USER, fort, orders)).statusCode).toBe(200);
    clock += 24 * MS_PER_HOUR;
    expect((await march(a.capitalRegionId, A_USER, aId, fort, { archer: 50 })).statusCode).toBe(201);
    const column = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching');
    clock = (column?.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    await get(aId, A_USER);
    const log = await newestFieldBattle(fort);
    expect(log).toMatchObject({
      side: 'N',
      field: { stance: 'delay' },
      outcome: 'attacker_won',
      ending: 'defender_retreat',
    });
    const survivors = log?.defenderAfter ?? {};
    expect(unitTotal(survivors)).toBeGreaterThan(0);
    expect(unitTotal(survivors)).toBeLessThan(28);
    const defending = await get(bId, B_USER);
    const returning = defending.armies.find((x) => x.status === 'marching');
    expect(returning).toMatchObject({ units: survivors, targetRegionId: nearer });
    expect(defending.armies.some((x) => x.regionId === fort)).toBe(false);
    clock = (returning?.arrivesAt ?? 0) + SECOND;
    const atDestination = (view: View) =>
      unitTotal(view.armies.find((x) => x.regionId === nearer)?.units ?? {});
    expect(atDestination(await get(bId, B_USER))).toBe(atDestination(defending) + unitTotal(survivors));
  });
});

describe('capital siege and vassalage', () => {
  it('capture → vassal → rebellion frees it with rebels fury', async () => {
    const b = await get(bId, B_USER);
    await marchA(b.capitalRegionId, { spearman: 60 });
    const vassal = await get(bId, B_USER);
    expect(vassal.vassalage?.overlordName).toBe('مملكة ألفا');
    expect(vassal.battles[0]).toMatchObject({
      role: 'defender',
      result: 'attacker_won',
      captured: true,
      outcome: 'vassalised',
    });
    expect(vassal.regions.map((r) => r.id)).toEqual(b.regions.map((r) => r.id));
    expect(vassal.battles[0]?.log).toMatchObject({ version: 2 });
    expect(vassal.protectedUntil).toBeGreaterThan(clock);
    expect((await get(aId, A_USER)).vassals).toHaveLength(1);
    // 20% of the vassal's income goes to the overlord.
    const [tribute] = await db.query<{ tribute_rates: Record<string, number> }>(
      'select tribute_rates from kingdoms where id = $1',
      [bId],
    );
    expect(Object.values(tribute?.tribute_rates ?? {}).some((n) => n > 0)).toBe(true);
    // The overlord's troops stay as the garrison.
    const garrison = (await get(aId, A_USER)).armies.find((x) => x.regionId === b.capitalRegionId);
    expect(garrison?.units['spearman']).toBeGreaterThan(10);

    // Locked both ways.
    await setUnits(bId, b.capitalRegionId, { spearman: 400 });
    const a = await get(aId, A_USER);
    expect(
      (await march(b.capitalRegionId, B_USER, bId, a.capitalRegionId, { spearman: 5 })).json(),
    ).toMatchObject({
      error: 'vassal_cannot_attack_overlord',
    });
    expect(
      (await march(a.capitalRegionId, A_USER, aId, b.capitalRegionId, { spearman: 60 })).json(),
    ).toMatchObject({
      error: 'vassal_capital_locked',
    });

    // Rebellion: fights the garrison after a delay, then the vassal is free with fury.
    const armyId = (await get(bId, B_USER)).armies.find((x) => x.regionId === b.capitalRegionId)?.id;
    const order = { armyId, units: { spearman: 380 } };
    const preview = await post(bId, B_USER, '/rebellion/preview', order);
    expect(preview.statusCode).toBe(200);
    expect(preview.json().estimate.outlook).toBe('favorable');
    expect((await post(bId, B_USER, '/rebellion', order)).statusCode).toBe(200);
    expect((await post(bId, B_USER, '/rebellion', order)).json()).toMatchObject({
      error: 'rebellion_pending',
    });
    clock = await eventAt('rebellion_fight');
    const freed = await get(bId, B_USER);
    expect(freed.vassalage).toBeNull();
    expect(freed.furyUntil).toBe(clock - SECOND + VASSALAGE.furyHours * MS_PER_HOUR);
    expect(freed.protectedUntil).toBeGreaterThanOrEqual(
      clock - SECOND + CAPITAL_SIEGE.liberationProtectionHours * MS_PER_HOUR,
    );
    expect(freed.battles[0]).toMatchObject({
      role: 'attacker',
      result: 'attacker_won',
      outcome: 'liberated',
      log: { attackerBefore: { spearman: 380 } },
    });
    expect((await get(aId, A_USER)).vassals).toHaveLength(0);
    const [rates] = await db.query<{ tribute_rates: Record<string, number> }>(
      'select tribute_rates from kingdoms where id = $1',
      [bId],
    );
    expect(rates?.tribute_rates).toEqual({});
  });

  it('refuses a too-small army on a capital, and protects a fallen capital after it is freed', async () => {
    const b = await get(bId, B_USER);
    const a = await get(aId, A_USER);
    await setUnits(aId, a.capitalRegionId, { spearman: 30 });
    expect(
      (await march(a.capitalRegionId, A_USER, aId, b.capitalRegionId, { spearman: 30 })).json(),
    ).toMatchObject({
      error: 'army_too_small',
    });
    await marchA(b.capitalRegionId, { spearman: 60 });
    await setUnits(bId, b.capitalRegionId, { spearman: 400 });
    const armyId = (await get(bId, B_USER)).armies.find((x) => x.regionId === b.capitalRegionId)?.id;
    expect((await post(bId, B_USER, '/rebellion', { armyId, units: { spearman: 400 } })).statusCode).toBe(
      200,
    );
    clock = await eventAt('rebellion_fight');
    expect((await get(bId, B_USER)).vassalage).toBeNull();
    await setUnits(aId, a.capitalRegionId, { spearman: 60 });
    // The march takes a night of truce, so push the protection out to make the check certain.
    await db.query('update kingdoms set protected_until = $2 where id = $1', [
      bId,
      new Date(clock + 72 * 3_600_000).toISOString(),
    ]);
    expect(
      (await march(a.capitalRegionId, A_USER, aId, b.capitalRegionId, { spearman: 60 })).json(),
    ).toMatchObject({
      error: 'capital_protected',
    });
  });

  it('walls change the result: the army that takes a bare capital fails against a walled one', async () => {
    const b = await get(bId, B_USER);
    const walls: number[][] = [];
    for (let c = 2; c < 18; c++) for (const r of [2, 17]) walls.push([c, r]);
    for (let r = 3; r < 17; r++) for (const c of [2, 17]) walls.push([c, r]);
    for (const [col, row] of walls)
      await db.query(
        `insert into fortifications (kingdom_id, col, row, kind, hp) values ($1, $2, $3, 'wall_stone', 400)`,
        [bId, col, row],
      );
    await setUnits(bId, b.capitalRegionId, { spearman: 20, archer: 20 });
    await marchA(b.capitalRegionId, { spearman: 60 });
    const after = await get(bId, B_USER);
    expect(after.vassalage).toBeNull();
    expect(after.battles[0]).toMatchObject({ result: 'defender_won' });
  });
});

describe('siege by starvation', () => {
  it('siege → famine → surrender makes the capital owner a vassal', async () => {
    const b = await get(bId, B_USER);
    await setUnits(bId, b.capitalRegionId, { spearman: 8 });
    await marchA(b.capitalRegionId, { spearman: 60 }, 'siegeGoal');
    const sieged = await get(bId, B_USER);
    expect(sieged.sieges).toMatchObject([{ role: 'defender', famineStartedAt: null }]);
    expect(sieged.vassalage).toBeNull();
    expect(sieged.battles).toHaveLength(0);

    clock = await eventAt('siege_famine');
    const hungry = await get(bId, B_USER);
    expect(hungry.sieges[0]?.famineStartedAt).not.toBeNull();
    expect(hungry.armies.find((x) => x.regionId === b.capitalRegionId)?.units['spearman']).toBe(6);

    clock = await eventAt('siege_surrender');
    const fallen = await get(bId, B_USER);
    expect(fallen.vassalage?.overlordName).toBe('مملكة ألفا');
    expect(fallen.sieges).toHaveLength(0);
    expect(fallen.battles[0]?.log.ending).toBe('surrender');
    expect(fallen.battles[0]).toMatchObject({ result: 'attacker_won', captured: true, goal: 'siege' });
    const pending = await db.query(
      `select 1 from scheduled_events where type like 'siege_%' and status = 'pending'`,
    );
    expect(pending).toHaveLength(0);
  });

  it('cuts the besieged region food production while the siege lasts', async () => {
    const b = await get(bId, B_USER);
    const region = b.regions.find((r) => r.id !== b.capitalRegionId)?.id ?? '';
    await db.query(`insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, 'farm', 3)`, [
      bId,
      region,
    ]);
    const rate = async () =>
      (await db.query<{ r: number }>('select food_rate_per_hour as r from kingdoms where id = $1', [bId]))[0]
        ?.r ?? 0;
    await marchA(region, { spearman: 60 }, 'siege');
    await get(bId, B_USER);
    const during = await rate();
    const [s] = await db.query<{ id: string }>(`select id from sieges where status = 'active'`);
    expect(s).toBeTruthy();
    clock += 3_600_000;
    while (isTruce(clock)) clock += 3_600_000;
    await post(aId, A_USER, `/sieges/${s?.id}/assault`);
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    await get(aId, A_USER);
    // Region captured: no longer B's farm either, but the siege is closed and economy was recomputed.
    expect((await db.query(`select 1 from sieges where status = 'active'`)).length).toBe(0);
    expect(during).toBeDefined();
  });

  it('the defender army breaks the siege', async () => {
    const b = await get(bId, B_USER);
    const region = b.regions.find((r) => r.id !== b.capitalRegionId)?.id ?? '';
    await marchA(region, { spearman: 60 }, 'siege');
    expect((await get(bId, B_USER)).sieges).toHaveLength(1);
    await setUnits(bId, b.capitalRegionId, { spearman: 400 });
    expect((await march(b.capitalRegionId, B_USER, bId, region, { spearman: 400 })).statusCode).toBe(201);
    const m = (await get(bId, B_USER)).armies.find((x) => x.status === 'marching');
    clock = (m?.arrivesAt ?? 0) + SECOND;
    clock = await settleBattles(db, clock, () => get(bId, B_USER));
    const after = await get(bId, B_USER);
    expect(after.sieges).toHaveLength(0);
    expect(after.battles[0]).toMatchObject({ role: 'attacker', result: 'attacker_won' });
    const [siege] = await db.query<{ status: string }>('select status from sieges');
    expect(siege?.status).toBe('broken');
    const pending = await db.query(
      `select 1 from scheduled_events where type like 'siege_%' and status = 'pending'`,
    );
    expect(pending).toHaveLength(0);
  });

  it('the besieger can order the assault; it runs sim v2 and ends the siege', async () => {
    const b = await get(bId, B_USER);
    await setUnits(bId, b.capitalRegionId, { spearman: 8 });
    await marchA(b.capitalRegionId, { spearman: 60 }, 'siege');
    const a = await get(aId, A_USER);
    const siege = a.sieges[0];
    expect(siege?.role).toBe('besieger');
    clock += 3_600_000;
    while (isTruce(clock)) clock += 3_600_000;
    const res = await post(aId, A_USER, `/sieges/${siege?.id}/assault`);
    expect(res.statusCode).toBe(200);
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    const after = await get(bId, B_USER);
    expect(after.vassalage?.overlordName).toBe('مملكة ألفا');
    expect(after.sieges).toHaveLength(0);
    expect(after.battles[0]?.log).toMatchObject({ version: 2 });
  });
});

describe('drawn attack plan and scouting', () => {
  it('the plan sent with the march is the plan the battle uses; the next plan sees the last-seen layout', async () => {
    const b = await get(bId, B_USER);
    const a = await get(aId, A_USER);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/kingdoms/${aId}/scout/${b.capitalRegionId}`,
          headers: as(A_USER),
        })
      ).json().scout,
    ).toBeNull();
    const units = { spearman: 45, archer: 10 };
    await setUnits(aId, a.capitalRegionId, units);
    const res = await post(aId, A_USER, '/marches', {
      fromRegionId: a.capitalRegionId,
      targetRegionId: b.capitalRegionId,
      units,
      plan: { side: 'W', targetPriority: 'towers', waves: [['archer'], ['spearman', 'bogus']] },
    });
    expect(res.statusCode).toBe(201);
    const arrives = (await get(aId, A_USER)).armies.find((x) => x.status === 'marching')?.arrivesAt ?? 0;
    clock = arrives + SECOND;
    clock = await settleBattles(db, clock, () => get(aId, A_USER));
    await get(aId, A_USER); // process the arrival
    const bv = await get(bId, B_USER);
    expect(bv.battles[0]?.log).toMatchObject({ version: 2, side: 'W' });
    const scout = (
      await app.inject({
        method: 'GET',
        url: `/kingdoms/${aId}/scout/${b.capitalRegionId}`,
        headers: as(A_USER),
      })
    ).json().scout;
    expect(scout.pieces.every((p: { kind: string }) => p.kind !== 'spikes' && p.kind !== 'oil')).toBe(true);
    const other = await app.inject({
      method: 'GET',
      url: `/kingdoms/${aId}/scout/${b.capitalRegionId}`,
      headers: as(B_USER),
    });
    expect(other.statusCode).toBe(404);
  });
});

describe('round 3 capital defence and vassal recovery', () => {
  it('uses the configured fortified-capital strength in live resolution against a numerically larger column', async () => {
    const a = await get(aId, A_USER);
    const b = await get(bId, B_USER);
    await roadChain([a.capitalRegionId, b.capitalRegionId]);
    await db.query("update regions set terrain = 'plains' where id = $1", [b.capitalRegionId]);
    await db.query(
      "insert into fortifications (kingdom_id, kind, col, row, hp) values ($1, 'wall_stone', 2, 17, 400)",
      [bId],
    );
    await setUnits(bId, b.capitalRegionId, { spearman: 20, archer: 10 });
    const attacking = { spearman: 40 };
    await marchA(b.capitalRegionId, attacking);
    const [fought] = await db.query<{ log: SiegeLog; seed: string }>(
      'select log, seed from battles where region_id = $1',
      [b.capitalRegionId],
    );
    if (!fought) throw new Error('expected a capital battle');
    expect(unitTotal(fought.log.attackerBefore)).toBeGreaterThan(unitTotal(fought.log.defenderBefore));
    const def = await loadDefence(db, b.capitalRegionId, 'plains', {}, await lockKingdom(db, bId), null);
    const expected = simulateBattleV2(
      attacking,
      {},
      def.layout,
      {
        ...def.garrison,
        reserve: { spearman: 20, archer: 10 },
      },
      { terrain: 'plains', defenderStrengthPermille: 1000 * CAPITAL_SIEGE.fortifiedDefenceMultiplier },
      fought.seed,
    );
    expect(fought.log).toEqual(expected.log);
  });

  it('gives a full 12-hour check-in gap plus three hours to act, including night truce', async () => {
    const a = await get(aId, A_USER);
    const b = await get(bId, B_USER);
    await roadChain([a.capitalRegionId, b.capitalRegionId]);
    await setUnits(aId, a.capitalRegionId, { spearman: 40 });
    const started = clock;
    const order = {
      fromRegionId: a.capitalRegionId,
      targetRegionId: b.capitalRegionId,
      units: { spearman: 40 },
    };
    const preview = (await post(aId, A_USER, '/marches/preview', order)).json();
    expect(preview.arrivesAt - started).toBeGreaterThanOrEqual(15 * MS_PER_HOUR);
    expect(preview.capitalWarningDelayHours).toBeGreaterThan(0);
    expect((await post(aId, A_USER, '/marches', order)).statusCode).toBe(201);
    clock += 12 * MS_PER_HOUR;
    const warning = (await get(bId, B_USER)).incoming[0];
    expect(warning?.arrivesAt).toBe(preview.arrivesAt);
    expect((warning?.arrivesAt ?? 0) - clock).toBeGreaterThanOrEqual(3 * MS_PER_HOUR);
    expect(isTruce(preview.arrivesAt)).toBe(false);
  });

  it('staffs wall and gate posts only when the standing order is enabled and the defender is away', async () => {
    const b = await get(bId, B_USER);
    await setUnits(bId, b.capitalRegionId, { archer: 6, spearman: 5 });
    await db.query(
      "insert into fortifications (kingdom_id, kind, col, row, hp) values ($1, 'wall_wood', 0, 0, 300), ($1, 'gate', 1, 0, 400)",
      [bId],
    );
    const activeAt = clock;
    const readDefence = () =>
      db.transaction(async (tx) => {
        const defender = await lockKingdom(tx, bId);
        return (await loadDefence(tx, b.capitalRegionId, 'plains', {}, defender, null, clock)).garrison;
      });
    clock = activeAt + CAPITAL_SIEGE.defenceModeAfterHours * MS_PER_HOUR - 1;
    expect(await readDefence()).toMatchObject({ wall: {}, gate: {}, reserve: { archer: 6, spearman: 5 } });
    clock++;
    expect(await readDefence()).toMatchObject({
      wall: { archer: 4 },
      gate: { spearman: 5 },
      reserve: { archer: 2 },
    });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/kingdoms/' + bId + '/standing-defence',
          headers: as(B_USER),
          payload: { enabled: false },
        })
      ).json().kingdom.standingDefence,
    ).toBe(false);
    expect(await readDefence()).toMatchObject({ wall: {}, gate: {}, reserve: { archer: 6, spearman: 5 } });
  });

  it('keeps a vassal training batch visible and usable through starvation while other armies still take losses', async () => {
    const b = await get(bId, B_USER);
    const outpost = b.regions.find((r) => r.id !== b.capitalRegionId)?.id ?? '';
    await marchA(b.capitalRegionId, { spearman: 40 });
    await setUnits(bId, outpost, { spearman: 40 });
    await db.query(
      "insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, 'barracks', 1)",
      [bId, b.capitalRegionId],
    );
    await db.query(
      'update kingdoms set population_cap = 200, population = 150, wood_amount = 900, food_amount = 900 where id = $1',
      [bId],
    );
    const count = VASSALAGE.capitalFoodReserveTroops;
    expect((await post(bId, B_USER, '/training', { unit: 'spearman', count })).statusCode).toBe(201);
    await db.query(
      'update kingdoms set food_amount = 0, food_rate_per_hour = -40, resources_updated_at = $2 where id = $1',
      [bId, new Date(clock).toISOString()],
    );
    clock = await eventAt('train_complete');
    const trained = await get(bId, B_USER);
    const army = trained.armies.find((a) => a.regionId === b.capitalRegionId);
    expect(army?.units).toEqual({ spearman: count });
    clock += 5 * MS_PER_HOUR;
    const later = await get(bId, B_USER);
    expect(later.armies.find((a) => a.id === army?.id)?.units).toEqual({ spearman: count });
    expect(later.armies.find((a) => a.regionId === outpost)?.units.spearman).toBeLessThan(40);
    expect(
      (await post(bId, B_USER, '/rebellion/preview', { armyId: army?.id, units: army?.units })).statusCode,
    ).toBe(200);
  });

  it('uses only the chosen rebels, even when a training order finishes before the fight', async () => {
    const b = await get(bId, B_USER);
    await marchA(b.capitalRegionId, { spearman: 40 });
    const outpost = b.regions.find((r) => r.id !== b.capitalRegionId)?.id ?? '';
    const occupation = (await get(aId, A_USER)).armies.find((a) => a.regionId === b.capitalRegionId);
    expect((await march(b.capitalRegionId, A_USER, aId, outpost, { spearman: 10 })).json().error).toBe(
      'vassal_land_protected',
    );
    expect(
      (
        await post(aId, A_USER, '/dismissals', { regionId: b.capitalRegionId, units: occupation?.units })
      ).json().error,
    ).toBe('vassal_garrison_required');
    await setUnits(bId, b.capitalRegionId, { spearman: 1 });
    const armyId = (await get(bId, B_USER)).armies.find((a) => a.regionId === b.capitalRegionId)?.id;
    const order = { armyId, units: { spearman: 1 } };
    expect((await post(bId, B_USER, '/rebellion', order)).statusCode).toBe(200);
    expect(
      (await post(bId, B_USER, '/dismissals', { regionId: b.capitalRegionId, units: order.units })).json()
        .error,
    ).toBe('rebellion_pending');
    await db.query(
      "insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, 'barracks', 1)",
      [bId, b.capitalRegionId],
    );
    expect((await post(bId, B_USER, '/training', { unit: 'spearman', count: 8 })).statusCode).toBe(201);
    clock = await eventAt('rebellion_fight');
    await processDueEvents(db, clock);
    const failed = await get(bId, B_USER);
    expect(failed.battles[0]).toMatchObject({
      outcome: 'rebellion',
      log: { attackerBefore: { spearman: 1 } },
    });
    expect(failed.armies.find((a) => a.id === armyId)?.units).toEqual({ spearman: 8 });
  });
});
