import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CATCH_UP,
  citadelGarrison,
  CITADEL,
  unitTotal,
  MS_PER_HOUR,
  buildSeconds,
  nextJournalAt,
  regionDefence,
  simulateBattleV2,
} from '@mamalik/shared';
import { storeBattle } from './services/battle.ts';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import type { MapView } from './services/map.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason, joinSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

// Round 2 fixes B and G: the Great Citadel's hourly points, the phases, catch-up, the leader bounty.
const DAY = 24 * MS_PER_HOUR;
const start = Date.UTC(2026, 10, 23, 7, 1);
const users = [1, 2, 3].map((n) => `33333333-3333-4333-8333-33333333333${n}`);
let clock: number;
let db: TestDb;
let app: FastifyInstance;
let seasonId: string;
let kingdoms: string[];

const headers = (n: number) => ({ authorization: `Bearer ${users[n]}` });
async function map(n = 0): Promise<MapView> {
  return (await app.inject({ url: `/seasons/${seasonId}/map`, headers: headers(n) })).json().map;
}
const citadelId = async () =>
  (
    await db.query<{ id: string }>(
      "select id from regions where season_id = $1 and terrain = 'great_citadel'",
      [seasonId],
    )
  )[0]?.id ?? '';
const regionsOf = (n: number) =>
  db.query<{ id: string }>(
    `select id from regions where owner_kingdom_id = $1 and id <> (select capital_region_id from kingdoms where id = $1)`,
    [kingdoms[n]],
  );

beforeEach(async () => {
  clock = start;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: async (token) => ({ id: token }), now: () => clock });
  ({ seasonId } = await createSeason(db, { name: 'Late', seatsMax: 3, startsAt: start, seed: 'late' }));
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

describe('season phases', () => {
  it('opens the contest phase on day 5 with a journal line and a push to everyone', async () => {
    clock = start + 3 * DAY;
    await processDueEvents(db, clock);
    expect((await map()).lateGame.phase).toMatchObject({ index: 1, id: 'expansion', citadelOpen: false });
    expect((await map()).lateGame.citadel?.pointsPerHour).toBe(0);

    clock = start + 4 * DAY + MS_PER_HOUR;
    await processDueEvents(db, clock);
    const view = (await map()).lateGame;
    expect(view.phase).toMatchObject({ index: 2, id: 'contest', citadelOpen: true });
    expect(view.citadel?.pointsPerHour).toBe(1);
    const lines = await db.query<{ body: string }>(
      'select body from politics_journal_lines where season_id = $1',
      [seasonId],
    );
    expect(lines.filter((l) => l.body.includes('الصراع'))).toHaveLength(1);
    const pushes = await db.query<{ n: number }>(
      "select count(*)::int as n from push_outbox where title like '%الصراع%'",
    );
    expect(pushes[0]?.n).toBe(3);

    // Running the same events again changes nothing.
    await processDueEvents(db, clock);
    const again = await db.query('select 1 from politics_journal_lines where season_id = $1', [seasonId]);
    expect(again).toHaveLength(lines.length);
  });
});

describe('Great Citadel', () => {
  it('pays 1 point an hour to its holder from day 5 and 2 in the last 3 days, once per hour', async () => {
    await db.query('update regions set owner_kingdom_id = $1, neutral_garrison = $2::jsonb where id = $3', [
      kingdoms[1],
      '{}',
      await citadelId(),
    ]);
    clock = start + 4 * DAY + 10 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    await processDueEvents(db, clock);
    const rows = await db.query<{ points: number }>('select points from citadel_hours where season_id = $1', [
      seasonId,
    ]);
    expect(rows.length).toBeGreaterThanOrEqual(9);
    expect(rows.every((r) => r.points === 1)).toBe(true);
    const row = (await map()).scores.find((s) => s.kingdomId === kingdoms[1]);
    expect(row?.breakdown.citadel).toBe(rows.length);
    expect((await map()).lateGame.citadel).toMatchObject({ ownerKingdomId: kingdoms[1], open: true });

    clock = start + 12 * DAY;
    await processDueEvents(db, clock);
    const late = await db.query<{ points: number }>(
      'select points from citadel_hours where season_id = $1 order by hour_at desc limit 1',
      [seasonId],
    );
    expect(late[0]?.points).toBe(2);
  });

  it('pays nobody while it has no owner, and does not score as ordinary land', async () => {
    clock = start + 9 * DAY;
    await processDueEvents(db, clock);
    expect(await db.query('select 1 from citadel_hours where season_id = $1', [seasonId])).toHaveLength(0);
    const garrison = (await map()).lateGame.citadel?.troops ?? 0;
    const opening = unitTotal(citadelGarrison(3));
    expect(garrison).toBeLessThan(opening);
    expect(garrison).toBeGreaterThan(opening * CITADEL.garrisonFloorShare);
  });
});

describe('catch-up and leader bounty', () => {
  async function standings() {
    // Kingdom 0 leads (extra land), kingdom 1 in the middle, kingdom 2 is last.
    const spare = await db.query<{ id: string }>(
      `select id from regions where season_id = $1 and owner_kingdom_id is null and terrain = 'plains' limit 3`,
      [seasonId],
    );
    await db.query(
      "update regions set owner_kingdom_id = $1, neutral_garrison = '{}'::jsonb where id = any($2::uuid[])",
      [kingdoms[0], spare.map((r) => r.id)],
    );
    await db.query('update regions set owner_kingdom_id = null where id = any($1::uuid[])', [
      (await regionsOf(2)).map((r) => r.id),
    ]);
  }

  it('flags the bottom group and the leader in the ranking, but nobody on a level start', async () => {
    expect((await map()).scores.every((s) => !s.catchUp && !s.leader)).toBe(true);
    await standings();
    const scores = (await map()).scores;
    expect(scores.find((s) => s.kingdomId === kingdoms[0])).toMatchObject({ leader: true, catchUp: false });
    expect(scores.find((s) => s.kingdomId === kingdoms[2])).toMatchObject({ leader: false, catchUp: true });
    expect(scores.find((s) => s.kingdomId === kingdoms[1])).toMatchObject({ catchUp: false });
  });

  it('builds 25% faster and trains 15% cheaper only in the bottom group', async () => {
    await standings();
    const build = async (n: number) => {
      const res = await app.inject({
        method: 'POST',
        url: `/kingdoms/${kingdoms[n]}/builds`,
        headers: headers(n),
        payload: { regionId: await capitalOf(n), type: 'blacksmith' },
      });
      expect(res.statusCode).toBe(201);
      const [row] = await db.query<{ s: number }>(
        `select extract(epoch from completes_at - started_at)::int as s from build_queue where kingdom_id = $1`,
        [kingdoms[n]],
      );
      return row?.s ?? 0;
    };
    const capitalOf = async (n: number) =>
      (
        await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id = $1', [
          kingdoms[n],
        ])
      )[0]?.id ?? '';
    // The blacksmith (level 1) is the first build of both kingdoms.
    const normal = await build(0);
    const catchUp = await build(2);
    expect(normal).toBe(buildSeconds('blacksmith', 1));
    expect(catchUp).toBe(Math.round(buildSeconds('blacksmith', 1) * CATCH_UP.buildTimeFactor));
  });

  it('charges the bottom group 15% less for troops', async () => {
    await standings();
    for (const n of [0, 2]) {
      await db.query(
        `insert into buildings (kingdom_id, region_id, type, level)
         select id, capital_region_id, 'barracks', 1 from kingdoms where id = $1`,
        [kingdoms[n]],
      );
      const res = await app.inject({
        method: 'POST',
        url: `/kingdoms/${kingdoms[n]}/training`,
        headers: headers(n),
        payload: { unit: 'spearman', count: 10 },
      });
      expect(res.statusCode).toBe(201);
    }
    const paid = async (n: number) =>
      (
        await db.query<{ cost_paid: { wood: number; food: number } }>(
          'select cost_paid from training_queue where kingdom_id = $1',
          [kingdoms[n]],
        )
      )[0]?.cost_paid;
    expect(await paid(0)).toEqual({ wood: 200, food: 300 });
    expect(await paid(2)).toEqual({ wood: 170, food: 255 });
  });

  it('also pays the leader bounty to defenders and publishes the target in the journal', async () => {
    await standings();
    const [region] = await regionsOf(1);
    const def = regionDefence({ terrain: 'plains', fortLevel: 0, stationed: { spearman: 25 } });
    const { log } = simulateBattleV2(
      { spearman: 1 },
      {},
      def.layout,
      def.garrison,
      { terrain: 'plains' },
      'leader-lost',
    );
    await storeBattle(db, {
      seasonId,
      regionId: region?.id ?? '',
      attackerId: kingdoms[0] ?? '',
      defenderId: kingdoms[1] ?? '',
      result: 'defender_won',
      captured: false,
      seed: 'leader-lost',
      log,
      at: start + 1,
    });
    clock = nextJournalAt(start);
    await processDueEvents(db, clock);
    const { journals } = (
      await app.inject({ url: '/seasons/' + seasonId + '/journals', headers: headers(1) })
    ).json();
    expect(journals[0].groupText).toContain('مكافأة المتصدر');
    const row = (await map()).scores.find((s) => s.kingdomId === kingdoms[1]);
    expect(row?.breakdown.battles).toBe(8);
  });

  it('counts a win against the leader 1.5 times', async () => {
    await standings();
    const [region] = await regionsOf(0);
    for (const vsLeader of [false, true])
      await db.query(
        `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log, fought_at, vs_leader)
         values ($1, $2, $3, $4, 'attacker_won', false, 's', '{}'::jsonb, $5, $6)`,
        [seasonId, region?.id, kingdoms[1], kingdoms[0], new Date(start).toISOString(), vsLeader],
      );
    const row = (await map()).scores.find((s) => s.kingdomId === kingdoms[1]);
    // 5 for the ordinary win, 8 (5 x 1.5, rounded) for the one against the leader.
    expect(row?.breakdown.battles).toBe(13);
  });
});
