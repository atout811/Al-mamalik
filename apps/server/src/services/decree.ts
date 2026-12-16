import {
  decreeForDay,
  seasonDayEndsAt,
  seasonDayInfo,
  seasonSettingsFrom,
  type DailyDecree,
  type SeasonClock,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { recomputeEconomy } from './build.ts';

export const DAILY_DECREE_EVENT = 'daily_decree';

interface DecreeSeason {
  id: string;
  map_seed: string;
  starts_at: Date;
  decrees_from: Date | null;
  ends_at: Date;
  config: unknown;
}

export function seasonDecree(
  season: DecreeSeason,
  now: number,
): {
  day: number;
  total: number;
  decree: DailyDecree;
  clock: SeasonClock;
  nextAt: number;
} {
  const clock = seasonSettingsFrom(season.config);
  const startsAt = season.starts_at.getTime();
  const { day, total } = seasonDayInfo({ startsAt, endsAt: season.ends_at.getTime(), clock }, now);
  return {
    day,
    total,
    decree: decreeForDay(season.map_seed, day),
    clock,
    nextAt: seasonDayEndsAt(clock, startsAt, day),
  };
}

export async function decreeForKingdom(tx: Queryable, kingdomId: string, now: number) {
  const [season] = await tx.query<DecreeSeason>(
    `select s.id, s.config, s.map_seed, s.starts_at, s.ends_at, s.decrees_from from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and s.starts_at is not null and s.ends_at is not null and s.map_seed is not null`,
    [kingdomId],
  );
  return season?.decrees_from && now >= season.decrees_from.getTime() && now < season.ends_at.getTime()
    ? seasonDecree(season, now).decree
    : null;
}

export async function scheduleDecree(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  startsAt: number,
  endsAt: number,
  clock: SeasonClock,
) {
  const at = seasonDayEndsAt(clock, startsAt, 1);
  await scheduleBoundary(tx, seasonId, kingdomId, at, endsAt);
}

async function scheduleBoundary(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  at: number,
  endsAt: number,
) {
  if (at >= endsAt) return;
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
    [
      seasonId,
      DAILY_DECREE_EVENT,
      JSON.stringify({ kingdomId }),
      new Date(at).toISOString(),
      `decree:${kingdomId}:${at}`,
    ],
  );
}

export async function completeDecree(tx: Queryable, payload: Record<string, unknown>, at: number) {
  if (typeof payload.kingdomId !== 'string') throw new Error('Invalid decree event');
  const [season] = await tx.query<DecreeSeason>(
    `select s.id, s.config, s.map_seed, s.starts_at, s.ends_at, s.decrees_from from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and s.status = 'active'`,
    [payload.kingdomId],
  );
  if (!season || season.ends_at.getTime() <= at) return;
  const { nextAt } = seasonDecree(season, at);
  await recomputeEconomy(tx, payload.kingdomId, at);
  await scheduleBoundary(tx, season.id, payload.kingdomId, nextAt, season.ends_at.getTime());
}
