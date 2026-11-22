import { randomUUID } from 'node:crypto';
import { SEASON_START, type UtcMillis } from '@mamalik/shared';
import { refreshEconomy } from '../services/army.ts';
import { lockKingdom } from '../services/build.ts';
import { joinSeason, startSeason } from '../services/seasons.ts';
import type { TestDb } from './testDb.ts';

export async function addLobbyPlayers(db: TestDb, seasonId: string, at: UtcMillis, count: number) {
  for (let i = 0; i < count; i++) {
    const userId = randomUUID();
    await db.addAuthUser(userId);
    const name = `Fixture ${userId.slice(0, 8)}`;
    await db.query('insert into players (id, display_name) values ($1, $2)', [userId, name]);
    await joinSeason(db, { userId, seasonId, kingdomName: name, now: at });
  }
}

/** Fill any remaining minimum seats after the players a gameplay test exercises have joined. */
export async function startTestSeason(
  db: TestDb,
  seasonId: string,
  at: UtcMillis,
  scenario?: 'no-starting-army',
) {
  const [row] = await db.query<{ players: number }>(
    'select count(*)::int as players from kingdoms where season_id = $1',
    [seasonId],
  );
  await addLobbyPlayers(db, seasonId, at, SEASON_START.minPlayers - (row?.players ?? 0));
  await startSeason(db, seasonId, at);
  if (scenario === 'no-starting-army') {
    // These scenarios exercise training from scratch or set up their own exact forces and crews.
    await db.transaction(async (tx) => {
      await tx.query('delete from armies where season_id = $1', [seasonId]);
      const kingdoms = await tx.query<{ id: string }>('select id from kingdoms where season_id = $1', [
        seasonId,
      ]);
      for (const { id } of kingdoms) {
        const kingdom = await lockKingdom(tx, id);
        if (kingdom) await refreshEconomy(tx, kingdom, at);
      }
    });
  }
}
