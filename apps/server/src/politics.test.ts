import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DIPLOMACY, MS_PER_HOUR, nextJournalAt, pactFee, type PoliticsView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason, joinSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const start = Date.UTC(2026, 10, 23, 7, 1);
const users = [1, 2, 3].map((n) => `11111111-1111-4111-8111-11111111111${n}`);
let clock: number;
let db: TestDb;
let app: FastifyInstance;
let seasonId: string;
let kingdoms: string[];

const path = (n: number) => `/kingdoms/${kingdoms[n]}`;
const headers = (n: number) => ({ authorization: `Bearer ${users[n]}` });
const post = (n: number, route: string, payload: object) =>
  app.inject({ method: 'POST', url: `${path(n)}/politics${route}`, headers: headers(n), payload });
async function politics(n: number): Promise<PoliticsView> {
  return (await app.inject({ url: `${path(n)}/politics`, headers: headers(n) })).json();
}
const stock = (n: number) =>
  db.query<{ gold: number; stone: number; iron: number; wood: number; stone_rate_per_hour: number }>(
    'select gold_amount as gold, stone_amount as stone, iron_amount as iron, wood_amount as wood, stone_rate_per_hour from kingdoms where id = $1',
    [kingdoms[n]],
  );
const propose = (from = 0, to = 1) =>
  post(from, '/treaties', { recipientId: kingdoms[to], durationHours: 48 });

beforeEach(async () => {
  clock = start;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: async (token) => ({ id: token }), now: () => clock });
  ({ seasonId } = await createSeason(db, { name: 'Diplomacy', seatsMax: 3, startsAt: start, seed: 'pacts' }));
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

describe('politics API', () => {
  it('requires the two pact parties, charges both once and ends a pact after notice', async () => {
    expect((await app.inject({ url: `${path(0)}/politics`, headers: headers(1) })).statusCode).toBe(404);
    expect((await propose(0, 0)).json().error).toBe('same_kingdom');
    const offered = await propose();
    expect(offered.statusCode).toBe(201);
    const rejected = offered.json().id;
    expect((await propose(1, 0)).json().error).toBe('pact_exists');
    expect((await post(0, `/treaties/${rejected}`, { action: 'accept' })).statusCode).toBe(404);
    expect((await post(2, `/treaties/${rejected}`, { action: 'accept' })).statusCode).toBe(404);
    expect((await post(1, `/treaties/${rejected}`, { action: 'reject' })).statusCode).toBe(200);
    const { id } = (await propose()).json();
    const before = await Promise.all([stock(0), stock(1)]);
    expect((await post(1, `/treaties/${id}`, { action: 'accept' })).statusCode).toBe(200);
    expect((await post(1, `/treaties/${id}`, { action: 'accept' })).json().error).toBe('pact_unavailable');
    expect((await stock(0))[0]?.gold).toBe((before[0][0]?.gold ?? 0) - pactFee(false));
    expect((await stock(1))[0]?.gold).toBe((before[1][0]?.gold ?? 0) - pactFee(false));
    const notice = await post(0, `/treaties/${id}`, { action: 'break' });
    expect(notice.json().endsAt).toBe(start + DIPLOMACY.noticeHours * MS_PER_HOUR);
    expect((await politics(1)).treaties[0]).toMatchObject({ id, status: 'active', noticeBy: kingdoms[0] });
    expect((await politics(2)).treaties).toEqual([]);
    clock = notice.json().endsAt;
    expect((await politics(1)).treaties.find((t) => t.id === id)).toMatchObject({ status: 'ended' });
    expect((await politics(1)).kingdoms.every((k) => k.oathbreakerUntil === null)).toBe(true);
    clock = nextJournalAt(start);
    await processDueEvents(db, clock);
    const journals = (await app.inject({ url: `/seasons/${seasonId}/journals`, headers: headers(1) })).json()
      .journals;
    expect(journals[0].groupText).toContain('انتهى عهد عدم الاعتداء');
    expect(journals[0].groupText).toContain('عقدوا عهد عدم اعتداء');
  });

  it('requires explicit betrayal, marks the attacker, doubles fees, and restores satisfaction', async () => {
    const { id } = (await propose()).json();
    expect((await post(1, `/treaties/${id}`, { action: 'accept' })).statusCode).toBe(200);
    const ordinaryStoneRate = (await stock(0))[0]?.stone_rate_per_hour ?? 0;
    const [source] = await db.query<{ id: string }>(
      'select capital_region_id as id from kingdoms where id = $1',
      [kingdoms[0]],
    );
    const [target] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id <> (select capital_region_id from kingdoms where id = $1) order by id limit 1',
      [kingdoms[1]],
    );
    await db.query(
      `insert into armies (season_id, kingdom_id, region_id, status, units)
       values ($1, $2, $3, 'stationed', '{"spearman":8}')`,
      [seasonId, kingdoms[0], source?.id],
    );
    const order = { fromRegionId: source?.id, targetRegionId: target?.id, units: { spearman: 5 } };
    const march = (payload: object, preview = false) =>
      app.inject({
        method: 'POST',
        url: `${path(0)}/marches${preview ? '/preview' : ''}`,
        headers: headers(0),
        payload,
      });
    expect((await march(order, true)).json().breakPactId).toBe(id);
    expect((await march(order)).json().error).toBe('pact_confirmation_required');
    expect((await politics(1)).treaties[0]?.status).toBe('active');
    expect((await march({ ...order, breakPactId: id })).statusCode).toBe(201);
    const others = await politics(2);
    const attacker = others.kingdoms.find((k) => k.id === kingdoms[0]);
    expect(attacker).toMatchObject({
      satisfaction: 100 - DIPLOMACY.satisfactionLoss,
      oathbreakerUntil: clock + DIPLOMACY.betrayalHours * MS_PER_HOUR,
    });
    expect((await stock(0))[0]?.stone_rate_per_hour).toBeCloseTo(
      ordinaryStoneRate * (1 - DIPLOMACY.satisfactionLoss / 100),
    );
    const world = await app.inject({ url: `/seasons/${seasonId}/map`, headers: headers(2) });
    expect(world.json().map.regions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ownerKingdomId: kingdoms[0],
          oathbreakerUntil: attacker?.oathbreakerUntil,
        }),
      ]),
    );
    expect((await politics(1)).treaties[0]).toMatchObject({ id, status: 'broken', brokenBy: kingdoms[0] });
    const { id: next } = (await propose(0, 2)).json();
    expect((await politics(2)).treaties[0]?.feeGold).toBe(pactFee(true));
    const before = await stock(2);
    expect((await post(2, `/treaties/${next}`, { action: 'accept' })).statusCode).toBe(200);
    expect((await stock(2))[0]?.gold).toBe((before[0]?.gold ?? 0) - pactFee(true));
    clock += DIPLOMACY.betrayalHours * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect((await politics(2)).kingdoms.find((k) => k.id === kingdoms[0])).toMatchObject({
      satisfaction: 100,
      oathbreakerUntil: null,
    });
    const notifications = await db.query<{ title: string }>(
      'select title from push_outbox where player_id = $1',
      [users[1]],
    );
    expect(notifications.map((n) => n.title)).toContain('ناقض العهد');
    const journal = await db.query<{ body: string }>(
      'select body from chronicle_entries where season_id = $1',
      [seasonId],
    );
    expect(journal.some((j) => j.body.includes('نقضت عهد عدم الاعتداء'))).toBe(true);
  });

  it('moves gifts and both trade legs once along graph roads and shows the public trade in the journal', async () => {
    await db.query('update regions set owner_kingdom_id = null where owner_kingdom_id = $1', [kingdoms[2]]);
    await db.query(
      'update kingdoms set gold_rate_per_hour = 0, wood_rate_per_hour = 0, iron_rate_per_hour = 0',
    );
    // Keep the manually frozen rates for the duration of the caravan experiment.
    await db.query("delete from scheduled_events where type = 'popularity_watch'");
    const [from] = await stock(0);
    const [to] = await stock(1);
    const gift = await post(0, '/gifts', {
      recipientId: kingdoms[1],
      cargo: { resource: 'gold', amount: 25 },
    });
    expect(gift.statusCode).toBe(201);
    expect((await stock(0))[0]?.gold).toBe((from?.gold ?? 0) - 25);
    expect((await stock(1))[0]?.gold).toBe(to?.gold);
    const offer = await post(0, '/trades', {
      give: { resource: 'wood', amount: 40 },
      want: { resource: 'iron', amount: 10 },
    });
    expect(offer.statusCode).toBe(201);
    const { id } = offer.json();
    expect((await politics(2)).offers[0]).toMatchObject({ id, status: 'open' });
    expect((await post(0, `/trades/${id}`, { action: 'accept' })).json().error).toBe('same_kingdom');
    const attempts = await Promise.all([
      post(1, `/trades/${id}`, { action: 'accept' }),
      post(1, `/trades/${id}`, { action: 'accept' }),
    ]);
    expect(attempts.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const shipments = (await politics(0)).caravans;
    expect(shipments).toHaveLength(3);
    expect(shipments.every((c) => c.status === 'travelling' && c.arrivesAt > start)).toBe(true);
    const edges = await db.query<{ region_a: string; region_b: string }>(
      'select region_a, region_b from region_adjacency',
    );
    const roads = new Set(edges.map((e) => `${e.region_a}:${e.region_b}`));
    for (const c of shipments)
      expect(c.path.slice(1).every((id, i) => roads.has([c.path[i], id].sort().join(':')))).toBe(true);
    clock = Math.max(...shipments.map((c) => c.arrivesAt));
    await processDueEvents(db, clock);
    const arrived = (await politics(0)).caravans;
    expect(arrived.map((c) => c.delivered).sort()).toEqual([10, 25, 40]);
    expect((await politics(1)).offers[0]?.takerId).toBe(kingdoms[1]);
    expect((await stock(1))[0]?.gold).toBe((to?.gold ?? 0) + 25);
    await db.query("update scheduled_events set status = 'pending' where type = 'caravan_arrive'");
    await processDueEvents(db, clock);
    expect((await stock(1))[0]?.gold).toBe((to?.gold ?? 0) + 25);
    const notices = await db.query<{ title: string }>('select title from push_outbox where player_id = $1', [
      users[0],
    ]);
    expect(notices.filter((row) => row.title === 'قافلة وصلت')).toHaveLength(3);
    clock = nextJournalAt(clock);
    await processDueEvents(db, clock);
    const journal = await db.query<{ body: string }>(
      'select body from chronicle_entries where season_id = $1',
      [seasonId],
    );
    expect(journal.some((j) => j.body.includes('صفقة تجارية'))).toBe(true);
  });

  it('exchanges capped stock at the quoted net rate and rejects over-cap and unaffordable orders atomically', async () => {
    await db.query('update kingdoms set stone_amount = stone_cap, gold_amount = gold_cap where id = $1', [
      kingdoms[0],
    ]);
    const before = await stock(0);
    const full = await post(0, '/market', { sell: 'stone', buy: 'gold', lots: 1 });
    expect(full.json().error).toBe('market_storage_full');
    expect(await stock(0)).toEqual(before);
    expect((await post(0, '/market', { sell: 'stone', buy: 'iron', lots: 100 })).json().error).toBe(
      'not_enough_resources',
    );
    expect(await stock(0)).toEqual(before);
    const exchange = await post(0, '/market', { sell: 'stone', buy: 'iron', lots: 1 });
    expect(exchange.json()).toMatchObject({
      give: { resource: 'stone', amount: 100 },
      receive: { resource: 'iron', amount: 12 },
      fee: 3,
    });
    expect((await stock(0))[0]).toMatchObject({
      stone: (before[0]?.stone ?? 0) - 100,
      iron: (before[0]?.iron ?? 0) + 12,
    });
    expect((await post(0, '/market', { sell: 'gold', buy: 'gold', lots: 1 })).statusCode).toBe(400);
  });
});

describe('round 3 merchant and pacts', () => {
  it('buys food in reverse, and reports destination room separately from spendable stock', async () => {
    const quote = (await post(0, '/market', { sell: 'gold', buy: 'food', lots: 1 })).json();
    expect(quote).toMatchObject({
      give: { resource: 'gold', amount: 100 },
      receive: { resource: 'food', amount: 320 },
    });
    const [paid] = await db.query<{ food_amount: number; gold_amount: number }>(
      'select food_amount, gold_amount from kingdoms where id = $1',
      [kingdoms[0]],
    );
    expect(paid).toEqual({ food_amount: 920, gold_amount: 200 });
    const full = (await post(0, '/market', { sell: 'gold', buy: 'food', lots: 1 })).json();
    expect(full.details).toMatchObject({
      code: 'market_storage_full',
      storage: { resource: 'food', room: 80, incoming: 320 },
    });
    expect(full.details.have).toBeUndefined();
    expect(
      await db.query('select food_amount, gold_amount from kingdoms where id = $1', [kingdoms[0]]),
    ).toEqual([paid]);
  });

  it('reminds only the receiver about a still-pending offer and skips an answered one', async () => {
    const answered = (await propose(0, 2)).json().id;
    await post(2, '/treaties/' + answered, { action: 'reject' });
    await propose(0, 1);
    const reminders = () =>
      db.query<{ player_id: string }>("select player_id from push_outbox where title = 'عرض عهد هينتهي'");
    clock = start + (DIPLOMACY.offerHours - DIPLOMACY.offerReminderHours) * MS_PER_HOUR - 1;
    await processDueEvents(db, clock);
    expect(await reminders()).toEqual([]);
    await processDueEvents(db, ++clock);
    expect(await reminders()).toEqual([{ player_id: users[1] }]);
    await processDueEvents(db, clock);
    expect(await reminders()).toHaveLength(1);
  });

  it('pays both sides once for completing the original term even after early mutual renewal', async () => {
    const { id } = (await propose()).json();
    const route = '/treaties/' + id;
    const firstEnd = (await post(1, route, { action: 'accept' })).json().endsAt;
    expect((await post(0, route, { action: 'renew' })).statusCode).toBe(200);
    expect((await post(1, route, { action: 'renew' })).statusCode).toBe(200);
    await db.query(
      'update kingdoms set gold_amount = 100, gold_rate_per_hour = 0 where id = any($1::uuid[])',
      [kingdoms.slice(0, 2)],
    );
    await db.query("delete from scheduled_events where type = 'popularity_watch'");
    clock = firstEnd;
    await processDueEvents(db, clock);
    await processDueEvents(db, clock);
    for (const n of [0, 1]) {
      expect((await stock(n))[0]?.gold).toBe(100 + DIPLOMACY.keptPactGoldReward);
      expect((await politics(n)).treaties.find((p) => p.id === id)?.status).toBe('active');
    }
    await post(0, route, { action: 'break' });
    clock += 48 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect((await stock(0))[0]?.gold).toBe(100 + DIPLOMACY.keptPactGoldReward);
  });
});
