/** Real rooms (owner decision, 2026-12-23): what a season started with the production options looks like. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BEAST, CAMPS, districtLayout, ECONOMY_START, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { rankingV6 } from './services/scoreV6.ts';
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
      expect(map.season).toMatchObject({
        assault: true,
        den: true,
        warRules: true,
        activeEconomy: true,
        powers: true,
      });
      expect(map.season.skills).not.toBe(true);
      expect(map.camps?.tries.amount).toBe(CAMPS.tries.first);
      expect(map.corridorNow?.doors.map((d) => d.power)).toEqual([...LIVE_SEASON.powers]);
      // The scorpion and the rukh are on their way.
      const [visits] = await db.query<{ n: number }>('select count(*)::int as n from season_beasts');
      expect(visits?.n).toBe(BEAST.visits.length);
      expect(map.season.kingdomsMap?.districts).toBeDefined();
      // Every capital is rich, with each resource at three stars, and holds the first soldiers.
      const capitals = map.regions.filter((r) => r.isCapital);
      const mine = capitals.find((r) => r.ownerId === map.myKingdomId);
      expect(mine?.richness).toBe('rich');
      expect(mine?.sites?.map((x) => x.kind).sort()).toEqual([
        'farmland',
        'forest',
        'gold_vein',
        'iron_mine',
        'quarry',
      ]);
      expect(mine?.sites?.every((x) => x.stars === 3)).toBe(true);
      expect(mine?.garrison).toEqual({
        shieldbearer: 12,
        halberdier: 12,
        archer: 12,
        cavalry: 12,
        sapper: 12,
      });
      const [all] = await db.query<{ kingdoms: number; men: number }>(
        `select count(distinct r.id)::int as kingdoms, sum(g.count)::int as men
         from garrisons g join regions r on r.id = g.region_id where r.owner_kingdom_id is not null`,
      );
      expect(all).toEqual({ kingdoms: players, men: players * ECONOMY_START.soldiers });
      // A capital is rich for everybody: it is worth no points.
      const [season] = await db.query<{ id: string }>('select id from seasons');
      expect(
        (await rankingV6(db, season?.id ?? '', Date.UTC(2026, 11, 24, 10))).every((r) => r.richRegions === 0),
      ).toBe(true);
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
