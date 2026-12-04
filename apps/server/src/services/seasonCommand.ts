import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

/** Lock in the same order as the worker so a command cannot write after finalization. */
export async function lockCommandSeason(tx: Queryable, kingdomId: string, at: number): Promise<string> {
  const [season] = await tx.query<{ id: string; status: string; ends_at: Date | null }>(
    `select s.id, s.status, s.ends_at from seasons s join kingdoms k on k.season_id = s.id
     where k.id = $1 for no key update of s`,
    [kingdomId],
  );
  if (!season) throw new ApiError(404, 'not_found');
  if (season.status === 'ended' || (season.ends_at && at >= season.ends_at.getTime()))
    throw new ApiError(409, 'season_over');
  if (season.status !== 'active') throw new ApiError(409, 'season_not_started');
  return season.id;
}
