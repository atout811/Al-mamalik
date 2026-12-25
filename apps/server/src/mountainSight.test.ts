/** Land across a mountain wall: the land itself is seen, its armies are not, and no road opens. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { generateKingdomsMap, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { refreshSightings } from './services/seasonMap.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const people = [1, 2, 3, 4].map((n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`);
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let roomId = '';

const getMap = async (who = 0) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(people[who] ?? '') })).json()
    .map as SeasonMapView;
const regionOf = (map: SeasonMapView, id: string) => {
  const r = map.regions.find((x) => x.id === id);
  if (!r) throw new Error(`no region ${id}`);
  return r;
};

beforeEach(async () => {
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => T0,
    mapSeed: () => 'mountains',
    makeMap: generateKingdomsMap,
  });
  for (const [i, who] of people.entries()) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: `لاعب${i}` } });
  }
  const send = (url: string, who: string, payload: object = {}) =>
    app.inject({ method: 'POST', url, headers: as(who), payload });
  const made = await send('/rooms', people[0] ?? '', { name: 'شلة' });
  const room = made.json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of people.slice(1)) await send('/rooms/join', who, { code: room.inviteCode });
  await send(`/rooms/${roomId}/settings`, people[0] ?? '', { days: 7 });
  expect((await send(`/rooms/${roomId}/start`, people[0] ?? '')).statusCode).toBe(200);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

/** Gives player 0 one side of a wall whose other side they cannot see yet. */
async function takeWalledLand() {
  const before = await getMap();
  const me = before.myKingdomId as string;
  const roads = await db.query<{ a: string; b: string }>(
    'select region_a as a, region_b as b from region_adjacency where season_id = $1',
    [before.season.id],
  );
  const joined = (x: string, y: string) =>
    roads.some((r) => (r.a === x && r.b === y) || (r.a === y && r.b === x));
  const pair = (before.season.kingdomsMap?.walls ?? [])
    .flatMap(([a, b]): [string, string][] => [
      [a, b],
      [b, a],
    ])
    .find(([, far]) => regionOf(before, far).fog === 'unseen');
  if (!pair) throw new Error('no unseen land behind a wall');
  const [mine, far] = pair;
  expect(joined(mine, far)).toBe(false);
  await db.query('update regions set owner_kingdom_id = $2 where id = $1', [mine, me]);
  return { me, mine, far, seasonId: before.season.id, roads };
}

it('shows the land behind the mountain, with its sites and owner but no garrison', async () => {
  const { far, mine } = await takeWalledLand();
  const map = await getMap();
  const land = regionOf(map, far);
  expect(land.fog).toBe('visible');
  expect(land.name).toBeTruthy();
  expect(land.sites?.length).toBeGreaterThan(0);
  expect(land.sites?.every((s) => s.stars >= 1 && s.level === undefined)).toBe(true);
  expect(land.garrison).toBeNull();
  expect(land.slots).toBeNull();
  // The mountain still has no road over it.
  expect(map.roads.some((r) => r.includes(far) && r.includes(mine))).toBe(false);
});

it('gives nothing to a player with no land beside the mountain', async () => {
  const { far, mine, me } = await takeWalledLand();
  for (const who of [1, 2, 3]) {
    const map = await getMap(who);
    const own = new Set(map.regions.filter((r) => r.ownerId === map.myKingdomId).map((r) => r.id));
    const touches = [...map.roads, ...(map.season.kingdomsMap?.walls ?? [])].some(
      ([a, b]) => (a === far && own.has(b)) || (b === far && own.has(a)),
    );
    expect(own.has(mine)).toBe(false);
    expect(map.myKingdomId).not.toBe(me);
    expect(regionOf(map, far).fog === 'visible').toBe(touches);
  }
});

it('remembers the land after the border region is lost', async () => {
  const { me, mine, far, seasonId } = await takeWalledLand();
  await refreshSightings(db, seasonId, me, T0);
  await db.query('update regions set owner_kingdom_id = null where id = $1', [mine]);
  const land = regionOf(await getMap(), far);
  expect(land.fog).toBe('remembered');
  expect(land.sites?.length).toBeGreaterThan(0);
});

const insertMarch = (seasonId: string, kingdomId: string, from: string, to: string) =>
  db.query<{ id: string }>(
    `insert into armies (season_id, kingdom_id, status, goal, origin_region_id, target_region_id, path,
       departs_at, arrives_at)
     values ($1, $2, 'marching', 'occupy', $3, $4, $5::jsonb, $6, $7) returning id`,
    [
      seasonId,
      kingdomId,
      from,
      to,
      JSON.stringify([from, to]),
      new Date(T0 - HOUR).toISOString(),
      new Date(T0 + HOUR).toISOString(),
    ],
  );

it('keeps an army marching behind the mountain hidden', async () => {
  const { me, far, seasonId, roads } = await takeWalledLand();
  const map = await getMap();
  const near = new Set(
    roads.filter((r) => [r.a, r.b].some((x) => regionOf(map, x).ownerId === me)).flatMap((r) => [r.a, r.b]),
  );
  const next = roads.map((r) => (r.a === far ? r.b : r.b === far ? r.a : '')).find((x) => x && !near.has(x));
  if (!next) throw new Error('no hidden road behind the mountain');
  const other = map.kingdoms.find((k) => k.id !== me)?.id;
  const [army] = await insertMarch(seasonId, other ?? '', far, next);
  expect(army).toBeTruthy();
  expect(near.has(far)).toBe(false);
  expect((await getMap()).armies.map((a) => a.id)).not.toContain(army?.id);
  // Control: with land joined to that road, the same army shows.
  await db.query('update regions set owner_kingdom_id = $2 where id = $1', [next, me]);
  expect((await getMap()).armies.map((a) => a.id)).toContain(army?.id);
});
