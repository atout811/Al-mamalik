/**
 * The season clock (speed + truce switch) stored in `seasons.config` (docs/decisions.md, 2026-12-02).
 * Rules in `@mamalik/shared` are in game time; these helpers read the season's clock so callers can scale.
 */
import {
  clockOf,
  daySpeed,
  seasonCombatV6,
  seasonIsActiveEconomy,
  seasonSettingsFrom,
  type ClashClock,
  type SeasonClock,
  type SeasonSettings,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export async function seasonSettings(q: Queryable, seasonId: string): Promise<SeasonSettings> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonSettingsFrom(row?.config);
}

export async function seasonClock(q: Queryable, seasonId: string): Promise<SeasonClock> {
  return clockOf(await seasonSettings(q, seasonId));
}

/** Staged daily clash seasons only; existing scheduled marches are never reinterpreted. */
export async function seasonClashClock(
  q: Queryable,
  seasonId: string,
): Promise<(ClashClock & { endsAt: number | null }) | null> {
  const [row] = await q.query<{ config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    'select config, starts_at, ends_at from seasons where id = $1',
    [seasonId],
  );
  if (
    !row?.starts_at ||
    !row.config ||
    typeof row.config !== 'object' ||
    !('dailyClash' in row.config) ||
    row.config.dailyClash !== true
  )
    return null;
  return {
    startsAt: row.starts_at.getTime(),
    speed: daySpeed(seasonSettingsFrom(row.config)),
    endsAt: row.ends_at?.getTime() ?? null,
  };
}

export async function kingdomClock(q: Queryable, kingdomId: string): Promise<SeasonClock> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return clockOf(seasonSettingsFrom(row?.config));
}

/** Always true, see `seasonCombatV6`. */
export async function seasonIsCombatV6(_q: Queryable, _seasonId: string): Promise<boolean> {
  return seasonCombatV6();
}

/** The season's resources come from playing (ECO-03). */
export async function kingdomIsActive(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonIsActiveEconomy(row?.config);
}
