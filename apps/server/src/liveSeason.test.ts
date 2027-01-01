/** Real rooms (owner decision, 2026-12-23): what a season started with the production options looks like. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { districtLayout, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { LIVE_SEASON } from './services/seasonMap.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const as = (n: number) => ({ authorization: `Bearer user:${id(n)}` });
let db: TestDb;
afterEach(() => db.close());

describe('a season in a real room', () => {
  it.each([3, 8, 11, 20])(
    '%i players: districts, the castle, a tower in each, dens and battles led by hand',
    async (players) => {
      db = await createTestDb();
      const app = buildApp({
        ...LIVE_SEASON,
        db,
        verifyToken: async (token) => ({ id: token.slice(5) }),
        now: () => Date.UTC(2026, 11, 24, 10),
      });
      for (let i = 1; i <= players; i++) {
        await db.addAuthUser(id(i));
        await app.inject({
          method: 'PUT',
          url: '/me',
          headers: as(i),
          payload: { displayName: `لاعب ${i}` },
        });
      }
      const room = (
        await app.inject({ method: 'POST', url: '/rooms', headers: as(1), payload: { name: 'شلة' } })
      ).json().room as { id: string; inviteCode: string };
      for (let i = 2; i <= players; i++)
        await app.inject({
          method: 'POST',
          url: '/rooms/join',
          headers: as(i),
          payload: { code: room.inviteCode },
        });
      const started = await app.inject({
        method: 'POST',
        url: `/rooms/${room.id}/start`,
        headers: as(1),
        payload: {},
      });
      expect(started.statusCode).toBe(200);
      const res = await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(players) });
      expect(res.statusCode).toBe(200);
      const map = res.json().map as SeasonMapView;
      const places = map.landmarks?.places ?? [];
      expect(map.kingdoms).toHaveLength(players);
      expect(places.filter((p) => p.kind === 'castle')).toHaveLength(1);
      expect(places.filter((p) => p.kind === 'tower')).toHaveLength(districtLayout(players).counts.length);
      expect(map.season).toMatchObject({ assault: true, den: true, warRules: true });
      expect(map.season.kingdomsMap?.districts).toBeDefined();
      // A kingdom sees its own two reserved lands at the start. Free land that is no landmark is a den.
      expect(map.regions.filter((r) => r.reservedFor === map.myKingdomId)).toHaveLength(2);
      const free = map.regions.filter(
        (r) => r.fog === 'visible' && !r.ownerId && !places.some((p) => p.regionId === r.id),
      );
      expect(free.length).toBeGreaterThanOrEqual(2);
      expect(free.every((r) => r.den)).toBe(true);
      await app.close();
    },
  );
});
