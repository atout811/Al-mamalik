import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  nextJournalAtFor,
  siteBuildMs,
  trainMs,
  DECREES,
  SITE_BUILDINGS,
  type InboxView,
  type KingdomEconomyView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { recomputeEconomy } from './services/build.ts';
import { scheduleDecree } from './services/decree.ts';
import { scheduleJournal } from './services/journal.ts';
import { seedStandingArmy, seedActiveSeason, type SeededSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const START = Date.UTC(2026, 11, 2, 10);
const hour = 3_600_000;
const settings = { speed: 4, truce: false, days: 21 };
let db: TestDb;
let app: FastifyInstance;
let season: SeededSeason;
let now: number;
function kingdom(index: number) {
  const row = season.kingdoms[index];
  if (!row) throw new Error('Missing fixture kingdom');
  return row;
}
const mine = () => kingdom(0);
const theirs = () => kingdom(1);
const iso = (ms: number) => new Date(ms).toISOString();
const target = () => season.neutralRegionId;

beforeEach(async () => {
  now = START;
  db = await createTestDb();
  app = buildApp({ db, now: () => now, verifyToken: async (id) => ({ id }) });
  const players = [
    { id: A, name: 'كريم' },
    { id: B, name: 'منى' },
  ];
  for (const p of players) {
    await db.addAuthUser(p.id);
    await db.query('insert into players (id, display_name) values ($1, $2)', [p.id, p.name]);
  }
  season = await seedActiveSeason(db, players, now);
  await db.query('update seasons set config = $2, ends_at = $3 where id = $1', [
    season.seasonId,
    JSON.stringify(settings),
    iso(START + 21 * 6 * hour),
  ]);
  await db.query(
    'update kingdoms set gold_amount = 200, gold_cap = 400, resources_updated_at = $2 where id = $1',
    [mine().id, iso(now)],
  );
  await seedStandingArmy(db, mine().id, mine().capitalRegionId, { swordsman: 12 });
});

afterEach(async () => {
  await app.close();
  await db.close();
});

const post = (path: string, payload: object, who = A) =>
  app.inject({
    method: 'POST',
    url: `/rooms/${season.roomId}/${path}`,
    headers: { authorization: `Bearer ${who}` },
    payload,
  });
const get = (path: string, who = A) =>
  app.inject({
    method: 'GET',
    url: `/rooms/${season.roomId}/${path}`,
    headers: { authorization: `Bearer ${who}` },
  });
const map = async (who = A) => (await get('map', who)).json<{ map: SeasonMapView }>().map;
const inbox = async (who = A) => (await get('inbox', who)).json<{ inbox: InboxView }>().inbox.items;
const deal = async (hours = 48) =>
  (await post('pacts', { regionId: target(), hours })).json<{ pactId: string }>().pactId;
const act = (id: string, action: string, who = B) => post(`pacts/${id}`, { action }, who);
const previewBody = () => ({
  fromRegionId: mine().capitalRegionId,
  targetRegionId: target(),
  units: { swordsman: 10 },
});
const march = () => ({ ...previewBody(), goal: 'occupy' });
const giveTarget = () =>
  db.query('update regions set owner_kingdom_id = $1 where id = $2', [theirs().id, target()]);

it('charges two full shield blocks, blocks both march directions and sends a single expiry card', async () => {
  await giveTarget();
  expect((await post('shield', { action: 'activate' }, B)).statusCode).toBe(200);
  expect((await map()).kingdoms.find((k) => k.id === theirs().id)?.shieldUntil).toBe(now + 6 * hour);
  expect((await post('armies/preview', previewBody())).statusCode).toBe(409);
  expect((await post('armies', march())).statusCode).toBe(409);
  expect((await post('shield', { action: 'end' }, B)).statusCode).toBe(200);
  expect((await map(B)).shieldHoursLeft).toBe(24);
  expect((await post('shield', { action: 'activate' })).statusCode).toBe(200);
  expect((await post('armies', march())).statusCode).toBe(409);
  expect((await post('shield', { action: 'end' })).statusCode).toBe(200);
  now += 1;
  expect((await post('shield', { action: 'activate' })).statusCode).toBe(200);
  now += 6 * hour;
  await processDueEvents(db, now);
  await processDueEvents(db, now);
  expect((await map()).shieldHoursLeft).toBe(0);
  expect((await post('shield', { action: 'activate' })).statusCode).toBe(409);
  expect((await inbox()).filter((i) => i.kind === 'shield' && i.data.stage === 'ended')).toHaveLength(2);
  expect((await post('armies', march())).statusCode).toBe(200);
  expect((await post('shield', { action: 'activate' }, B)).statusCode).toBe(409);
});

it('allows activating after recall, even while the army is returning', async () => {
  const res = await post('armies', march());
  expect(res.statusCode).toBe(200);
  const { armyId } = res.json().army as { armyId: string };
  expect((await post('shield', { action: 'activate' })).statusCode).toBe(409);
  expect((await post(`armies/${armyId}/recall`, {})).statusCode).toBe(200);
  expect((await map()).armies[0]?.status).toBe('returning');
  expect((await post('shield', { action: 'activate' })).statusCode).toBe(200);
});

it('stores a private scout report, debits gold once and sends an anonymous warning', async () => {
  await db.query(
    "insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 27), ($1, 'swordsman', 9)",
    [target()],
  );
  const first = await post('scout', { regionId: target() });
  expect(first.statusCode).toBe(200); // bandits
  expect(first.json().report).toMatchObject({ approxTotal: 40, majority: 'archer', fortLevel: 0 });
  expect((await post('scout', { regionId: target() })).statusCode).toBe(409);
  expect((await post('scout', { regionId: mine().capitalRegionId })).statusCode).toBe(409);
  expect((await map()).economy?.stock.gold.amount).toBe(160);
  expect((await map()).regions.find((r) => r.id === target())?.scout?.approxTotal).toBe(40);
  await giveTarget();
  now += 1.5 * hour;
  expect((await post('scout', { regionId: target() })).statusCode).toBe(200);
  const warning = (await inbox(B)).find((i) => i.kind === 'scout');
  expect(Object.keys(warning?.data ?? {})).toEqual(['regionName']);
  expect((await map(B)).regions.find((r) => r.id === target())?.scout).toBeUndefined();
});

it('expires offers, supports decline, prevents duplicate active pacts and honours notice', async () => {
  await giveTarget();
  expect((await post('pacts', { regionId: target(), hours: 36 })).statusCode).toBe(400);
  const expired = await deal();
  now += 3 * hour;
  expect((await act(expired, 'accept')).statusCode).toBe(409);
  expect((await inbox(B)).filter((i) => i.kind === 'pact_offer')).toHaveLength(0);
  expect((await act(await deal(), 'decline')).statusCode).toBe(200);
  const live = await deal();
  const second = await deal();
  expect((await act(live, 'accept', A)).statusCode).toBe(409);
  expect((await act(live, 'accept')).statusCode).toBe(200);
  expect((await act(second, 'accept')).statusCode).toBe(409);
  expect((await act(live, 'cancel', A)).statusCode).toBe(200);
  expect((await map()).pacts).toEqual([
    {
      id: live,
      kingdoms: [mine().id, theirs().id],
      endsAt: now + 3 * hour,
      cancelling: true,
      kind: 'nonAggression',
    },
  ]);
  for (const who of [A, B]) expect((await inbox(who)).some((i) => i.kind === 'pact_notice')).toBe(true);
  now += 3 * hour;
  expect((await map()).pacts).toEqual([]);
});

it('warns before betraying, ends the pact, marks new offers and reports the public facts', async () => {
  await giveTarget();
  const journalAt = nextJournalAtFor(4, now, now);
  await scheduleJournal(db, season.seasonId, journalAt);
  const pactId = await deal();
  expect((await act(pactId, 'accept')).statusCode).toBe(200);
  const preview = (await post('armies/preview', previewBody())).json().preview;
  expect(preview.pactPartner).toBe('منى');
  expect(preview.pactId).toBe(pactId);
  expect((await post('armies', { ...march(), previewPactId: null })).json().error).toBe(
    'pact_confirmation_required',
  );
  expect((await post('armies', march())).json().error).toBe('pact_confirmation_required');
  expect((await post('armies', { ...march(), previewPactId: pactId })).statusCode).toBe(200);
  expect((await map(B)).pacts).toEqual([]);
  const markEnds = now + 18 * hour;
  expect((await map(B)).kingdoms.find((k) => k.id === mine().id)?.betrayalUntil).toBe(markEnds);
  expect((await inbox(B)).find((i) => i.kind === 'betrayal')?.data).toEqual({ attackerName: 'كريم' });
  expect(
    await db.query("select 1 from push_outbox where player_id = $1 and body like '%نقض العهد%'", [B]),
  ).toHaveLength(1);
  await deal();
  expect((await inbox(B)).find((i) => i.kind === 'pact_offer')?.data).toMatchObject({ marked: true });
  now = journalAt;
  expect((await get('journals')).json().journals[0]).toMatchObject({
    pacts: [{ a: 'كريم', b: 'منى' }],
    betrayals: [{ attacker: 'كريم', victim: 'منى' }],
  });
  now = markEnds;
  expect((await map(B)).kingdoms.find((k) => k.id === mine().id)?.betrayalUntil).toBeNull();
});

it('turns a marching army home without a battle when the pact is accepted mid-march', async () => {
  // TLA+ trace (specs/tla): A marches on B, B accepts A's pact, the battle used to run with no betrayal.
  await giveTarget();
  const pactId = await deal();
  const res = await post('armies', march());
  expect(res.statusCode).toBe(200);
  const { armyId } = res.json().army as { armyId: string };
  now += 1;
  expect((await act(pactId, 'accept')).statusCode).toBe(200);
  expect((await map()).armies.find((a) => a.id === armyId)?.status).toBe('returning');
  expect((await map(B)).kingdoms.find((k) => k.id === mine().id)?.betrayalUntil).toBeNull();
  expect(
    await db.query("select 1 from push_outbox where player_id = $1 and body like '%رجع من غير معركة%'", [A]),
  ).toHaveLength(1);
  now += 24 * hour;
  await processDueEvents(db, now);
  expect(await db.query('select 1 from battles where army_id = $1', [armyId])).toHaveLength(0);
  expect((await map()).armies.find((a) => a.id === armyId)).toBeUndefined();
  const [row] = await db.query<{ owner: string }>(
    'select owner_kingdom_id as owner from regions where id = $1',
    [target()],
  );
  expect(row?.owner).toBe(theirs().id);
});

it('does not fight a pact partner who took the target while the army marched', async () => {
  // TLA+ trace (specs/tla): the target changes hands to a pact partner before the army arrives.
  const offer = await post('pacts', { regionId: theirs().capitalRegionId, hours: 48 });
  const pactId = offer.json<{ pactId: string }>().pactId;
  expect((await act(pactId, 'accept')).statusCode).toBe(200);
  const res = await post('armies', march());
  expect(res.statusCode).toBe(200);
  const { armyId } = res.json().army as { armyId: string };
  await giveTarget();
  now += 24 * hour;
  await processDueEvents(db, now);
  expect(await db.query('select 1 from battles where army_id = $1', [armyId])).toHaveLength(0);
  const [row] = await db.query<{ owner: string }>(
    'select owner_kingdom_id as owner from regions where id = $1',
    [target()],
  );
  expect(row?.owner).toBe(theirs().id);
  expect((await map(B)).kingdoms.find((k) => k.id === mine().id)?.betrayalUntil).toBeNull();
  expect(
    await db.query("select 1 from push_outbox where player_id = $1 and body like '%أرض حليف%'", [A]),
  ).toHaveLength(1);
});

it('does not fight an owner who never got the warning; the army goes home', async () => {
  // TLA+ trace (specs/tla): the target changes hands during the march, so its new owner was never warned.
  const res = await post('armies', march());
  expect(res.statusCode).toBe(200);
  const { armyId } = res.json().army as { armyId: string };
  await giveTarget();
  now += 24 * hour;
  await processDueEvents(db, now);
  expect(await db.query('select 1 from battles where army_id = $1', [armyId])).toHaveLength(0);
  const [row] = await db.query<{ owner: string }>(
    'select owner_kingdom_id as owner from regions where id = $1',
    [target()],
  );
  expect(row?.owner).toBe(theirs().id);
  expect(
    await db.query("select 1 from push_outbox where player_id = $1 and body like '%اتغيّر صاحبها%'", [A]),
  ).toHaveLength(1);
});

it('still fights an owner who got the warning', async () => {
  await giveTarget();
  await db.query(
    "insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 2) on conflict (region_id, unit_type) do update set count = 2",
    [target()],
  );
  const res = await post('armies', march());
  const { armyId } = res.json().army as { armyId: string };
  now += 24 * hour;
  await processDueEvents(db, now);
  const [a] = await db.query<{ warned: string }>(
    'select warned_kingdom_id as warned from armies where id = $1',
    [armyId],
  );
  expect(a?.warned).toBe(theirs().id);
  expect(await db.query('select 1 from battles where army_id = $1', [armyId])).toHaveLength(1);
});

it('settles the previous daily rate at the speed-scaled boundary and announces the next decree', async () => {
  const boundary = START + 6 * hour;
  // Base food rate with no decree: the capital's farmland plus the 1★ farm seeded below add up to 4 star-levels at L1.
  const foodRate = SITE_BUILDINGS.farmland.perStar * 4;
  const harvest = DECREES.find((d) => d.effect === 'food')?.multiplier ?? 1;
  await db.query("update seasons set decrees_from = starts_at, map_seed = 'test-19' where id = $1", [
    season.seasonId,
  ]);
  await db.query(
    "insert into region_sites (region_id, position, kind, stars, level) values ($1, 0, 'farmland', 1, 1)",
    [mine().capitalRegionId],
  );
  await seedStandingArmy(db, mine().id, mine().capitalRegionId, {});
  await db.transaction(async (tx) => {
    await recomputeEconomy(tx, mine().id, START);
    await scheduleDecree(tx, season.seasonId, mine().id, START, START + 21 * 6 * hour, settings);
    await scheduleJournal(tx, season.seasonId, boundary);
  });
  const first = await map();
  expect(first.decree?.effect).toBe('food');
  expect(first.economy?.stock.food.ratePerHour).toBeCloseTo(foodRate * harvest);
  await db.query('update kingdoms set food_amount = 0, resources_updated_at = $2 where id = $1', [
    mine().id,
    iso(boundary - hour / 2),
  ]);
  now = boundary;
  const second = await map();
  expect(second.decree?.effect).toBe('wood');
  expect(second.economy?.stock.food).toMatchObject({
    amount: (foodRate * harvest) / 2,
    ratePerHour: foodRate,
  }); // half an hour settled at the old (decreed) rate
  expect((await get('journals')).json().journals[0].tomorrowDecree.effect).toBe('build');
});

it('keeps the build multiplier on a queued order and applies the training decree on placement', async () => {
  const regionId = mine().capitalRegionId;
  await db.query("update seasons set decrees_from = starts_at, map_seed = 'test-0' where id = $1", [
    season.seasonId,
  ]);
  await db.query(
    'update kingdoms set food_cap = 1000, food_amount = 400, wood_cap = 1000, wood_amount = 400, stone_cap = 1000, stone_amount = 400 where id = $1',
    [mine().id],
  );
  const [farm, quarry, pasture] = await db.query<{ id: string }>(
    `insert into region_sites (region_id, position, kind, stars)
     values ($1, 0, 'farmland', 1), ($1, 1, 'quarry', 1), ($1, 2, 'pasture', 1), ($1, 3, 'forest', 1)
     returning id`,
    [regionId],
  );
  if (!farm || !quarry || !pasture) throw new Error('Missing fixture sites');
  await db.query(
    "insert into region_slots (region_id, position, building, level) values ($1, 0, 'barracks', 1)",
    [regionId],
  );
  const [running] = await db.query<{ id: string }>(
    `insert into build_queue (kingdom_id, site_id, target_level, lane, status, started_at, completes_at)
     values ($1, $2, 1, 'capital', 'in_progress', $5, $6),
            ($1, $3, 1, 'main', 'in_progress', $5, $6),
            ($1, $4, 1, 'main', 'in_progress', $5, $6) returning id`,
    [mine().id, farm.id, quarry.id, pasture.id, iso(now), iso(now + 7 * hour)],
  );
  if (!running) throw new Error('Missing running fixture build');
  const built = await post('build/site', { regionId, position: 3 });
  expect(built.statusCode).toBe(200);
  const queued = built
    .json<{ economy: KingdomEconomyView }>()
    .economy.queue.find((q) => q.status === 'queued');
  expect(queued?.durationMs).toBeCloseTo((siteBuildMs(1) * 0.8) / 4);
  now += 6 * hour;
  const cancelled = await post(`build/${running.id}/cancel`, {});
  expect(cancelled.statusCode).toBe(200);
  const promoted = cancelled
    .json<{ economy: KingdomEconomyView }>()
    .economy.queue.find((q) => q.id === queued?.id);
  expect(promoted?.completesAt).toBe(now + (siteBuildMs(1) * 0.8) / 4);

  await db.query(
    'update kingdoms set food_amount = 2000, wood_amount = 2000, iron_amount = 2000, gold_amount = 2000, resources_updated_at = $2 where id = $1',
    [mine().id, iso(now)],
  );
  const trained = await post('train', { regionId, unit: 'halberdier', count: 4 });
  expect(trained.statusCode).toBe(200);
  expect(trained.json<{ economy: KingdomEconomyView }>().economy.training[0]?.durationMs).toBeGreaterThan(0);
});

it('keeps the existing pact until both parties agree to upgrade it', async () => {
  await giveTarget();
  const live = await deal();
  expect((await act(live, 'accept')).statusCode).toBe(200);
  const proposeUpgrade = async (kind: 'defensive' | 'full') =>
    (await post('pacts', { regionId: target(), hours: 72, kind })).json<{ pactId: string }>().pactId;
  const declined = await proposeUpgrade('defensive');
  expect((await act(declined, 'decline')).statusCode).toBe(200);
  expect((await map()).pacts).toMatchObject([{ id: live, kind: 'nonAggression' }]);

  const upgrade = await proposeUpgrade('defensive');
  expect((await inbox(B)).find((i) => i.kind === 'pact_offer')?.data).toMatchObject({
    treatyId: upgrade,
    kind: 'defensive',
    upgradeOf: live,
  });
  expect((await act(upgrade, 'accept', A)).statusCode).toBe(409);
  expect((await map()).pacts).toMatchObject([{ id: live, kind: 'nonAggression' }]);
  expect((await act(upgrade, 'accept')).statusCode).toBe(200);
  expect((await map()).pacts).toMatchObject([{ id: live, kind: 'defensive', endsAt: now + 18 * hour }]);
  expect((await act(upgrade, 'accept')).statusCode).toBe(409);

  expect((await inbox(A)).find((i) => i.kind === 'pact_notice')?.data).toMatchObject({
    upgradedTo: 'defensive',
  });
  const expired = await proposeUpgrade('full');
  now += 3 * hour;
  expect((await act(expired, 'accept')).statusCode).toBe(409);
  expect((await map()).pacts).toMatchObject([{ id: live, kind: 'defensive' }]);

  const full = await proposeUpgrade('full');
  expect((await act(live, 'cancel', A)).statusCode).toBe(200);
  expect((await act(full, 'accept')).statusCode).toBe(409);
  expect((await map()).pacts).toMatchObject([{ id: live, kind: 'defensive', cancelling: true }]);
});

it('limits defensive allies and connected full alliances when accepting offers', async () => {
  const c = '33333333-3333-4333-8333-333333333333';
  const d = '44444444-4444-4444-8444-444444444444';
  for (const playerId of [c, d]) {
    await db.addAuthUser(playerId);
    await db.query('insert into players (id, display_name) values ($1, $2)', [playerId, 'لاعب']);
  }
  season = await seedActiveSeason(
    db,
    [
      { id: A, name: 'كريم' },
      { id: B, name: 'منى' },
      { id: c, name: 'علي' },
      { id: d, name: 'سارة' },
    ],
    now,
  );
  const offer = async (sender: string, targetIndex: number, kind: 'full' | 'defensive') => {
    const recipient = kingdom(targetIndex);
    const response = await post('pacts', { regionId: recipient.capitalRegionId, hours: 24, kind }, sender);
    expect(response.statusCode).toBe(200);
    return act(response.json<{ pactId: string }>().pactId, 'accept', recipient.playerId);
  };
  expect((await offer(A, 1, 'full')).statusCode).toBe(200);
  expect((await offer(B, 2, 'full')).statusCode).toBe(200);
  expect((await offer(c, 3, 'full')).json().error).toBe('full_alliance_limit');
  expect((await offer(A, 2, 'defensive')).statusCode).toBe(200);
  expect((await offer(A, 3, 'defensive')).json().error).toBe('defensive_alliance_limit');
});
