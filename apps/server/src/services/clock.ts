/**
 * The season clock (speed + truce switch) stored in `seasons.config` (docs/decisions.md, 2026-12-02).
 * Rules in `@mamalik/shared` are in game time; these helpers read the season's clock so callers can scale.
 */
import { clockOf, seasonSettingsFrom, type SeasonClock, type SeasonSettings } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export async function seasonSettings(q: Queryable, seasonId: string): Promise<SeasonSettings> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonSettingsFrom(row?.config);
}

export async function seasonClock(q: Queryable, seasonId: string): Promise<SeasonClock> {
  return clockOf(await seasonSettings(q, seasonId));
}

export async function kingdomClock(q: Queryable, kingdomId: string): Promise<SeasonClock> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return clockOf(seasonSettingsFrom(row?.config));
}
