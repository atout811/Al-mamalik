import { expect, it } from 'vitest';
import {
  BATTLE_LIVE,
  capForRate,
  currentAmount,
  GUARANTEED_WARNING_HOURS,
  isTruce,
  MS_PER_HOUR,
  nextJournalAt,
  STORAGE_HOURS,
  toLocal,
} from '@mamalik/shared';
import { buildApp } from '../../../server/src/app.ts';
import { supabaseVerifier } from '../../../server/src/auth.ts';
import type { JournalView } from '../../../server/src/services/journal.ts';
import type { KingdomView } from '../../../server/src/services/kingdoms.ts';
import { createSeason, joinSeason, startSeason } from '../../../server/src/services/seasons.ts';
import { createTestDb } from '../../../server/src/test/testDb.ts';
import { tick } from '../tick.ts';
import { playtestVerifier } from './auth.ts';
import { createClock, type ClockView } from './clock.ts';
import { registerPlaytestRoutes, type Notifications } from './routes.ts';
import { preparePlaytestTables } from './storage.ts';

it('reanchors speed and pause changes without shifting game time', () => {
  let real = 1000;
  const clock = createClock({ realOrigin: real, gameOrigin: 5000, speed: 360, paused: false }, () => real);
  real += 2000;
  expect(clock.now()).toBe(5000 + 720_000);
  clock.apply(clock.next({ speed: 90, paused: true, advanceHours: 2 }));
  const pausedAt = clock.now();
  expect(pausedAt).toBe(725_000 + 2 * MS_PER_HOUR);
  real += 10_000;
  expect(clock.view()).toEqual({ gameNow: pausedAt, speed: 90, paused: true });
  clock.apply(clock.next({ paused: false }));
  real += 1000;
  expect(clock.now()).toBe(pausedAt + 90_000);
});

it('runs game time through the truce, a march warning, the journal and storage over 24 hours', async () => {
  const startsAt = Date.UTC(2026, 10, 23, 21); // 23:00 Cairo
  const db = await createTestDb();
  const clock = createClock({ realOrigin: 0, gameOrigin: startsAt, speed: 360, paused: true }, () => 0);
  const verify = playtestVerifier(db, async () => {
    throw new Error('bad token');
  });
  const app = buildApp({
    db,
    verifyToken: supabaseVerifier({ supabaseUrl: 'http://127.0.0.1:3100', jwtSecret: 'test' }),
    now: clock.now,
  });

  const bot = (n: number) => ({ authorization: `Bearer playtest:bot${n}` });
  try {
    const { seasonId } = await createSeason(db, { name: 'Day test', seatsMax: 3, startsAt, seed: 'clock' });
    const kingdoms: string[] = [];
    for (const n of [1, 2, 3]) {
      const { id: userId } = await verify(`playtest:bot${n}`);
      const { kingdomId } = await joinSeason(db, { userId, seasonId, kingdomName: `bot${n}`, now: startsAt });
      kingdoms.push(kingdomId);
    }

    await startSeason(db, seasonId, startsAt);
    const [a, b, c] = kingdoms;
    await preparePlaytestTables(db);
    expect((await app.inject('/dev/clock')).statusCode).toBe(404);
    expect((await app.inject({ url: '/me', headers: bot(1) })).statusCode).toBe(401);
    // Use a high producer so the 12-hour formula exceeds the baseline storage floor.
    const cap = capForRate(100);
    expect(cap).toBe(100 * STORAGE_HOURS);
    await db.query(
      'update kingdoms set wood_amount = 0, wood_rate_per_hour = 100, wood_cap = $2 where id = $1',
      [c, cap],
    );
    await db.query(
      "delete from scheduled_events where type = 'popularity_watch' and payload->>'kingdomId' = $1",
      [c],
    );

    // Route registration is separate from the normal app, which exposes no playtest routes.
    const local = buildApp({ db, verifyToken: verify, now: clock.now });
    registerPlaytestRoutes(local, db, clock, verify, seasonId);
    try {
      const fresh = { authorization: 'Bearer playtest:scout_1' };
      const firstLogin = (await local.inject({ url: '/me', headers: fresh })).json();
      expect(firstLogin.player.displayName).toBe('scout_1');
      expect((await local.inject({ url: '/me', headers: fresh })).json()).toEqual(firstLogin);
      expect(
        (await local.inject({ url: '/me', headers: { authorization: 'Bearer invalid' } })).statusCode,
      ).toBe(401);
      const get = async (n: number): Promise<KingdomView> =>
        (await local.inject({ url: `/kingdoms/${kingdoms[n - 1]}`, headers: bot(n) })).json().kingdom;
      const jump = async (advanceHours: number): Promise<ClockView> => {
        const reply = await local.inject({ url: '/dev/clock', method: 'POST', payload: { advanceHours } });
        expect(reply.statusCode).toBe(200);
        return reply.json();
      };
      const change = (path: string, payload: object, method: 'POST' | 'PUT' = 'POST') =>
        local.inject({
          url: `/kingdoms/${a}/${path}`,
          method,
          headers: bot(1),
          payload,
        });

      const close = await jump(3);
      expect(isTruce(close.gameNow)).toBe(true);
      const { capitalRegionId } = await get(1);
      const build = await change('builds', { regionId: capitalRegionId, type: 'barracks' });
      expect(build.statusCode).toBe(201);
      const buildEnd: number = build.json().kingdom.queue[0].completesAt;
      const fort = await change('fortifications', { place: [{ kind: 'wall_wood', col: 0, row: 0 }] });
      expect(fort.statusCode).toBe(201);
      const fortEnd: number = fort.json().kingdom.fort.order.completesAt;
      expect((await change('garrison', { rule: 'reserve_to_breach' }, 'PUT')).statusCode).toBe(200);

      await jump(1);
      expect((await change('training', { unit: 'spearman', count: 6 })).statusCode).toBe(201);
      await jump(1);
      // Exercise a one-hop frontier raid so the march can finish within the first 24 hours.
      const target = (await get(1)).regions.find((r) => r.id !== capitalRegionId);
      await db.query('update regions set owner_kingdom_id = $2 where id = $1', [target?.id, b]);
      const march = await change('marches', {
        fromRegionId: capitalRegionId,
        targetRegionId: target?.id,
        units: { spearman: 6 },
      });
      expect(march.statusCode).toBe(201);
      const incoming = (await get(2)).incoming[0];
      expect(incoming?.fromKingdomName).toBe('bot1');
      const arrive = incoming?.arrivesAt ?? 0;
      expect(arrive - clock.now()).toBeGreaterThanOrEqual(GUARANTEED_WARNING_HOURS * MS_PER_HOUR);
      expect(arrive).toBeGreaterThanOrEqual(
        nextJournalAt(close.gameNow) + GUARANTEED_WARNING_HOURS * MS_PER_HOUR,
      );
      expect(isTruce(arrive)).toBe(false);
      const notes = async () =>
        (await local.inject({ url: '/dev/notifications', headers: bot(2) })).json<Notifications>();
      expect((await notes()).unread).toBe(1);
      expect(
        (await local.inject({ url: '/dev/notifications/read', method: 'POST', headers: bot(2) })).statusCode,
      ).toBe(204);
      expect((await notes()).unread).toBe(0);

      expect((await jump(19)).gameNow).toBe(startsAt + 24 * MS_PER_HOUR);
      expect(await tick(db, clock.now(), null)).toEqual({ events: 0, pushes: 0 });
      expect((await get(2)).incoming).toHaveLength(0);
      // The fight takes game time (M5 step 7): it starts when the army arrives and is reported when it ends.
      const foughtAt = (await get(1)).battles[0]?.foughtAt ?? 0;
      expect(foughtAt - arrive).toBeGreaterThanOrEqual(BATTLE_LIVE.field.minMinutes * 60_000);
      expect(foughtAt - arrive).toBeLessThanOrEqual(BATTLE_LIVE.field.maxMinutes * 60_000);
      expect((await notes()).unread).toBeGreaterThan(0);
      const { journals } = (
        await local.inject({ url: `/seasons/${seasonId}/journals`, headers: bot(1) })
      ).json<{ journals: JournalView[] }>();
      expect(journals).toHaveLength(1);
      expect(journals[0]?.publishedAt).toBe(nextJournalAt(startsAt));
      expect(toLocal(journals[0]?.publishedAt ?? 0).hour).toBe(9);
      const wood = (await get(3)).resources.wood;
      expect(wood.updatedAt).toBe(startsAt);
      expect(currentAmount(wood, startsAt + 12 * MS_PER_HOUR)).toBe(cap);
      expect(currentAmount(wood, clock.now())).toBe(cap);

      const [timestamps] = await db.query<{ building: Date; fort: Date; garrison: Date; founding: Date }>(
        `select
        (select updated_at from buildings where kingdom_id = $1 and type = 'barracks') as building,
        (select built_at from fortifications where kingdom_id = $1) as fort,
        (select updated_at from garrisons where kingdom_id = $1) as garrison,
        (select created_at from kingdoms where id = $2) as founding`,
        [a, b],
      );
      expect(timestamps?.building.getTime()).toBe(buildEnd);
      expect(timestamps?.fort.getTime()).toBe(fortEnd);
      expect(timestamps?.garrison.getTime()).toBe(close.gameNow);
      expect(timestamps?.founding.getTime()).toBe(startsAt);
    } finally {
      await local.close();
    }
  } finally {
    await app.close();
    await db.close();
  }
}, 30_000);
