import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentAmount, isTruce, MS_PER_HOUR, SETTLE, type SettlementClaim } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { addUnits } from './services/army.ts';
import { lockKingdom } from './services/build.ts';
import { processDueEvents } from './services/events.ts';
import type { KingdomView } from './services/kingdoms.ts';
import type { MapView } from './services/map.ts';
import { createSeason, joinSeason } from './services/seasons.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const start = Date.UTC(2026, 10, 23, 7);
let clock: number;
let db: TestDb;
let app: FastifyInstance;
let seasonId: string;
let target: MapView['regions'][number];
let homeCamp: MapView['regions'][number];
let mine: Player;
let rival: Player;

type Player = { id: string; userId: string; name: string; capital: string };
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing settlement test fixture');
  return value;
}
const headers = (p: Player) => ({ authorization: `Bearer ${p.userId}` });
const map = async (player = mine): Promise<MapView> =>
  (await app.inject({ url: `/seasons/${seasonId}/map`, headers: headers(player) })).json().map;
const kingdom = async (player = mine): Promise<KingdomView> =>
  (await app.inject({ url: `/kingdoms/${player.id}`, headers: headers(player) })).json().kingdom;
const post = (player: Player, action: string, payload: object) =>
  app.inject({ method: 'POST', url: `/kingdoms/${player.id}/${action}`, headers: headers(player), payload });
const order = (player = mine, region = target.id) =>
  post(player, 'settlements', { kingdomId: player.id, targetRegionId: region });

async function claim(player = mine): Promise<SettlementClaim> {
  const result = await order(player);
  expect(result.statusCode, result.body).toBe(201);
  const active = (await map(player)).settlements.find(
    (s) => s.regionId === target.id && s.kingdomId === player.id,
  );
  return required(active);
}

async function connectRival() {
  const [a, b] = [rival.capital, target.id].sort();
  await db.query(
    `insert into region_adjacency (season_id, region_a, region_b, crosses_river) values ($1, $2, $3, false)`,
    [seasonId, a, b],
  );
}

async function station(player: Player, regionId: string, count: number) {
  await db.transaction(async (tx) => {
    const row = await lockKingdom(tx, player.id);
    if (!row) throw new Error('Missing kingdom');
    await addUnits(tx, row.season_id, row.id, regionId, { spearman: count });
  });
}

beforeEach(async () => {
  clock = start;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: async (token) => ({ id: token }), now: () => clock });
  ({ seasonId } = await createSeason(db, { name: 'G3', seed: 'desert', startsAt: start }));
  const join = async (name: string) => {
    const userId = randomUUID();
    await db.addAuthUser(userId);
    await db.query('insert into players (id, display_name) values ($1, $2)', [userId, name]);
    const { kingdomId } = await joinSeason(db, { userId, seasonId, kingdomName: name, now: start });
    return { id: kingdomId, userId, name, capital: '' };
  };
  mine = await join('أحمد');
  rival = await join('محمود');
  await startTestSeason(db, seasonId, start, 'no-starting-army');
  const view = await map();
  const capital = (p: Player) =>
    required(view.regions.find((r) => r.isCapital && r.ownerKingdomId === p.id)).id;
  mine.capital = capital(mine);
  rival.capital = capital(rival);
  const adjacent = view.edges.flatMap(({ a, b }) =>
    a === mine.capital ? [b] : b === mine.capital ? [a] : [],
  );
  target = required(view.regions.find((r) => adjacent.includes(r.id) && r.hasIron && r.banditTroops === 0));
  homeCamp = required(
    view.regions.find((r) => adjacent.includes(r.id) && r.terrain === 'river' && r.banditTroops > 0),
  );
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('settlement events', () => {
  it('charges once at departure, advances both events in truce, staffs the land and records the result', async () => {
    clock = Date.UTC(2026, 10, 24, 0);
    await connectRival();
    const before = await kingdom();
    const sent = await claim();
    const travelling = await kingdom();
    expect(travelling.population).toBe(before.population - SETTLE.people);
    expect(currentAmount(travelling.resources.food, clock)).toBeCloseTo(
      currentAmount(before.resources.food, clock) - 100,
    );
    expect((await order()).json().error).toBe('settle_already_sent');
    expect((await map(rival)).settlements).toContainEqual(sent);
    expect(
      await db.query('select body from push_outbox where player_id = $1 and title = $2', [
        rival.userId,
        'مستوطنين على الحدود',
      ]),
    ).toEqual([{ body: `${mine.name} بيستوطن جنب حدودك` }]);

    clock = sent.arrivesAt;
    expect(isTruce(clock)).toBe(true);
    await kingdom();
    expect((await map()).settlements[0]?.status).toBe('building');
    expect((await map()).regions.find((r) => r.id === target.id)?.ownerKingdomId).toBeNull();
    clock = sent.doneAt;
    expect(isTruce(clock)).toBe(true);
    const finished = await kingdom();
    expect((await map()).settlements).toHaveLength(0);
    expect(finished.regions.some((r) => r.id === target.id)).toBe(true);
    expect(finished.militaryPopulation).toBe(SETTLE.people);
    expect(finished.resources.iron.ratePerHour).toBeGreaterThan(travelling.resources.iron.ratePerHour);
    expect(finished.quests.settledLand).toBe(true);
    expect(finished.results.filter((r) => r.kind === 'settle')).toHaveLength(1);
    await processDueEvents(db, clock);
    expect(await db.query('select workers from site_staffing where region_id = $1', [target.id])).toEqual([
      { workers: 8 },
    ]);
    expect(
      await db.query('select body from push_outbox where player_id = $1 and body like $2', [
        mine.userId,
        'حدودك كبرت:%',
      ]),
    ).toEqual([{ body: `حدودك كبرت: ${target.name}` }]);
    clock = Date.UTC(2026, 10, 25, 7);
    await processDueEvents(db, clock);
    const journal = (
      await app.inject({ url: `/seasons/${seasonId}/journals`, headers: headers(mine) })
    ).json().journals;
    expect(
      journal
        .flatMap((entry: { groupText: string }) => entry.groupText.split('\n'))
        .filter((line: string) => line.includes(`${mine.name} استوطن ${target.name}`)),
    ).toHaveLength(1);
  });

  it('returns the later party with half its payment when the first party starts building', async () => {
    await connectRival();
    const first = await claim();
    clock += 1000;
    const second = await claim(rival);
    const committed = await kingdom(rival);
    clock = second.arrivesAt - 1;
    const beforeReturn = await kingdom(rival);
    clock = second.arrivesAt;
    const refunded = await kingdom(rival);
    expect(refunded.population - beforeReturn.population).toBe(SETTLE.people);
    expect(currentAmount(refunded.resources.wood, clock)).toBeCloseTo(
      currentAmount(committed.resources.wood, clock) + 40,
    );
    expect((await map()).settlements.map((s) => [s.id, s.status])).toEqual([[first.id, 'building']]);
    clock = first.doneAt;
    await kingdom(rival);
    expect((await map()).regions.find((r) => r.id === target.id)?.ownerKingdomId).toBe(mine.id);
  });

  it.each(['owner', 'army'])('returns a party if an %s is already on the land at arrival', async (guard) => {
    const sent = await claim();
    if (guard === 'owner')
      await db.query('update regions set owner_kingdom_id = $2 where id = $1', [target.id, rival.id]);
    else await station(rival, target.id, 8);
    clock = sent.arrivesAt;
    await kingdom();
    expect((await map()).settlements).toHaveLength(0);
    expect(await db.query('select status from settlements where id = $1', [sent.id])).toEqual([
      { status: 'failed' },
    ]);
  });

  it('processes an earlier enemy army arrival even when only the settler checks in', async () => {
    await connectRival();
    await station(rival, rival.capital, 12);
    const sent = await claim();
    clock += MS_PER_HOUR;
    const attack = await post(rival, 'marches', {
      fromRegionId: rival.capital,
      targetRegionId: target.id,
      units: { spearman: 12 },
    });
    expect(attack.statusCode, attack.body).toBe(201);
    const moving = (attack.json().kingdom as KingdomView).armies.find((a) => a.status === 'marching');
    expect(moving?.arrivesAt).toBeGreaterThan(sent.arrivesAt);
    expect(moving?.arrivesAt).toBeLessThan(sent.doneAt);
    clock = sent.doneAt;
    expect((await kingdom()).regions.some((r) => r.id === target.id)).toBe(false);
    expect((await map()).regions.find((r) => r.id === target.id)?.ownerKingdomId).toBeNull();
    expect((await kingdom(rival)).battles).toHaveLength(0);
    expect(await db.query('select status from settlements where id = $1', [sent.id])).toEqual([
      { status: 'failed' },
    ]);
  });

  it('applies the seventh region’s gold upkeep and popularity through the existing economy', async () => {
    const extra = (await map()).regions.filter((r) => !r.ownerKingdomId && r.id !== target.id).slice(0, 3);
    await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [
      mine.id,
      extra.map((r) => r.id),
    ]);
    const sent = await claim();
    const travelling = await kingdom();
    clock = sent.doneAt;
    const finished = await kingdom();
    expect(finished.regions).toHaveLength(7);
    expect(finished.resources.gold.ratePerHour).toBeCloseTo(
      travelling.resources.gold.ratePerHour + finished.people.goldPerHour - travelling.people.goldPerHour - 3,
    );
    expect(finished.people.reasons).toContainEqual({ kind: 'administration', value: -2 });
  });
});

it('pays a captured home camp once, reports lost overflow and leaves the army on its land', async () => {
  await station(mine, mine.capital, 30);
  expect((await order(mine, homeCamp.id)).json().error).toBe('settle_not_empty');
  const attack = await post(mine, 'marches', {
    fromRegionId: mine.capital,
    targetRegionId: homeCamp.id,
    units: { spearman: 30 },
  });
  expect(attack.statusCode, attack.body).toBe(201);
  const outbound = (attack.json().kingdom as KingdomView).armies.find((a) => a.status === 'marching');
  clock = required(outbound?.arrivesAt);
  const fight = (await kingdom()).liveBattles[0];
  clock = required(fight).endsAt;
  await db.query(
    'update kingdoms set food_amount = food_cap - 15, food_rate_per_hour = 0, resources_updated_at = $2 where id = $1',
    [mine.id, new Date(clock).toISOString()],
  );
  const result = await kingdom();
  expect(result.battles[0]?.effect).toEqual({
    goal: 'bandit_loot',
    taken: { food: 15 },
    overflow: { food: 45 },
  });
  expect(result.resources.food.amount).toBe(result.resources.food.cap);
  expect(result.armies).toEqual(
    expect.arrayContaining([expect.objectContaining({ regionId: homeCamp.id, status: 'stationed' })]),
  );
  expect((await kingdom()).battles).toHaveLength(1);
});
