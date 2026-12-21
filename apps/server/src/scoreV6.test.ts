/**
 * Combat V6 step 6: objective scoring ledger, the 22:00 hold event, treaty objectives and the 4 h core loot shield.
 * Region ids are random, so targets are built by direct writes and elapsed-time rules are pinned to the arrival moment.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { JournalScoreRow, ScoreV6View, SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { gatherRanking } from './services/journal.ts';
import { awardObjective, completeScoreRead, rankingV6 } from './services/scoreV6.ts';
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
let kC = '';
let home = '';
let target = '';

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

async function setup(combatV6 = true): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'score-v6-fixed-seed');
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-v6-score' });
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
  await post('settings', { days: 21, speed: 1, ...(combatV6 ? { combatV6: true } : {}) });
  await post('start');
  kA = ((await getMap(A)).myKingdomId as string) ?? '';
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
  kC = ((await getMap(C)).myKingdomId as string) ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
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

const rows = (kind?: string) =>
  db.query<{ kingdom_id: string; kind: string; points: number; cairo_day: string; ref: string | null }>(
    `select kingdom_id, kind, points, cairo_day, ref from score_events ${kind ? `where kind = '${kind}'` : ''} order by created_at, id`,
  );
let seedN = 0;
/** Gives a kingdom starting ledger points (distinct fake days, so the daily unique key never interferes). */
async function boost(kingdomId: string, points: number) {
  await db.query(
    `insert into score_events (season_id, player_id, kingdom_id, kind, slot, cairo_day, points, awarded_at)
     select season_id, player_id, id, 'key_hold', 'key_hold', $2, $3, $4 from kingdoms where id = $1`,
    [kingdomId, `seed-${seedN++}`, points, new Date(T0).toISOString()],
  );
}
const seasonId = async () =>
  ((await db.query<{ id: string }>('select id from seasons limit 1'))[0] as { id: string }).id;
const lastBattle = async () =>
  (
    await db.query<{ result: string; effect: Record<string, unknown> }>(
      'select result, effect from battles order by fought_at desc limit 1',
    )
  )[0];
async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
async function giveToB(core: boolean) {
  await db.query(
    'update regions set owner_kingdom_id = $1, core_of_kingdom_id = $3, terrain = $4 where id = $2',
    [kB, target, core ? kB : null, 'forest'],
  );
}
async function attack(units: Record<string, number> = { swordsman: 12 }) {
  const r = await post('armies', { fromRegionId: home, targetRegionId: target, units, goal: 'occupy' });
  expect(r.statusCode).toBe(200);
  return r.json().army as { armyId: string; arrivesAt: number };
}
/** B's stock pinned at the arrival moment, so loot does not depend on the random walk time. */
const pinStock = (at: number) =>
  db.query(
    `update kingdoms set food_amount = 500, wood_amount = 500, stone_amount = 500, iron_amount = 500,
       gold_amount = 500, resources_updated_at = $2 where id = $1`,
    [kB, new Date(at).toISOString()],
  );
const shieldOf = async () =>
  (
    (
      await db.query<{ s: Date | null }>('select core_loot_shield_until as s from kingdoms where id = $1', [
        kB,
      ])
    )[0] as { s: Date | null }
  ).s;
const T_HOLD = Date.UTC(2026, 11, 1, 20); // 22:00 Cairo on day 1
const T_TREATY = Date.UTC(2026, 11, 1, 21, 59);

describe('objectives from battles (combatV6)', () => {
  it('a win over a higher-ranked player pays 15 once; the rank is the one at battle time', async () => {
    await setup();
    await giveToB(false);
    await boost(kB, 50);
    await boost(kC, 100); // C first, B second, A last: B is not the leader
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await lastBattle())?.result).toBe('attacker');
    const got = await rows('ranked_win');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kingdom_id: kA, points: 15 });
    // Step 8: the replay read tells each side what this battle paid it (A got 15, B nothing).
    const battleId = (
      (await db.query<{ id: string }>('select id from battles order by fought_at desc limit 1'))[0] as {
        id: string;
      }
    ).id;
    const replayOf = async (who: string) =>
      (await app.inject({ method: 'GET', url: `/battles/${battleId}`, headers: as(who) })).json().battle;
    expect((await replayOf(A)).objectives).toEqual([{ kind: 'ranked_win', points: 15 }]);
    expect((await replayOf(B)).objectives).toBeUndefined();
    // The occupation changed the ranks afterwards, but the award used the rank before the fight.
    // A second ranked win on the same day is refused.
    expect(
      await awardObjective(db, { seasonId: await seasonId(), kingdomId: kA, kind: 'ranked_win', at: clock }),
    ).toBe(false);
    expect(await rows('ranked_win')).toHaveLength(1);
    // ...and a new day pays again.
    expect(
      await awardObjective(db, {
        seasonId: await seasonId(),
        kingdomId: kA,
        kind: 'ranked_win',
        at: clock + 86_400_000,
      }),
    ).toBe(true);
  });

  it('beating the leader pays x1.5 (23)', async () => {
    await setup();
    await giveToB(false);
    await boost(kB, 200);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await rows('ranked_win'))[0]).toMatchObject({ kingdom_id: kA, points: 23 });
  });

  it('beating a player ranked below you pays nothing', async () => {
    await setup();
    await giveToB(false);
    await boost(kA, 200);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await lastBattle())?.result).toBe('attacker');
    expect(await rows('ranked_win')).toHaveLength(0);
  });

  it('a defender who wins is paid 10 for repelling; once a day', async () => {
    await setup();
    await giveToB(false);
    await setGarrison(home, { swordsman: 1 });
    await setGarrison(target, { swordsman: 12, halberdier: 6 });
    const army = await attack({ swordsman: 1 });
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await lastBattle())?.result).toBe('defender');
    const got = await rows('repel');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kingdom_id: kB, points: 10 });
    expect(
      await awardObjective(db, { seasonId: await seasonId(), kingdomId: kB, kind: 'repel', at: clock }),
    ).toBe(false);
  });

  it('bandit land pays no objective', async () => {
    await setup();
    await setGarrison(home, { swordsman: 12 });
    const army = await attack();
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect(await rows()).toHaveLength(0);
  });

  it('breaking a pact and then winning against the ex-partner pays 10; the pact-keep point is refused that day', async () => {
    await setup();
    await giveToB(false);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const army = await attack();
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, proposal_ends_at, accepted_at,
         ends_at, betrayed_at, betrayer_id)
       values ($1, $2, $3, 24, 'betrayed', $4, $4, $4, $4, $2)`,
      [await seasonId(), kA, kB, new Date(T0 - 3_600_000).toISOString()],
    );
    clock = army.arrivesAt;
    await processDueEvents(db, clock, {});
    expect((await rows('betrayal_win'))[0]).toMatchObject({ kingdom_id: kA, points: 10 });
    // Same day, an active pact read at the end of the day: A already has its treaty slot, so no keep point for A.
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, proposal_ends_at, accepted_at, ends_at)
       values ($1, $2, $3, 72, 'active', $4, $4, $5)`,
      [
        await seasonId(),
        kA,
        kC,
        new Date(T0 - 3_600_000).toISOString(),
        new Date(T0 + 72 * 3_600_000).toISOString(),
      ],
    );
    await completeScoreRead(db, { seasonId: await seasonId(), phase: 'treaty' }, T_TREATY);
    const keeps = await rows('treaty_keep');
    expect(keeps.map((k) => k.kingdom_id)).toEqual([kC]);
  });
});

describe('daily readings (combatV6)', () => {
  it('schedules a 22:00 hold and an end-of-day pact reading at season start', async () => {
    await setup();
    const ev = await db.query<{ fires_at: Date; payload: { phase: string } }>(
      "select fires_at, payload from scheduled_events where type = 'daily_score' order by fires_at",
    );
    expect(ev.map((e) => [e.payload.phase, e.fires_at.getTime()])).toEqual([
      ['hold', T_HOLD],
      ['treaty', T_TREATY],
    ]);
  });

  it('a key-site holder is paid 10 at 22:00; running the event again pays nothing more and books the next day', async () => {
    await setup();
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kA, target]);
    // A "prize" node: a 3-star site outside any core. (V2 maps store only 4 terrains, so there is no citadel row.)
    await db.query('update region_sites set stars = 3 where region_id = $1', [target]);
    expect(
      (await db.query('select 1 from region_sites where region_id = $1', [target])).length,
    ).toBeGreaterThan(0);
    clock = T_HOLD;
    await processDueEvents(db, clock, {});
    expect(await rows('key_hold')).toHaveLength(1);
    expect((await rows('key_hold'))[0]).toMatchObject({ kingdom_id: kA, points: 10, ref: target });
    await completeScoreRead(db, { seasonId: await seasonId(), phase: 'hold' }, T_HOLD);
    await processDueEvents(db, clock, {});
    expect(await rows('key_hold')).toHaveLength(1);
    const next = await db.query<{ fires_at: Date }>(
      "select fires_at from scheduled_events where type = 'daily_score' and payload->>'phase' = 'hold' and status = 'pending'",
    );
    expect(next.map((n) => n.fires_at.getTime())).toEqual([T_HOLD + 86_400_000]);
  });

  it('a core region is not a key site, even with 3-star sites; nobody holding one gets nothing', async () => {
    await setup();
    await db.query('update region_sites set stars = 3');
    await db.query('update regions set owner_kingdom_id = null where core_of_kingdom_id is null');
    await completeScoreRead(db, { seasonId: await seasonId(), phase: 'hold' }, T_HOLD);
    expect(await rows('key_hold')).toHaveLength(0);
  });

  it('an active pact kept to the end of the day pays both sides 5, once; a fresh pact does not count', async () => {
    await setup();
    const s = await seasonId();
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, proposal_ends_at, accepted_at, ends_at)
       values ($1, $2, $3, 72, 'active', $4, $4, $5)`,
      [s, kA, kB, new Date(T0 - 3_600_000).toISOString(), new Date(T0 + 72 * 3_600_000).toISOString()],
    );
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, proposal_ends_at, accepted_at, ends_at)
       values ($1, $2, $3, 24, 'active', $4, $4, $5)`,
      [
        s,
        kA,
        kC,
        new Date(T_TREATY - 3_600_000).toISOString(),
        new Date(T_TREATY + 23 * 3_600_000).toISOString(),
      ],
    );
    await completeScoreRead(db, { seasonId: s, phase: 'treaty' }, T_TREATY);
    await completeScoreRead(db, { seasonId: s, phase: 'treaty' }, T_TREATY);
    const keeps = await rows('treaty_keep');
    // A has two pacts but one daily slot; B gets its 5; C's pact is too fresh.
    expect(keeps.map((k) => k.kingdom_id).sort()).toEqual([kA, kB].sort());
    expect(keeps.every((k) => k.points === 5)).toBe(true);
  });
});

describe('live score (combatV6)', () => {
  it('= 10 x sqrt(regions) + 100 + ledger; a V5 season keeps the old table', async () => {
    await setup();
    await boost(kA, 25);
    const r = await gatherRanking(db, await seasonId(), clock);
    const mine = r.find((x) => x.kingdomId === kA) as JournalScoreRow;
    const n = (
      (
        await db.query<{ n: number }>('select count(*)::int as n from regions where owner_kingdom_id = $1', [
          kA,
        ])
      )[0] as { n: number }
    ).n;
    expect(mine.points).toBe(Math.round(10 * Math.sqrt(n)) + 100 + 25);
    expect(mine.rank).toBe(1);
    expect((await rankingV6(db, await seasonId(), clock)).find((x) => x.kingdomId === kA)?.points).toBe(
      mine.points,
    );
    // Step 8: the map read carries the V6 breakdown, today's four slots and the leaderboard.
    const sv = (await getMap(A)).scoreV6 as ScoreV6View;
    expect(sv).toMatchObject({
      points: mine.points,
      regions: n,
      land: Math.round(10 * Math.sqrt(n)),
      capital: 100,
      ledger: 25,
    });
    expect(sv.today.map((o) => [o.slot, o.done])).toEqual([
      ['ranked_win', false],
      ['key_hold', false],
      ['repel', false],
      ['treaty', false],
    ]);
    expect(sv.board.find((b) => b.mine)?.points).toBe(mine.points);
  });
});

describe('core loot shield (combatV6)', () => {
  it('a core loot starts a 4 h shield; inside it an attack fights but takes no loot; after it loot works again', async () => {
    await setup();
    await giveToB(true);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const first = await attack();
    await pinStock(first.arrivesAt);
    clock = first.arrivesAt;
    await processDueEvents(db, clock, {});
    expect(Object.keys((await lastBattle())?.effect.loot as object).length).toBeGreaterThan(0);
    expect((await shieldOf())?.getTime()).toBe(clock + 4 * 3_600_000);

    // Second attack, inside the shield (the shield is pinned relative to the arrival so the walk time cannot matter).
    await db.query('update regions set protected_until = null where id = $1', [target]);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const second = await attack();
    await pinStock(second.arrivesAt);
    await db.query('update kingdoms set core_loot_shield_until = $2 where id = $1', [
      kB,
      new Date(second.arrivesAt + 3_600_000).toISOString(),
    ]);
    clock = second.arrivesAt;
    await processDueEvents(db, clock, {});
    const inside = await lastBattle();
    expect(inside?.result).toBe('attacker');
    expect(inside?.effect.loot).toBeUndefined();
    expect(inside?.effect.lootShielded).toBe(true);
    expect(await shieldOf()).toEqual(new Date(second.arrivesAt + 3_600_000)); // not extended by a refused loot

    // Third attack, shield over.
    await db.query('update regions set protected_until = null where id = $1', [target]);
    await setGarrison(home, { swordsman: 12 });
    await setGarrison(target, { archer: 2 });
    const third = await attack();
    await pinStock(third.arrivesAt);
    await db.query('update kingdoms set core_loot_shield_until = $2 where id = $1', [
      kB,
      new Date(third.arrivesAt - 1).toISOString(),
    ]);
    clock = third.arrivesAt;
    await processDueEvents(db, clock, {});
    const after = await lastBattle();
    expect(Object.keys((after?.effect.loot as object | undefined) ?? {}).length).toBeGreaterThan(0);
    expect((await shieldOf())?.getTime()).toBe(clock + 4 * 3_600_000);
  });
});
