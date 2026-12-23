import { eraPlanFrom, isV6Unit, unitsAtSeasonTime } from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

/** Lock in the same order as the worker so a command cannot write after finalization. */
export async function lockCommandSeason(
  tx: Queryable,
  kingdomId: string,
  at: number,
  unit?: string,
): Promise<string> {
  const [season] = await tx.query<{
    id: string;
    status: string;
    arabian_dawn: boolean;
    config: unknown;
    starts_at: Date;
    ends_at: Date | null;
  }>(
    `select s.id, s.status, s.config, s.ends_at, s.starts_at, s.config->>'arabianDawn' = 'true' as arabian_dawn from seasons s join kingdoms k on k.season_id = s.id
     where k.id = $1 for no key update of s`,
    [kingdomId],
  );
  if (!season) throw new ApiError(404, 'not_found');
  if (season.status === 'ended' || (season.ends_at && at >= season.ends_at.getTime()))
    throw new ApiError(409, 'season_over');
  if (season.status !== 'active') throw new ApiError(409, 'season_not_started');
  if (isV6Unit(unit) && season.arabian_dawn && season.ends_at) {
    const available = unitsAtSeasonTime(
      {
        arabianDawn: true,
        startsAt: season.starts_at.getTime(),
        endsAt: season.ends_at.getTime(),
        eraPlan: eraPlanFrom(season.config),
      },
      at,
    );
    if (!available.includes(unit)) throw new ApiError(409, 'unit_unavailable');
  }
  return season.id;
}
