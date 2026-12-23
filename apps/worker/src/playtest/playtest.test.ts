import { expect, it } from 'vitest';
import { MS_PER_HOUR } from '@mamalik/shared';
import { buildApp } from '../../../server/src/app.ts';
import { supabaseVerifier } from '../../../server/src/auth.ts';
import { enqueuePush } from '../../../server/src/services/push.ts';
import { seedActiveSeason } from '../../../server/src/test/fixtures.ts';
import { createTestDb } from '../../../server/src/test/testDb.ts';
import { playtestVerifier } from './auth.ts';
import { createClock, type ClockView } from './clock.ts';
import { registerPlaytestRoutes, type Notifications, type Snapshot } from './routes.ts';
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

it('serves the playtest routes on a seeded v2 season', async () => {
  const startsAt = Date.UTC(2026, 11, 2, 10);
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
    const seats = [];
    for (const n of [1, 2, 3]) seats.push({ id: (await verify(`playtest:bot${n}`)).id, name: `bot${n}` });
    const { seasonId, kingdoms } = await seedActiveSeason(db, seats, startsAt);
    await preparePlaytestTables(db);
    // The normal app exposes no playtest routes.
    expect((await app.inject('/dev/clock')).statusCode).toBe(404);
    expect((await app.inject({ url: '/me', headers: bot(1) })).statusCode).toBe(401);

    const local = buildApp({ db, verifyToken: verify, now: clock.now });
    registerPlaytestRoutes(local, db, clock, verify, seasonId);
    try {
      const me = (await local.inject({ url: '/me', headers: bot(1) })).json();
      expect(me.kingdoms).toEqual([{ id: kingdoms[0]?.id, seasonId, name: 'bot1' }]);

      const advanced = await local.inject({
        url: '/dev/clock',
        method: 'POST',
        payload: { advanceHours: 2 },
      });
      expect(advanced.json<ClockView>().gameNow).toBe(startsAt + 2 * MS_PER_HOUR);

      await enqueuePush(db, seats[1]?.id ?? '', { kind: 'other', title: 't', body: 'hello', url: '/' });
      const notes = async () =>
        (await local.inject({ url: '/dev/notifications', headers: bot(2) })).json<Notifications>();
      expect(await notes()).toEqual({ unread: 1, latest: [{ title: 't', body: 'hello' }] });
      expect(
        (await local.inject({ url: '/dev/notifications/read', method: 'POST', headers: bot(2) })).statusCode,
      ).toBe(204);
      expect((await notes()).unread).toBe(0);

      const snap = (await local.inject('/dev/snapshot')).json<Snapshot>();
      expect(snap.season).toEqual({ id: seasonId, startsAt, endsAt: startsAt + 21 * 24 * MS_PER_HOUR });
      expect(snap.kingdoms.map((k) => [k.name, k.regions.length, k.rank])).toEqual([
        ['bot1', 1, 1],
        ['bot2', 1, 1],
        ['bot3', 1, 1],
      ]);
      expect(snap.battleCount).toBe(0);
      expect((await local.inject('/dev/battles')).json()).toEqual({ battles: [] });
    } finally {
      await local.close();
    }
  } finally {
    await app.close();
    await db.close();
  }
});
