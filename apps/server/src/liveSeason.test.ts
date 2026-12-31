/** Real rooms (owner decision, 2026-12-23): what a season started with the production options looks like. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autoFormationRanks, RUIN_DETACHMENT, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { LIVE_SEASON } from './services/seasonMap.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const as = (n: number) => ({ authorization: `Bearer user:${id(n)}` });
let db: TestDb;
afterEach(() => db.close());

describe('a season in a real room', () => {
  it.each([
    [3, 0, 0],
    [8, 0, 4],
    [10, 2, 4],
    [20, 4, 8],
  ])('%i players: %i islands, the castle and %i towers', async (players, islands, towers) => {
    db = await createTestDb();
    const app = buildApp({
      ...LIVE_SEASON,
      db,
      verifyToken: async (token) => ({ id: token.slice(5) }),
      now: () => Date.UTC(2026, 11, 24, 10),
    });
    for (let i = 1; i <= players; i++) {
      await db.addAuthUser(id(i));
      await app.inject({ method: 'PUT', url: '/me', headers: as(i), payload: { displayName: `لاعب ${i}` } });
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
    expect(places.filter((p) => p.kind === 'tower')).toHaveLength(towers);
    const [season] = await db.query<{ n: number | null }>(
      `select jsonb_array_length(jsonb_path_query_first(config, '$.kingdomsMap.islands.isles')) as n from seasons where status = 'active'`,
    );
    expect(season?.n ?? 0).toBe(islands);
    // No ruins in new seasons (2026-12-31), and no way in for an older client.
    expect(map.season.ruins).toBe(false);
    const ruin = await app.inject({
      method: 'POST',
      url: `/rooms/${room.id}/expedition`,
      headers: as(1),
      payload: {
        revision: 0,
        action: {
          kind: 'fight',
          puzzleId: 'phalanx_tomb',
          squads: autoFormationRanks(RUIN_DETACHMENT, 'plain'),
        },
      },
    });
    expect(ruin.json().error).toBe('unit_unavailable');
    await app.close();
  });
});
