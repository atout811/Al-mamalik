/** The land, pact and castle eras (2026-12-23) through the real API and event handlers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { formatGroupJournal, type JournalData, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { awardLandRace, assertEraWar, completeEraOpening } from './services/eras.ts';
import { completeJournal } from './services/journal.ts';
import { completeScoreRead } from './services/scoreV6.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const people = [1, 2, 3, 4].map(id);
const as = (who: number) => ({ authorization: `Bearer user:${people[who]}` });
let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let map: SeasonMapView;
let kingdoms: string[] = [];
const plan = () => map.season.eraPlan as NonNullable<SeasonMapView['season']['eraPlan']>;
const getMap = async (who = 0) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => clock,
    mapSeed: () => 'eras',
    landmarks: true,
    eras: true,
  });
  for (const [i, who] of people.entries()) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(i), payload: { displayName: `لاعب${i}` } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(0), payload: { name: 'شلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const i of [1, 2, 3])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(i),
      payload: { code: room.inviteCode },
    });
  const started = await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/start`,
    headers: as(0),
    payload: {},
  });
  expect(started.statusCode).toBe(200);
  map = await getMap();
  kingdoms = [];
  for (const i of people.keys()) kingdoms.push((await getMap(i)).myKingdomId as string);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const kingdom = (i: number) => kingdoms[i] ?? '';
const pact = (a: number, b: number, kind: string) =>
  db.query(
    `insert into treaties (season_id, proposer_id, recipient_id, kind, status, accepted_at, ends_at, duration_hours, proposal_ends_at)
     values ($1, $2, $3, $4, 'active', $5, $6, 48, $6)`,
    [
      map.season.id,
      kingdom(a),
      kingdom(b),
      kind,
      new Date(T0).toISOString(),
      new Date(map.season.endsAt).toISOString(),
    ],
  );

describe('season eras', () => {
  it('schedules the three openings and keeps the castle shut until its era', async () => {
    const rows = await db.query<{ fires_at: Date }>(
      `select fires_at from scheduled_events where type = 'era_opens' order by fires_at`,
    );
    expect(rows.map((r) => r.fires_at.getTime())).toEqual([plan().warAt, plan().secretsAt, plan().castleAt]);
    const castle = async () => (await getMap()).landmarks?.places.find((p) => p.kind === 'castle')?.opensAt;
    clock = plan().castleAt - 1;
    expect(await castle()).toBe(plan().castleAt);
    clock = plan().castleAt;
    expect(await castle()).toBeNull();
  });

  it('refuses attacks on players before the war, by the API too, and never on neutral land', async () => {
    await expect(assertEraWar(db, kingdom(0), kingdom(1), plan().warAt - 1)).rejects.toMatchObject({
      code: 'era_peace',
    });
    await expect(assertEraWar(db, kingdom(0), kingdom(1), plan().warAt)).resolves.toBeUndefined();
    await expect(assertEraWar(db, kingdom(0), null, T0)).resolves.toBeUndefined();

    const from = map.kingdoms.find((k) => k.id === kingdom(0))?.capitalRegionId;
    const target = map.kingdoms.find((k) => k.id === kingdom(1))?.capitalRegionId;
    const attack = () =>
      app.inject({
        method: 'POST',
        url: `/rooms/${roomId}/armies/preview`,
        headers: as(0),
        payload: { fromRegionId: from, targetRegionId: target, units: { archer: 5 } },
      });
    expect((await attack()).json().error).toBe('era_peace');
    clock = plan().warAt;
    expect((await attack()).json().error).not.toBe('era_peace');
  });

  it('pays the first three neutral lands of the first era, over two days as well', async () => {
    const lands = map.regions.slice(0, 5).map((r) => r.id);
    for (const [i, land] of lands.slice(0, 4).entries())
      await awardLandRace(db, map.season.id, kingdom(0), land, T0 + i * 3_600_000 * 5);
    await awardLandRace(db, map.season.id, kingdom(1), lands[4] ?? '', plan().warAt);
    const rows = await db.query<{ kingdom_id: string; slot: string; points: number }>(
      `select kingdom_id, slot, points from score_events where kind = 'land_race' order by slot`,
    );
    expect(rows).toEqual(
      ['land_1', 'land_2', 'land_3'].map((slot) => ({ kingdom_id: kingdom(0), slot, points: 3 })),
    );
  });

  it('pays an alliance 10 and a plain pact 5 in the pact era, and the better one first', async () => {
    await pact(0, 1, 'nonAggression');
    await pact(1, 2, 'defensive');
    const night = plan().warAt + 14.9 * 3_600_000;
    await completeScoreRead(db, { seasonId: map.season.id, phase: 'treaty' }, night);
    const rows = await db.query<{ kingdom_id: string; points: number }>(
      `select kingdom_id, points from score_events where kind = 'treaty_keep'`,
    );
    const paid = new Map(rows.map((r) => [kingdoms.indexOf(r.kingdom_id), r.points]));
    expect([paid.get(0), paid.get(1), paid.get(2), paid.get(3)]).toEqual([5, 10, 10, undefined]);
  });

  it('announces an opening once, and the castle journal lists the alliances', async () => {
    await pact(0, 1, 'nonAggression');
    await pact(1, 2, 'defensive');
    const seasonId = map.season.id;
    await completeEraOpening(db, { seasonId, kind: 'castle' }, plan().castleAt);
    await completeJournal(db, { seasonId }, plan().castleAt);
    const pushes = await db.query<{ title: string }>('select title from push_outbox');
    expect(pushes.map((p) => p.title)).toEqual(Array(4).fill('القلعة اتفتحت'));
    const [entry] = await db.query<{ data: JournalData }>('select data from chronicle_entries');
    expect(entry?.data.era).toEqual({ opened: ['castle'], alliances: [{ a: 'لاعب1', b: 'لاعب2' }] });
    expect(formatGroupJournal(entry?.data as JournalData, '')).toContain('الأحلاف: لاعب1 مع لاعب2');
  });

  it('gives the lower half one ruin charge back when an era opens', async () => {
    const spent = {
      revision: 3,
      charges: 0,
      updatedAtMs: plan().warAt,
      clearedRuins: [],
      unlockedRelics: [],
      selectedRelic: null,
      trapCharges: {},
    };
    await db.query('update kingdoms set expedition = $1::jsonb', [JSON.stringify(spent)]);
    await awardLandRace(db, map.season.id, kingdom(0), map.regions[0]?.id ?? '', T0);
    await awardLandRace(db, map.season.id, kingdom(1), map.regions[1]?.id ?? '', T0);
    await completeEraOpening(db, { seasonId: map.season.id, kind: 'war' }, plan().warAt);
    const charges = await Promise.all(
      kingdoms.map(
        async (k) =>
          (
            await db.query<{ c: number }>(
              `select (expedition->>'charges')::int as c from kingdoms where id = $1`,
              [k],
            )
          )[0]?.c,
      ),
    );
    expect(charges).toEqual([0, 0, 1, 1]);
  });
});
