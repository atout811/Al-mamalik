import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { FINAL_JOURNAL_KIND, JOURNAL_KIND, type InboxView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import type { Db } from './db.ts';
import { addInbox, listInbox, markInboxSeen } from './services/inbox.ts';
import { listJournals } from './services/journal.ts';
import { getSeasonMap } from './services/rooms.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-8' });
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
  for (const who of [B, C]) {
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  }
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
});

afterEach(() => db.close());

describe('M5 server boundary & concurrency probes', () => {
  it('concurrent getSeasonMap calls crossing season.ends_at both return finalStandings', async () => {
    const [season] = await db.query<{ id: string; ends_at: Date }>('select id, ends_at from seasons');
    const endAt = season?.ends_at.getTime() ?? 0;

    // Interleave: Caller B reads initialSeason while status is still 'active',
    // then Caller A settles season_end before Caller B calls processDueEvents.
    let interleaved = false;
    const delayedDb: Db = {
      query: async <T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) => {
        const rows = await db.query<T>(sql, params);
        if (!interleaved && sql.includes('from seasons') && sql.includes('room_id = $1')) {
          interleaved = true;
          await getSeasonMap(db, A, roomId, endAt);
        }
        return rows;
      },
      transaction: (fn) => db.transaction(fn),
      close: () => db.close(),
    };

    const [mapB, mapA] = await Promise.all([
      getSeasonMap(delayedDb, B, roomId, endAt),
      getSeasonMap(db, A, roomId, endAt),
    ]);
    expect(mapA.finalStandings).toBeDefined();
    expect(mapA.finalStandings?.length).toBeGreaterThan(0);
    // Regression check: Caller B should also receive finalStandings once season_end has settled.
    expect(mapB.finalStandings).toBeDefined();
    expect(mapB.finalStandings?.length).toBeGreaterThan(0);
  });

  it('fog-of-war consistency: visible vs unseen vs remembered across repeated reads', async () => {
    const initial = await getSeasonMap(db, A, roomId, clock);
    const kA = initial.myKingdomId;
    if (!kA) throw new Error('Missing kingdom');
    const myRegions = initial.regions.filter((r) => r.ownerId === kA);
    expect(myRegions.length).toBeGreaterThan(0);

    for (const r of initial.regions) {
      if (r.fog === 'unseen') {
        expect(r.slots).toBeNull();
        expect(r.garrison).toBeNull();
        expect(r.economy).toBeNull();
      }
      if (r.ownerId === kA) {
        expect(r.fog).toBe('visible');
        expect(r.slots).not.toBeNull();
        expect(r.garrison).not.toBeNull();
      }
    }

    const hiddenRegion = initial.regions.find((r) => r.fog === 'unseen' && !r.isCapital);
    expect(hiddenRegion).toBeDefined();
    if (!hiddenRegion) throw new Error('Missing hidden region');
    await db.query(
      "insert into garrisons (region_id, unit_type, count) values ($1, 'spearman', 77) on conflict (region_id, unit_type) do update set count = excluded.count",
      [hiddenRegion.id],
    );

    const afterRepeat = await getSeasonMap(db, A, roomId, clock + 1000);
    const sameHidden = afterRepeat.regions.find((r) => r.id === hiddenRegion.id);
    if (!sameHidden) throw new Error('Missing hidden region after repeat');
    expect(sameHidden.fog).toBe('unseen');
    expect(sameHidden.garrison).toBeNull();
    expect(sameHidden.ownerId).toBeNull();

    const snapshotTarget = initial.regions.find(
      (r) => r.fog === 'unseen' && !r.isCapital && r.id !== hiddenRegion.id,
    );
    if (snapshotTarget) {
      await db.query(
        `insert into region_sightings (kingdom_id, region_id, snapshot, seen_at)
         values ($1, $2, $3::jsonb, $4)`,
        [
          kA,
          snapshotTarget.id,
          JSON.stringify({
            ownerId: null,
            name: 'إقليم قديم',
            terrain: 'plains',
            richness: 'ordinary',
            sites: [],
            slotCount: 2,
          }),
          new Date(clock).toISOString(),
        ],
      );
      const withFog = await getSeasonMap(db, A, roomId, clock + 2000);
      const rem = withFog.regions.find((r) => r.id === snapshotTarget.id);
      if (!rem) throw new Error('Missing remembered region');
      expect(rem.fog).toBe('remembered');
      expect(rem.seenAt).toBe(clock);
      expect(rem.name).toBe('إقليم قديم');
      expect(rem.garrison).toBeNull();
    }
  });

  it('inbox pagination and unseen semantics with >50 items and pact_offer', async () => {
    const map = await getSeasonMap(db, A, roomId, clock);
    const kA = map.myKingdomId;
    if (!kA) throw new Error('Missing kingdom');

    await db.transaction(async (tx) => {
      for (let i = 0; i < 65; i++) {
        await addInbox(tx, kA, 'battle', `k:${i}`, { i }, clock + i * 1000);
      }
      await addInbox(tx, kA, 'pact_offer', 'pact:1', { from: 'منى' }, clock + 70_000);
    });

    const view: InboxView = await listInbox(db, kA, clock + 80_000);
    expect(view.unseen).toBe(66);
    expect(view.items).toHaveLength(50);
    expect(view.items[0]?.kind).toBe('pact_offer');

    const afterAll = await markInboxSeen(db, kA, undefined, clock + 90_000);
    expect(afterAll.unseen).toBe(1);
    expect(afterAll.items.map((x) => x.kind)).toEqual(['pact_offer']);
  });

  it('journals pagination respects limit >21 and filters daily entries >= ends_at while keeping season_end', async () => {
    const [season] = await db.query<{ id: string; ends_at: Date }>('select id, ends_at from seasons');
    if (!season) throw new Error('Missing season');
    const seasonId = season.id;
    const endsAt = season.ends_at.getTime();

    for (let i = 1; i <= 25; i++) {
      await db.query(
        `insert into chronicle_entries (season_id, day, kind, body, data, published_at)
         values ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          seasonId,
          `2026-12-${String(i).padStart(2, '0')}`,
          JOURNAL_KIND,
          `يوم ${i}`,
          JSON.stringify({
            dayNumber: i,
            battleTotal: 0,
            battles: [],
            changes: [],
            hero: null,
            flop: null,
            ranking: [],
          }),
          new Date(endsAt - (30 - i) * 3_600_000).toISOString(),
        ],
      );
    }

    await db.query(
      `insert into chronicle_entries (season_id, day, kind, body, data, published_at)
       values ($1, '2026-12-28', $2, 'late daily', $3::jsonb, $4)`,
      [
        seasonId,
        JOURNAL_KIND,
        JSON.stringify({
          dayNumber: 99,
          battleTotal: 0,
          battles: [],
          changes: [],
          hero: null,
          flop: null,
          ranking: [],
        }),
        new Date(endsAt + 1000).toISOString(),
      ],
    );
    await db.query(
      `insert into chronicle_entries (season_id, day, kind, body, data, published_at)
       values ($1, '2026-12-29', $2, 'final journal', $3::jsonb, $4)`,
      [
        seasonId,
        FINAL_JOURNAL_KIND,
        JSON.stringify({
          dayNumber: 100,
          finalStandings: [],
          battleTotal: 0,
          battles: [],
          changes: [],
          hero: null,
          flop: null,
          ranking: [],
        }),
        new Date(endsAt + 2000).toISOString(),
      ],
    );

    const limited = await listJournals(db, seasonId, '', 10);
    expect(limited).toHaveLength(10);
    expect(limited[0]?.dayNumber).toBe(100);
    expect(limited[0]?.finalStandings).toEqual([]);
    expect(limited.some((j) => j.dayNumber === 99)).toBe(false);

    const defaultLimited = await listJournals(db, seasonId, '');
    expect(defaultLimited).toHaveLength(21);

    const all = await listJournals(db, seasonId, '', 50);
    expect(all).toHaveLength(26);
    expect(all[0]?.dayNumber).toBe(100);
    expect(all[1]?.dayNumber).toBe(25);
  });
});
