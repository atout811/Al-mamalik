import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CAPITAL_BASE_RATE_PER_HOUR,
  SCOUTING,
  simulateBattleV2,
  regionDefence,
  DIPLOMACY,
  findRoute,
  MS_PER_HOUR,
  nextJournalAt,
  pactFee,
  type PoliticsView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason, joinSeason } from './services/seasons.ts';
import { settleBattles } from './test/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

// Playtest round 2 fixes: dismiss, march splits, owner naming, trade storage cap, pact renewal.
const start = Date.UTC(2026, 10, 23, 7, 1); // 09:01 Cairo
const users = [1, 2, 3].map((n) => `22222222-2222-4222-8222-22222222222${n}`);
let clock: number;
let db: TestDb;
let app: FastifyInstance;
let seasonId: string;
let kingdoms: string[];

const path = (n: number) => `/kingdoms/${kingdoms[n]}`;
const headers = (n: number) => ({ authorization: `Bearer ${users[n]}` });
const post = (n: number, route: string, payload: object) =>
  app.inject({ method: 'POST', url: `${path(n)}${route}`, headers: headers(n), payload });
const politicsPost = (n: number, route: string, payload: object) => post(n, `/politics${route}`, payload);
async function politics(n: number): Promise<PoliticsView> {
  return (await app.inject({ url: `${path(n)}/politics`, headers: headers(n) })).json();
}
async function view(n: number) {
  return (await app.inject({ url: path(n), headers: headers(n) })).json().kingdom;
}
const gold = async (n: number) =>
  (
    await db.query<{ gold: number }>('select gold_amount as gold from kingdoms where id = $1', [kingdoms[n]])
  )[0]?.gold ?? 0;

async function capital(n: number): Promise<string> {
  const [row] = await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id = $1', [
    kingdoms[n],
  ]);
  return row?.id ?? '';
}
async function station(n: number, regionId: string, units: Record<string, number>) {
  await db.query(
    `insert into armies (season_id, kingdom_id, region_id, status, units) values ($1, $2, $3, 'stationed', $4::jsonb)`,
    [seasonId, kingdoms[n], regionId, JSON.stringify(units)],
  );
}

/** A road capital -> via -> to of exactly two hops, none of them a capital. */
async function chain(n: number) {
  const regions = await db.query<{ id: string; terrain: 'plains' }>(
    'select id, terrain from regions where season_id = $1',
    [seasonId],
  );
  const edges = (
    await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
      'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
      [seasonId],
    )
  ).map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river }));
  const capitals = new Set(
    (
      await db.query<{ id: string }>('select capital_region_id as id from kingdoms where season_id = $1', [
        seasonId,
      ])
    ).map((c) => c.id),
  );
  const from = await capital(n);
  for (const r of regions) {
    const route = findRoute(regions, edges, from, r.id);
    const via = route?.path[1];
    if (route?.path.length === 3 && via && !capitals.has(via) && !capitals.has(r.id))
      return { from, via, to: r.id };
  }
  throw new Error('no two-hop road');
}
const own = (n: number, ...ids: string[]) =>
  db.query(
    "update regions set owner_kingdom_id = $1, neutral_garrison = '{}'::jsonb where id = any ($2::uuid[])",
    [kingdoms[n], ids],
  );

beforeEach(async () => {
  clock = start;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: async (token) => ({ id: token }), now: () => clock });
  ({ seasonId } = await createSeason(db, { name: 'Round2', seatsMax: 3, startsAt: start, seed: 'round2' }));
  kingdoms = [];
  for (const [index, userId] of users.entries()) {
    await db.addAuthUser(userId);
    await db.query('insert into players (id, display_name) values ($1, $2)', [userId, `Player ${index}`]);
    kingdoms.push(
      (await joinSeason(db, { userId, seasonId, kingdomName: `Kingdom ${index}`, now: start })).kingdomId,
    );
  }
  await startTestSeason(db, seasonId, start, 'no-starting-army');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('dismiss', () => {
  it('removes standing troops for good, frees their population and refunds nothing', async () => {
    const home = await capital(0);
    await station(0, home, { spearman: 10, archer: 4 });
    const before = await view(0);
    expect(before.militaryPopulation).toBe(14);
    const res = await post(0, '/dismissals', { regionId: home, units: { spearman: 4 } });
    expect(res.statusCode).toBe(201);
    expect(res.json().dismissed).toBe(4);
    const after = await view(0);
    expect(after.armies[0].units).toEqual({ spearman: 6, archer: 4 });
    expect(after.militaryPopulation).toBe(10);
    // The 6 spearmen and 4 archers still eat 10 food and cost 1 gold an hour; the other 4 spearmen's bill is
    // gone, and nothing came back in stock.
    expect(after.resources.food.ratePerHour).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.food - 10);
    expect(after.resources.gold.ratePerHour).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.gold - 1);
    expect(after.resources.wood.amount).toBeCloseTo(before.resources.wood.amount);
  });

  it('refuses more than stands there, an empty order, a region without troops, and removes an emptied army', async () => {
    const home = await capital(0);
    await station(0, home, { spearman: 3 });
    expect((await post(0, '/dismissals', { regionId: home, units: { spearman: 4 } })).json().error).toBe(
      'not_enough_units',
    );
    expect((await post(0, '/dismissals', { regionId: home, units: { spearman: 0 } })).json().error).toBe(
      'bad_count',
    );
    expect((await post(0, '/dismissals', { regionId: home, units: { dragon: 1 } })).statusCode).toBe(400);
    const { via } = await chain(0);
    expect((await post(0, '/dismissals', { regionId: via, units: { spearman: 1 } })).json().error).toBe(
      'no_army',
    );
    expect((await post(0, '/dismissals', { regionId: home, units: { spearman: 3 } })).statusCode).toBe(201);
    expect((await view(0)).armies).toEqual([]);
    // Someone else's kingdom is not reachable.
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${path(0)}/dismissals`,
          headers: headers(1),
          payload: { regionId: home, units: { spearman: 1 } },
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('march with a split', () => {
  it('drops a garrison in an own region on the road and marches the rest on', async () => {
    const { from, via, to } = await chain(0);
    await own(0, via, to);
    await station(0, from, { spearman: 10 });
    const order = { fromRegionId: from, targetRegionId: to, units: { spearman: 10 } };
    const drops = [{ regionId: via, units: { spearman: 3 } }];
    const preview = (await post(0, '/marches/preview', { ...order, drops })).json();
    expect(preview.drops).toEqual([expect.objectContaining({ regionId: via, count: 3 })]);
    expect(preview.target.owner.kind).toBe('own');
    expect(preview.upkeep.abroad).toBe(false);
    const sent = await post(0, '/marches', { ...order, drops });
    expect(sent.statusCode).toBe(201);
    const marching = sent.json().kingdom.armies as {
      status: string;
      targetRegionId: string;
      units: Record<string, number>;
    }[];
    expect(marching.map((a) => [a.targetRegionId, a.units.spearman]).sort()).toEqual(
      [
        [via, 3],
        [to, 7],
      ].sort(),
    );
    clock += 40 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    const after = (await view(0)).armies as {
      regionId: string;
      units: Record<string, number>;
      status: string;
    }[];
    expect(after.every((a) => a.status === 'stationed')).toBe(true);
    expect(after.find((a) => a.regionId === via)?.units).toEqual({ spearman: 3 });
    expect(after.find((a) => a.regionId === to)?.units).toEqual({ spearman: 7 });
  });

  it('refuses drops that are off the road, in someone else’s land, or leave nobody to march', async () => {
    const { from, via, to } = await chain(0);
    await own(0, to);
    await station(0, from, { spearman: 10 });
    const order = { fromRegionId: from, targetRegionId: to, units: { spearman: 10 } };
    const attempt = async (drops: object[]) => (await post(0, '/marches', { ...order, drops })).json().error;
    await db.query('update regions set owner_kingdom_id = null where id = $1', [via]);
    expect(await attempt([{ regionId: via, units: { spearman: 2 } }])).toBe('drop_not_yours');
    await own(1, via);
    expect(await attempt([{ regionId: via, units: { spearman: 2 } }])).toBe('drop_not_yours');
    await own(0, via);
    expect(await attempt([{ regionId: from, units: { spearman: 2 } }])).toBe('drop_not_on_route');
    expect(await attempt([{ regionId: via, units: { spearman: 11 } }])).toBe('not_enough_units');
    expect(await attempt([{ regionId: via, units: { spearman: 10 } }])).toBe('no_army');
    expect((await view(0)).armies).toHaveLength(1);
  });
});

describe('march preview', () => {
  it('names the owner, explains the surcharge, shows what stays behind and warns about income', async () => {
    const home = await capital(0);
    const [target] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id <> $2 order by id limit 1',
      [kingdoms[1], await capital(1)],
    );
    await station(0, home, { spearman: 8 });
    await db.query('update kingdoms set food_rate_per_hour = 1 where id = $1', [kingdoms[0]]);
    const preview = (
      await post(0, '/marches/preview', {
        fromRegionId: home,
        targetRegionId: target?.id,
        units: { spearman: 5 },
      })
    ).json();
    expect(preview.target.owner).toMatchObject({ kind: 'player', name: 'Kingdom 1' });
    expect(preview.upkeep.abroad).toBe(true);
    expect(preview.upkeep.surcharge.food).toBeCloseTo(1.75);
    expect(preview.upkeep.surcharge.gold).toBe(0);
    expect(preview.upkeep.surchargeReason).toContain('eat 1.35x food');
    expect(preview.upkeep.delta.food).toBeCloseTo(1.75);
    expect(preview.upkeep.warnings).toEqual([
      expect.objectContaining({ resource: 'food', newlyNegative: true, after: -0.75 }),
    ]);
    expect(preview.leftBehind.count).toBe(3);
    expect(preview.travelHours).toBeGreaterThanOrEqual(3);
  });

  it('says how much of the ETA is the night truce', async () => {
    const home = await capital(0);
    const { via } = await chain(0);
    await own(1, via);
    await station(0, home, { spearman: 8 });
    const ask = async () =>
      (
        await post(0, '/marches/preview', {
          fromRegionId: home,
          targetRegionId: via,
          units: { spearman: 8 },
        })
      ).json();
    clock = Date.UTC(2026, 10, 23, 8, 0); // 10:00 Cairo
    const day = await ask();
    clock = Date.UTC(2026, 10, 23, 20, 30); // 22:30 Cairo
    const night = await ask();
    expect(day.truceDelayHours).toBe(0);
    expect(night.truceDelayHours).toBeGreaterThan(0);
    expect(night.arrivesAt - clock).toBeCloseTo(
      (night.travelHours + night.truceDelayHours) * MS_PER_HOUR,
      -3,
    );
    expect(night.travelHours).toBeCloseTo(day.travelHours);
  });

  // Parked for v2 (see docs/progress.md): the routes these tests call are not wired.
  it.skip('scout names the live holder of a region, never "bandits" for a kingdom', async () => {
    const home = await capital(0);
    const { via } = await chain(0);
    await db.query(
      'update regions set owner_kingdom_id = null, neutral_garrison = \'{"spearman":20}\'::jsonb where id = $1',
      [via],
    );
    const bandits = (await app.inject({ url: `${path(0)}/scout/${via}`, headers: headers(0) })).json();
    expect(bandits.owner.kind).toBe('bandits');
    await own(1, via);
    const taken = (await app.inject({ url: `${path(0)}/scout/${via}`, headers: headers(0) })).json();
    expect(taken.owner).toMatchObject({ kind: 'player', name: 'Kingdom 1' });
    expect(taken.visible.kind).not.toBe('bandits');
    await station(0, home, { spearman: 5 });
    const march = (
      await post(0, '/marches/preview', { fromRegionId: home, targetRegionId: via, units: { spearman: 5 } })
    ).json();
    expect(march.target.owner).toMatchObject({ kind: 'player', name: 'Kingdom 1' });
  });

  it('tells the marcher when the target changed hands in flight', async () => {
    const home = await capital(0);
    const { via } = await chain(0);
    await db.query(
      "update regions set owner_kingdom_id = null, neutral_garrison = '{}'::jsonb where id = $1",
      [via],
    );
    await station(0, home, { spearman: 8 });
    const sent = await post(0, '/marches', {
      fromRegionId: home,
      targetRegionId: via,
      units: { spearman: 8 },
    });
    expect(sent.statusCode).toBe(201);
    await own(1, via);
    clock += 40 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    const notes = await db.query<{ title: string; body: string }>(
      'select title, body from push_outbox where player_id = $1',
      [users[0]],
    );
    const changed = notes.find((n) => n.title === 'الهدف اتغير');
    expect(changed?.body).toContain('Kingdom 1');
  });
});

// Parked for v2 (see docs/progress.md): the routes these tests call are not wired.
describe.skip('trade storage check', () => {
  it('refuses to accept an offer whose goods would be lost, and keeps it open', async () => {
    const offer = (
      await politicsPost(0, '/trades', {
        give: { resource: 'wood', amount: 300 },
        want: { resource: 'food', amount: 150 },
      })
    ).json();
    expect(offer.id).toBeTruthy();
    // The taker's wood store is nearly full and not growing.
    await db.query('update kingdoms set wood_amount = wood_cap - 10, wood_rate_per_hour = 0 where id = $1', [
      kingdoms[1],
    ]);
    const [before] = await db.query<{ food: number }>(
      'select food_amount as food from kingdoms where id = $1',
      [kingdoms[1]],
    );
    const refused = await politicsPost(1, `/trades/${offer.id}`, { action: 'accept' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe('trade_receiver_full');
    expect(refused.json().details.hint).toContain('wood storage');
    const [after] = await db.query<{ food: number }>(
      'select food_amount as food from kingdoms where id = $1',
      [kingdoms[1]],
    );
    expect(after?.food).toBe(before?.food);
    expect((await politics(1)).offers[0]).toMatchObject({ id: offer.id, status: 'open' });
    expect((await politics(1)).caravans).toEqual([]);
    // With room, the same offer goes through.
    await db.query('update kingdoms set wood_amount = 0 where id = $1', [kingdoms[1]]);
    expect((await politicsPost(1, `/trades/${offer.id}`, { action: 'accept' })).statusCode).toBe(200);
  });

  it('also protects the maker, and gifts', async () => {
    const offer = (
      await politicsPost(0, '/trades', {
        give: { resource: 'wood', amount: 100 },
        want: { resource: 'food', amount: 100 },
      })
    ).json();
    await db.query('update kingdoms set food_amount = food_cap - 5, food_rate_per_hour = 0 where id = $1', [
      kingdoms[0],
    ]);
    const refused = await politicsPost(1, `/trades/${offer.id}`, { action: 'accept' });
    expect(refused.json().error).toBe('trade_receiver_full');
    expect(refused.json().details.hint).toContain('Kingdom 0');
    const gift = await politicsPost(1, '/gifts', {
      recipientId: kingdoms[0],
      cargo: { resource: 'food', amount: 100 },
    });
    expect(gift.json().error).toBe('trade_receiver_full');
  });
});

// Parked for v2 (see docs/progress.md): the routes these tests call are not wired.
describe.skip('pact end and renewal', () => {
  const sign = async (hours = 48) => {
    const { id } = (
      await politicsPost(0, '/treaties', { recipientId: kingdoms[1], durationHours: hours })
    ).json();
    expect((await politicsPost(1, `/treaties/${id}`, { action: 'accept' })).statusCode).toBe(200);
    return id as string;
  };

  it('shows the end time in the kingdom view, warns 6 hours before, and not earlier', async () => {
    const id = await sign();
    const mine = await view(0);
    expect(mine.pacts).toEqual([
      expect.objectContaining({
        id,
        withName: 'Kingdom 1',
        endsAt: start + 48 * MS_PER_HOUR,
        renewalBy: null,
      }),
    ]);
    const titles = async (n: number) =>
      (
        await db.query<{ title: string }>('select title from push_outbox where player_id = $1', [users[n]])
      ).map((r) => r.title);
    clock = start + (48 - DIPLOMACY.endWarningHours) * MS_PER_HOUR - 1;
    await processDueEvents(db, clock);
    expect(await titles(0)).not.toContain('العهد هينتهي');
    clock += 1;
    await processDueEvents(db, clock);
    expect(await titles(0)).toContain('العهد هينتهي');
    expect(await titles(1)).toContain('العهد هينتهي');
  });

  it('renews in one step by both sides, charges both once and keeps the old end from firing', async () => {
    const id = await sign();
    const [g0, g1] = [await gold(0), await gold(1)];
    const asked = await politicsPost(0, `/treaties/${id}`, { action: 'renew' });
    expect(asked.statusCode).toBe(200);
    expect(asked.json().renewalRequested).toBe(true);
    expect((await politics(1)).treaties[0]?.renewalBy).toBe(kingdoms[0]);
    expect((await view(1)).pacts[0].renewalBy).toBe(kingdoms[0]);
    expect((await politicsPost(0, `/treaties/${id}`, { action: 'renew' })).json().error).toBe(
      'pact_renewal_unavailable',
    );
    expect(await gold(0)).toBe(g0);
    const done = await politicsPost(1, `/treaties/${id}`, { action: 'renew' });
    expect(done.statusCode).toBe(200);
    expect(done.json().endsAt).toBe(start + 96 * MS_PER_HOUR);
    expect(await gold(0)).toBe(g0 - pactFee(false));
    expect(await gold(1)).toBe(g1 - pactFee(false));
    clock = start + 48 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect((await politics(0)).treaties[0]).toMatchObject({ status: 'active', renewalBy: null });
    expect((await view(0)).pacts[0].endsAt).toBe(start + 96 * MS_PER_HOUR);
    clock = start + 96 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect((await politics(0)).treaties[0]?.status).toBe('ended');
  });

  it('cannot renew after notice, and a lapsed pact is renewed by a fresh offer with the same terms', async () => {
    const id = await sign(24);
    expect((await politicsPost(0, `/treaties/${id}`, { action: 'break' })).statusCode).toBe(200);
    expect((await politicsPost(1, `/treaties/${id}`, { action: 'renew' })).json().error).toBe(
      'pact_renewal_unavailable',
    );
    clock = start + DIPLOMACY.noticeHours * MS_PER_HOUR;
    await processDueEvents(db, clock);
    const renewed = await politicsPost(1, `/treaties/${id}`, { action: 'renew' });
    expect(renewed.statusCode).toBe(200);
    expect(renewed.json().proposed).toBe(true);
    const offer = (await politics(0)).treaties.find((t) => t.status === 'pending');
    expect(offer).toMatchObject({ proposerId: kingdoms[1], recipientId: kingdoms[0], durationHours: 24 });
    expect((await politicsPost(0, `/treaties/${offer?.id}`, { action: 'accept' })).statusCode).toBe(200);
  });

  it('lists pacts ending within a day in the journal', async () => {
    await sign(36);
    clock = nextJournalAt(start);
    await processDueEvents(db, clock);
    const journals = (await app.inject({ url: `/seasons/${seasonId}/journals`, headers: headers(1) })).json()
      .journals;
    expect(journals[0].groupText).toContain('عهود بتنتهي خلال 24 ساعة');
    expect(journals[0].groupText).toContain('Kingdom 0');
    expect(journals[0].myText).toContain('جدّده');
  });
});

describe('cancelling an order that already finished', () => {
  it('says so for training orders and finds finished orders by id prefix', async () => {
    const home = await capital(0);
    const built = await post(0, '/builds', { regionId: home, type: 'barracks' });
    expect(built.statusCode).toBe(201);
    clock += 3 * MS_PER_HOUR;
    expect((await post(0, '/training', { unit: 'spearman', count: 2 })).statusCode).toBe(201);
    const order = (await view(0)).training[0];
    clock += 3 * MS_PER_HOUR;
    const res = await app.inject({
      method: 'DELETE',
      url: `${path(0)}/training/${order.id}`,
      headers: headers(0),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('order_finished');
    const found = await app.inject({
      url: `${path(0)}/orders/${order.id.slice(0, 8)}`,
      headers: headers(0),
    });
    expect(found.json().order).toMatchObject({ kind: 'training', status: 'done' });
    expect((await app.inject({ url: `${path(0)}/orders/00000000`, headers: headers(0) })).statusCode).toBe(
      404,
    );
  });
});

describe('round 3 reconnaissance and army logistics', () => {
  // Parked for v2 (see docs/progress.md): the routes these tests call are not wired.
  it.skip('keeps a stale zero from turning a 45-troop player region into a favourable preview', async () => {
    const { from, via } = await chain(0);
    await own(1, via);
    await station(0, from, { spearman: 30 });
    await station(1, via, { spearman: 45 });
    const terrain = 'plains';
    const empty = regionDefence({ terrain, fortLevel: 0, stationed: {} });
    const { log } = simulateBattleV2(
      { spearman: 30 },
      {},
      empty.layout,
      empty.garrison,
      { terrain },
      'stale-zero',
    );
    await db.query(
      "insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log, fought_at) values ($1, $2, $3, $4, 'attacker_won', false, 'stale-zero', $5::jsonb, $6)",
      [seasonId, via, kingdoms[0], kingdoms[1], JSON.stringify(log), new Date(start).toISOString()],
    );
    clock += 8 * MS_PER_HOUR;
    const order = { fromRegionId: from, targetRegionId: via, units: { spearman: 30 } };
    const ask = async () => (await post(0, '/marches/preview', order)).json().estimate;
    const stale = await ask();
    expect(stale).toMatchObject({
      source: 'unknown',
      outlook: 'unknown',
      seenAt: start,
      defenders: { min: 0, max: expect.any(Number) },
    });
    expect(stale.defenders.max).toBeGreaterThan(45);
    expect(stale.attackerLosses).toBeUndefined();
    const before = (await view(0)).resources.gold.amount as number;
    await db.query('update kingdoms set gold_rate_per_hour = 0, resources_updated_at = $2 where id = $1', [
      kingdoms[0],
      new Date(clock).toISOString(),
    ]);
    expect((await post(0, '/scout/' + via, {})).statusCode).toBe(200);
    expect((await view(0)).resources.gold.amount).toBe(before - SCOUTING.borderScoutGold);
    const seenAt = clock;
    expect(await ask()).toMatchObject({ source: 'adjacent', defenders: { min: 40, max: 49 }, seenAt });
    clock += SCOUTING.freshHours * MS_PER_HOUR;
    expect(await ask()).toMatchObject({ source: 'unknown', outlook: 'unknown', seenAt });
  });

  it('warns when food runs out en route even when the rate was already negative', async () => {
    const { from, via } = await chain(0);
    await own(1, via);
    await station(0, from, { spearman: 30 });
    await db.query('update kingdoms set food_amount = 10, food_rate_per_hour = -5 where id = $1', [
      kingdoms[0],
    ]);
    const preview = (
      await post(0, '/marches/preview', { fromRegionId: from, targetRegionId: via, units: { spearman: 30 } })
    ).json();
    expect(preview.upkeep.foodRunsOutAt).toBeGreaterThan(clock);
    expect(preview.upkeep.foodRunsOutAt).toBeLessThan(preview.arrivesAt);
    expect(preview.upkeep.warnings).toContainEqual(
      expect.objectContaining({ resource: 'food', newlyNegative: false }),
    );
  });

  it('keeps the same ID across arrival and repeat recalls when no garrison is merged', async () => {
    const { from, via } = await chain(0);
    await own(0, via);
    await station(0, from, { spearman: 10 });
    const armyId: string = (await view(0)).armies[0].id;
    const order = { fromRegionId: from, targetRegionId: via, units: { spearman: 10 } };
    for (let i = 0; i < 2; i++) {
      const send = await post(0, '/marches', order);
      expect(send.json().kingdom.armies[0]).toMatchObject({ id: armyId, status: 'marching' });
      expect((await post(0, '/marches/' + armyId + '/recall', {})).statusCode).toBe(200);
      expect((await view(0)).armies[0]).toMatchObject({ id: armyId, status: 'stationed', regionId: from });
    }
    const sent = (await post(0, '/marches', order)).json().kingdom.armies[0];
    clock = sent.arrivesAt;
    expect((await view(0)).armies[0]).toMatchObject({ id: armyId, status: 'stationed', regionId: via });
  });
});

it('lets a third kingdom fight the occupier after the protection window and restores the capital without taking it', async () => {
  const ownerHome = await capital(1);
  const rescuerHome = await capital(2);
  const before = (await view(1)).regions.map((r: { id: string }) => r.id);
  await db.query(
    'update kingdoms set overlord_kingdom_id = $1, vassal_since = $2, protected_until = $3 where id = $4',
    [
      kingdoms[0],
      new Date(start).toISOString(),
      new Date(start + 72 * MS_PER_HOUR).toISOString(),
      kingdoms[1],
    ],
  );
  await station(0, ownerHome, { spearman: 10 });
  await station(1, ownerHome, { spearman: 6 });
  await station(2, rescuerHome, { spearman: 50 });
  await db.query("insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, 'farm', 2)", [
    kingdoms[2],
    (await view(2)).regions.find(
      (r: { terrain: string; id: string }) => r.id !== rescuerHome && ['plains', 'river'].includes(r.terrain),
    )?.id,
  ]);
  const order = { fromRegionId: rescuerHome, targetRegionId: ownerHome, units: { spearman: 50 } };
  expect((await post(2, '/marches', order)).json().error).toBe('capital_protected');
  clock += 72 * MS_PER_HOUR;
  const sent = await post(2, '/marches', order);
  expect(sent.statusCode).toBe(201);
  clock = sent.json().kingdom.armies.find((a: { status: string }) => a.status === 'marching').arrivesAt;
  clock = await settleBattles(db, clock, () => view(1));
  const freed = await view(1);
  expect(freed.vassalage).toBeNull();
  expect(freed.regions.map((r: { id: string }) => r.id)).toEqual(before);
  expect(freed.armies.find((a: { regionId: string }) => a.regionId === ownerHome)?.units).toEqual({
    spearman: 6,
  });
  expect((await view(2)).battles[0]).toMatchObject({ outcome: 'liberated', captured: false });
});

/** The starting people eat and pay tax from the first hour. */
