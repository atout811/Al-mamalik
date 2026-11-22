import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CATCH_UP, MS_PER_HOUR as HOUR, seasonEndsAt, STARTING_ARMY } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { kingdomBonuses } from './services/lateGame.ts';
import { createSeason, joinSeason, startSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';
import { addLobbyPlayers } from './test/startTestSeason.ts';

const start = Date.UTC(2026, 10, 23, 7);
let db: TestDb;
let seasonId: string;

beforeEach(async () => {
  db = await createTestDb();
  ({ seasonId } = await createSeason(db, { name: 'Lobby', seed: 'g1', startsAt: start }));
});
afterEach(async () => db.close());

async function newPlayer() {
  const id = randomUUID();
  await db.addAuthUser(id);
  await db.query('insert into players (id, display_name) values ($1, $2)', [id, id.slice(0, 8)]);
  return id;
}

const counts = () =>
  db.query(
    `select (select count(*)::int from regions where season_id = $1) as regions,
          (select count(*)::int from kingdoms where season_id = $1 and capital_region_id is null) as waiting,
          (select count(*)::int from start_slots where season_id = $1 and is_reserve) as reserves`,
    [seasonId],
  );
const season = () =>
  db.query<{ status: string; starts_at: Date; ends_at: Date; start_postponed: number }>(
    'select status, starts_at, ends_at, start_postponed from seasons where id = $1',
    [seasonId],
  );

describe('season lobby', () => {
  it('postpones once with two, pushes both, then opens with three and accepts a late arrival', async () => {
    await addLobbyPlayers(db, seasonId, start - HOUR, 2);
    expect(await counts()).toEqual([{ regions: 0, waiting: 2, reserves: 0 }]);
    expect(await processDueEvents(db, start)).toBe(1);
    expect(await processDueEvents(db, start)).toBe(0);
    const postponed = start + 24 * HOUR;
    expect((await season())[0]).toMatchObject({
      status: 'pending',
      starts_at: new Date(postponed),
      start_postponed: 1,
    });
    expect(
      await db.query("select distinct player_id from push_outbox where body = 'مستنيين لاعب كمان'"),
    ).toHaveLength(2);
    await addLobbyPlayers(db, seasonId, start + HOUR, 1);
    expect(await processDueEvents(db, postponed)).toBe(1);
    expect(await startSeason(db, seasonId, postponed)).toBe('unchanged');
    expect(await counts()).toEqual([{ regions: 33, waiting: 0, reserves: 1 }]);
    const armies = () =>
      db.query(
        `select a.units, a.status, a.region_id = k.capital_region_id as at_capital
       from armies a join kingdoms k on k.id = a.kingdom_id where a.season_id = $1`,
        [seasonId],
      );
    const starting = { units: STARTING_ARMY, status: 'stationed', at_capital: true };
    expect(await armies()).toEqual(Array.from({ length: 3 }, () => starting));
    expect(
      await db.query(
        "select neutral_garrison from regions where season_id = $1 and terrain = 'great_citadel'",
        [seasonId],
      ),
    ).toEqual([{ neutral_garrison: { spearman: 78, swordsman: 62, archer: 65 } }]);

    const lateAt = postponed + 24 * HOUR;
    const { kingdomId, pending } = await joinSeason(db, {
      userId: await newPlayer(),
      seasonId,
      kingdomName: 'Late arrival',
      now: lateAt,
    });
    expect(pending).toBe(false);
    expect(await armies()).toEqual(Array.from({ length: 4 }, () => starting));
    expect(
      await db.query('select is_reserve, claimed_at from start_slots where kingdom_id = $1', [kingdomId]),
    ).toEqual([{ is_reserve: true, claimed_at: new Date(lateAt) }]);
    const [late] = await db.query(
      'select resources_updated_at, protected_until from kingdoms where id = $1',
      [kingdomId],
    );
    expect(late).toEqual({
      resources_updated_at: new Date(lateAt),
      protected_until: new Date(lateAt + 24 * HOUR),
    });
    expect(await kingdomBonuses(db, seasonId, kingdomId, lateAt + 72 * HOUR - 1)).toMatchObject({
      buildTimeFactor: CATCH_UP.buildTimeFactor,
      trainCostFactor: CATCH_UP.trainCostFactor,
    });
    expect(await kingdomBonuses(db, seasonId, kingdomId, lateAt + 72 * HOUR)).toMatchObject({
      catchUp: false,
    });
    await expect(
      joinSeason(db, {
        userId: await newPlayer(),
        seasonId,
        kingdomName: 'Too late',
        now: postponed + 49 * HOUR,
      }),
    ).rejects.toMatchObject({ code: 'season_closed' });
  });

  it.each([
    { players: 4, days: 14 },
    { players: 5, days: 21 },
  ])(
    'opens a $days-day season for $players players and leaves unused reserves as bandit land',
    async ({ players, days }) => {
      await addLobbyPlayers(db, seasonId, start - HOUR, players);
      expect(await processDueEvents(db, start)).toBe(1);
      expect(await counts()).toEqual([{ regions: 8 * (players + 1) + 1, waiting: 0, reserves: 1 }]);
      expect((await season())[0]).toMatchObject({
        status: 'active',
        ends_at: new Date(seasonEndsAt(start, days)),
      });
      const garrisons = await db.query(
        `select r.neutral_garrison, r.owner_kingdom_id from start_slots s join regions r
           on r.id = any(array_append(s.extra_region_ids, s.capital_region_id))
         where s.season_id = $1 and s.is_reserve and s.kingdom_id is null`,
        [seasonId],
      );
      expect(garrisons).toEqual(
        Array.from({ length: 3 }, () => ({
          neutral_garrison: { spearman: 24 },
          owner_kingdom_id: null,
        })),
      );
      await expect(
        joinSeason(db, {
          userId: await newPlayer(),
          seasonId,
          kingdomName: 'Too late',
          now: start + 49 * HOUR,
        }),
      ).rejects.toMatchObject({ code: 'season_closed' });
    },
  );

  it('lets an authenticated admin start early and ignores the old scheduled start', async () => {
    await addLobbyPlayers(db, seasonId, start - 2 * HOUR, 3);
    const app = buildApp({
      db,
      now: () => start - HOUR,
      verifyToken: async (token) => ({ id: randomUUID(), seasonAdmin: token === 'admin' }),
    });
    const request = (token: string) =>
      app.inject({
        method: 'POST',
        url: `/admin/seasons/${seasonId}/start`,
        headers: { authorization: `Bearer ${token}` },
      });
    try {
      expect((await request('player')).statusCode).toBe(403);
      expect((await request('admin')).json()).toEqual({ result: 'started' });
      expect((await season())[0]?.starts_at).toEqual(new Date(start - HOUR));
      await processDueEvents(db, start);
      expect(await counts()).toEqual([{ regions: 33, waiting: 0, reserves: 1 }]);
    } finally {
      await app.close();
    }
  });

  it('cancels after three postponements', async () => {
    for (let day = 0; day <= 3; day++) {
      expect(await processDueEvents(db, start + day * 24 * HOUR)).toBe(1);
    }
    expect((await season())[0]).toMatchObject({ status: 'cancelled', start_postponed: 3 });
    expect(await counts()).toEqual([{ regions: 0, waiting: 0, reserves: 0 }]);
  });
});
