/** The districts season (`MAP-01`, `MAP-02`): 91 regions for 11 players, and two lands per kingdom that only it can take and keep. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { assertNotReserved, isCoreRegion } from './services/arrivalV6.ts';
import { LIVE_SEASON, districtsMapMaker } from './services/seasonMap.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const as = (n: number) => ({ authorization: `Bearer user:${id(n)}` });
const PLAYERS = 11;
let db: TestDb;
let app: ReturnType<typeof buildApp>;
let room: string;
let now = 0;

const mapOf = async (n: number) =>
  (await app.inject({ method: 'GET', url: `/rooms/${room}/map`, headers: as(n) })).json()
    .map as SeasonMapView;
const march = (n: number, fromRegionId: string, targetRegionId: string) =>
  app.inject({
    method: 'POST',
    url: `/rooms/${room}/armies`,
    headers: as(n),
    payload: { fromRegionId, targetRegionId, units: { shieldbearer: 10 }, goal: 'occupy' },
  });
const own = (region: string, kingdom: string | null) =>
  db.query('update regions set owner_kingdom_id = $2 where id = $1', [region, kingdom]);
const soldiers = (region: string) =>
  db.query(
    `insert into garrisons (region_id, unit_type, count) values ($1, 'shieldbearer', 60)
     on conflict (region_id, unit_type) do update set count = 60`,
    [region],
  );

beforeEach(async () => {
  now = Date.UTC(2026, 11, 31, 10);
  db = await createTestDb();
  app = buildApp({
    ...LIVE_SEASON,
    makeMap: districtsMapMaker,
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => now,
  });
  for (let i = 1; i <= PLAYERS; i++) {
    await db.addAuthUser(id(i));
    await app.inject({ method: 'PUT', url: '/me', headers: as(i), payload: { displayName: `لاعب ${i}` } });
  }
  const made = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(1), payload: { name: 'شلة' } })
  ).json().room as { id: string; inviteCode: string };
  room = made.id;
  for (let i = 2; i <= PLAYERS; i++)
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(i),
      payload: { code: made.inviteCode },
    });
  const started = await app.inject({
    method: 'POST',
    url: `/rooms/${room}/start`,
    headers: as(1),
    payload: {},
  });
  expect(started.statusCode).toBe(200);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('a districts season', () => {
  it('starts everyone with a capital and two neutral lands kept for them', async () => {
    const map = await mapOf(4);
    const me = map.myKingdomId as string;
    expect(map.regions).toHaveLength(91);
    expect(map.landmarks?.places).toHaveLength(3);
    expect(map.regions.filter((r) => r.ownerId === me)).toHaveLength(1);
    expect(map.regions.filter((r) => r.reservedFor === me && r.ownerId === null)).toHaveLength(2);
    const rows = await db.query<{ n: number }>(
      `select count(*)::int as n from regions where owner_kingdom_id is null and core_of_kingdom_id is not null
       group by core_of_kingdom_id`,
    );
    expect(rows.map((r) => r.n)).toEqual(Array(PLAYERS).fill(2));
  });

  it('two days later a neighbour still cannot take them, and their owner can', async () => {
    const map = await mapOf(1);
    const me = map.myKingdomId as string;
    const [mine] = map.regions.filter((r) => r.reservedFor === me);
    if (!mine) throw new Error('no reserved land');
    const near = map.season.kingdomsMap?.districts?.regions ?? [];
    // The front and border behind the reserved land belong to someone else by now.
    const front = (
      await db.query<{ id: string }>(
        `select case when region_a = $1 then region_b else region_a end as id from region_adjacency
       join regions r on r.id = case when region_a = $1 then region_b else region_a end
       where (region_a = $1 or region_b = $1) and r.owner_kingdom_id is null limit 1`,
        [mine.id],
      )
    )[0]?.id as string;
    expect(near).toContain(front);
    const rival = await mapOf(2);
    const other = rival.myKingdomId as string;
    await own(front, other);
    await soldiers(front);
    now += 48 * 3_600_000;
    const refused = await march(2, front, mine.id);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toBe('region_reserved');
    const preview = await app.inject({
      method: 'POST',
      url: `/rooms/${room}/armies/preview`,
      headers: as(2),
      payload: { fromRegionId: front, targetRegionId: mine.id, units: { shieldbearer: 10 } },
    });
    expect(preview.json().error).toBe('region_reserved');

    const capital = map.regions.find((r) => r.ownerId === me && r.isCapital)?.id as string;
    await soldiers(capital);
    const sent = await march(1, capital, mine.id);
    expect(sent.statusCode, sent.body).toBe(200);
  });

  it('is core land from the moment its kingdom takes it, and other land is not', async () => {
    const map = await mapOf(1);
    const me = map.myKingdomId as string;
    const [mine] = map.regions.filter((r) => r.reservedFor === me);
    if (!mine) throw new Error('no reserved land');
    const other = (await mapOf(2)).myKingdomId as string;
    expect(await isCoreRegion(db, mine.id)).toBe(false);
    await own(mine.id, me);
    expect(await isCoreRegion(db, mine.id)).toBe(true);
    // Once taken it is an ordinary raid target again: the march is allowed, occupying it is not.
    await expect(assertNotReserved(db, other, mine.id)).resolves.toBeUndefined();
    expect((await mapOf(1)).regions.find((r) => r.id === mine.id)?.reservedFor).toBeUndefined();
    const [open] = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id is null and core_of_kingdom_id is null limit 1',
    );
    await own(open?.id ?? '', me);
    expect(await isCoreRegion(db, open?.id ?? '')).toBe(false);
  });
});
