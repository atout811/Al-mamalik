/** Landmark seasons (trial, 2026-12-22): the reading, the castle's seal and powers, and the last night. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  castleOpensAt,
  journalLandmarkLines,
  type InboxLandmarkData,
  type JournalData,
  type LandmarksView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { activeCastlePower, landmarkTaken, readLandmarks } from './services/landmarks.ts';
import { completeJournal } from './services/journal.ts';
import { awardObjective, completeScoreRead, rankingV6 } from './services/scoreV6.ts';
import { completeSeasonEnd } from './services/seasonEnd.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const NIGHT = Date.UTC(2026, 11, 4, 20); // 22:00 Cairo, after the castle opened
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const people = [1, 2, 3, 4].map(id);
const person = (i: number): string => people[i] ?? id(0);
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let seasonId = '';
let endsAt = 0;
let kingdoms: string[] = [];
let castle = '';
let towers: string[] = [];

const post = (path: string, payload: object = {}, who = 0) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(person(who)), payload });
const getMap = async (who = 0) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(person(who)) })).json()
    .map as SeasonMapView;
const view = async (who = 0) => (await getMap(who)).landmarks as LandmarksView;
const own = async (region: string, who: number, since: number) => {
  await db.query('update regions set owner_kingdom_id = $2 where id = $1', [region, kingdoms[who]]);
  await landmarkTaken(db, region, since);
};
const read = (at: number) => completeScoreRead(db, { seasonId, phase: 'hold' }, at);
/** Puts a kingdom far ahead with points from an earlier day. */
const lead = (who: number, by = 90) =>
  awardObjective(db, { seasonId, kingdomId: kingdoms[who] ?? '', kind: 'repel', at: T0 + HOUR, points: by });
const points = async () => {
  const rows = await db.query<{ kingdom_id: string; points: number }>(
    `select kingdom_id, points from score_events where season_id = $1 and slot = 'key_hold' order by awarded_at`,
    [seasonId],
  );
  return rows.map((r) => [kingdoms.indexOf(r.kingdom_id), r.points]);
};
const gold = async (who: number) =>
  Number(
    (await db.query<{ g: number }>('select gold_amount as g from kingdoms where id = $1', [kingdoms[who]]))[0]
      ?.g,
  );

async function start(landmarks: boolean) {
  clock = T0;
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => clock,
    mapSeed: () => 'landmarks',
    landmarks,
  });
  for (const [i, who] of people.entries()) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: `لاعب${i}` } });
  }
  const made = await app.inject({
    method: 'POST',
    url: '/rooms',
    headers: as(person(0)),
    payload: { name: 'شلة' },
  });
  const room = made.json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of people.slice(1))
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  await post('settings', { days: 7 });
  expect((await post('start')).statusCode).toBe(200);
  const map = await getMap();
  seasonId = map.season.id;
  endsAt = map.season.endsAt;
  kingdoms = [];
  for (const i of people.keys()) kingdoms.push((await getMap(i)).myKingdomId as string);
}

beforeEach(async () => {
  await start(true);
  const places = (await view()).places;
  castle = places.find((p) => p.kind === 'castle')?.regionId ?? '';
  towers = places.filter((p) => p.kind === 'tower').map((p) => p.regionId);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('landmark season', () => {
  it('shows one castle and two towers to four players, guarded by 90 and 80', async () => {
    expect(towers).toHaveLength(2);
    const men = async (region: string) =>
      Number(
        (
          await db.query<{ n: number }>('select sum(count) as n from garrisons where region_id = $1', [
            region,
          ])
        )[0]?.n,
      );
    expect(await men(castle)).toBe(90);
    expect(await men(towers[0] ?? '')).toBe(80);
  });

  it('keeps the castle shut until the second era', async () => {
    const opens = castleOpensAt({ startsAt: T0, endsAt });
    const [next] = await db.query<{ id: string }>(
      `select case when region_a = $1 then region_b else region_a end as id from region_adjacency
       where $1 in (region_a, region_b) limit 1`,
      [castle],
    );
    await db.query('update regions set owner_kingdom_id = $2 where id = $1', [next?.id, kingdoms[0]]);
    await db.query('delete from garrisons where region_id = $1', [next?.id]);
    await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'shieldbearer', 100)`, [
      next?.id,
    ]);
    const order = { fromRegionId: next?.id, targetRegionId: castle, units: { shieldbearer: 100 } };
    clock = opens - HOUR;
    expect((await view()).places[0]?.opensAt).toBe(opens);
    expect((await post('armies/preview', order)).json()).toMatchObject({
      error: 'landmark_sealed',
    });
    expect((await post('armies', { ...order, goal: 'occupy' })).statusCode).toBe(409);
    clock = opens;
    expect((await view()).places[0]?.opensAt).toBeNull();
    expect((await post('armies', { ...order, goal: 'occupy' })).statusCode).toBe(200);
  });

  it('pays holders of three hours, half for a second landmark, once', async () => {
    await lead(3);
    await own(castle, 0, NIGHT - 5 * HOUR);
    await own(towers[0] ?? '', 0, NIGHT - 5 * HOUR);
    await own(towers[1] ?? '', 1, NIGHT - HOUR);
    await read(NIGHT);
    await read(NIGHT);
    expect(await points()).toEqual([[0, 16]]);
  });

  it.each([
    [39, 12],
    [40, 6],
  ])('a lead of %i points pays the castle holder %i', async (by, paid) => {
    await own(castle, 0, NIGHT - 5 * HOUR);
    const [first, second] = await rankingV6(db, seasonId, NIGHT);
    await lead(0, by - ((first?.points ?? 0) - (second?.points ?? 0))); // the castle already adds land points
    const [top, next] = await rankingV6(db, seasonId, NIGHT);
    expect((top?.points ?? 0) - (next?.points ?? 0)).toBe(by);
    await read(NIGHT);
    expect(await points()).toEqual([[0, paid]]);
  });

  it('pays a runaway leader half and everyone else in full', async () => {
    await lead(0);
    await own(castle, 0, NIGHT - 5 * HOUR);
    await own(towers[0] ?? '', 1, NIGHT - 5 * HOUR);
    await read(NIGHT);
    expect((await points()).sort()).toEqual([
      [0, 6],
      [1, 8],
    ]);
  });

  it('cuts nobody while first place is shared', async () => {
    await lead(0);
    await lead(1);
    await own(castle, 0, NIGHT - 5 * HOUR);
    await own(towers[0] ?? '', 1, NIGHT - 5 * HOUR);
    await read(NIGHT);
    expect((await points()).sort()).toEqual([
      [0, 12],
      [1, 8],
    ]);
  });

  it('pays the last game day once, at the season end', async () => {
    const end = NIGHT + HOUR; // 23:00 Cairo
    await db.query('update seasons set ends_at = $2 where id = $1', [seasonId, new Date(end).toISOString()]);
    clock = NIGHT - HOUR;
    expect((await view()).reading).toEqual({ at: end, minHeldMs: 3 * HOUR, final: true });
    await lead(3);
    await own(towers[0] ?? '', 2, NIGHT - 5 * HOUR);
    await read(NIGHT);
    expect(await points()).toEqual([]);
    await completeSeasonEnd(db, { seasonId }, end, '99');
    expect(await points()).toEqual([[2, 16]]);
  });

  it('pays nothing and gives no power under an absence shield', async () => {
    await own(castle, 0, NIGHT - 5 * HOUR);
    await db.query('update kingdoms set shield_until = $2 where id = $1', [
      kingdoms[0],
      new Date(NIGHT + HOUR).toISOString(),
    ]);
    await read(NIGHT);
    expect(await points()).toEqual([]);
    clock = NIGHT + 1;
    expect((await post('landmarks/power', { power: 'post' })).statusCode).toBe(409);
  });

  it('lets only the holder choose, once, and drops the power with the castle', async () => {
    await own(castle, 0, NIGHT - 5 * HOUR);
    await read(NIGHT);
    clock = NIGHT + HOUR;
    expect((await post('landmarks/power', { power: 'lighthouse' }, 1)).statusCode).toBe(409);
    expect((await post('landmarks/power', { power: 'lighthouse' })).statusCode).toBe(200);
    expect((await post('landmarks/power', { power: 'market' })).statusCode).toBe(409);
    expect((await view(2)).places[0]).toMatchObject({ power: 'lighthouse', powerHolderId: kingdoms[0] });
    expect((await view(0)).sightings).toEqual([]);
    expect((await view(2)).sightings).toBeUndefined();
    await own(castle, 1, clock);
    expect(await activeCastlePower(db, kingdoms[0] ?? '', clock)).toBeNull();
    expect((await view(0)).sightings).toBeUndefined();
  });

  it('tells everyone else who took a landmark and which power was announced', async () => {
    const news = async (who: number) =>
      (
        await db.query<{ data: InboxLandmarkData }>(
          `select data from inbox_items where kingdom_id = $1 and kind = 'landmark' order by created_at, ref`,
          [kingdoms[who]],
        )
      ).map((r) => r.data);
    await own(castle, 1, NIGHT - 6 * HOUR);
    await db.query('update regions set owner_kingdom_id = $2 where id = $1', [castle, kingdoms[0]]);
    // A retried event tells nobody twice.
    for (let i = 0; i < 2; i++) await landmarkTaken(db, castle, NIGHT - 5 * HOUR, kingdoms[1]);
    expect(await news(0)).toMatchObject([{ byName: 'لاعب1', fromName: null }]); // only the earlier capture
    expect(await news(1)).toEqual([]); // lost it: the battle card says so
    expect(await news(2)).toMatchObject([
      { event: 'taken', landmark: 'castle', regionId: castle, byName: 'لاعب1', fromName: null },
      { event: 'taken', landmark: 'castle', regionId: castle, byName: 'لاعب0', fromName: 'لاعب1' },
    ]);
    await read(NIGHT);
    clock = NIGHT + HOUR;
    expect((await post('landmarks/power', { power: 'market' })).statusCode).toBe(200);
    expect((await news(1)).at(-1)).toMatchObject({ event: 'power', power: 'market', byName: 'لاعب0' });
    expect(await news(0)).toHaveLength(1);

    await db.query(
      `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, kind, goal, result, seed, sim_version, log, effect, fought_at)
       values ($1, $2, $3, $4, 'march', 'occupy', 'attacker', 1, 13, '{}'::jsonb, '{"occupied":true}'::jsonb, $5)`,
      [seasonId, castle, kingdoms[0], kingdoms[1], new Date(NIGHT - 5 * HOUR).toISOString()],
    );
    await db.transaction((tx) => completeJournal(tx, { seasonId }, NIGHT + 11 * HOUR));
    const [entry] = await db.query<{ data: JournalData }>(
      `select data from chronicle_entries where season_id = $1 and kind = 'daily' order by published_at desc limit 1`,
      [seasonId],
    );
    expect(entry && journalLandmarkLines(entry.data)).toEqual([
      '🚩 مملكة لاعب0 خدت القلعة من مملكة لاعب1',
      '✨ مملكة لاعب0 اختارت قوة السوق من القلعة',
    ]);
    expect(JSON.stringify(entry?.data.battles)).not.toContain('source');
  });

  it('sets a cut of other purchases aside and pays it when the castle falls', async () => {
    await own(castle, 0, NIGHT - 5 * HOUR);
    await read(NIGHT);
    clock = NIGHT + HOUR;
    await post('landmarks/power', { power: 'market' });
    await db.query(
      `update kingdoms set gold_amount = gold_cap, food_amount = 0, resources_updated_at = $2 where id = any($1::uuid[])`,
      [kingdoms.slice(0, 2), new Date(clock).toISOString()],
    );
    const buy = { side: 'buy', resource: 'food', quantity: 5 };
    expect((await post('market/trade', buy, 1)).statusCode).toBe(200);
    const income = async () =>
      (
        await db.query<{ n: number }>(
          'select market_income as n from season_landmarks where region_id = $1',
          [castle],
        )
      )[0]?.n;
    const cut = await income();
    expect(cut).toBeGreaterThan(0);
    expect((await post('market/trade', buy, 0)).statusCode).toBe(200);
    expect(await income()).toBe(cut);
    await db.query('update kingdoms set gold_amount = 0, gold_rate_per_hour = 0 where id = $1', [
      kingdoms[0],
    ]);
    await own(castle, 1, clock);
    expect(await gold(0)).toBeCloseTo(cut ?? -1, 3);
  });

  it('counts the last night, twice, before the final ranking', async () => {
    await lead(3);
    await own(towers[0] ?? '', 2, endsAt - 5 * HOUR);
    await completeSeasonEnd(db, { seasonId }, endsAt, '99');
    expect(await points()).toEqual([[2, 16]]);
    expect(await readLandmarks(db, seasonId, endsAt, null)).toHaveLength(1);
  });
});

it('a season without the switch has no landmarks', async () => {
  await app.close();
  await db.close();
  await start(false);
  expect((await getMap()).landmarks).toBeUndefined();
  expect(await db.query('select 1 from season_landmarks')).toEqual([]);
});
