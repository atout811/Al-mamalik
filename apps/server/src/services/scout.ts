import { snapshotFromLog, type ScoutSnapshot, type SiegeLog } from '@mamalik/shared';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';

/**
 * Last-seen data for an enemy region: what the player's own latest fight there showed (walls, gate, towers
 * and the defenders counted then). Hidden traps and the defence rule never appear. `null` = never seen.
 * (Spies are a later milestone; a fight is the only way to see a capital for now.)
 */
export async function getScout(
  db: Db,
  userId: string,
  kingdomId: string,
  regionId: string,
): Promise<ScoutSnapshot | null> {
  const [kingdom] = await db.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (!kingdom || kingdom.player_id !== userId) throw new ApiError(404, 'not_found');
  const [row] = await db.query<{ log: SiegeLog; fought_at: Date }>(
    `select log, fought_at from battles where attacker_kingdom_id = $1 and region_id = $2
     order by fought_at desc limit 1`,
    [kingdomId, regionId],
  );
  if (!row || row.log.version !== 2) return null;
  return snapshotFromLog(row.log, regionId, row.fought_at.getTime());
}
