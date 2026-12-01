import type { Queryable } from '@mamalik/server/db';
import type { ClockState } from './clock.ts';

export async function preparePlaytestTables(db: Queryable): Promise<void> {
  await db.query(`create table if not exists local_db.playtest (
    singleton boolean primary key default true check (singleton),
    season_id uuid not null references seasons (id),
    clock jsonb not null
  )`);
  await db.query(`create table if not exists local_db.notification_reads (
    player_id uuid primary key references players (id), through_id bigint not null
  )`);
}

export async function saveClock(db: Queryable, seasonId: string, clock: ClockState): Promise<void> {
  await db.query(
    `insert into local_db.playtest (season_id, clock) values ($1, $2::jsonb)
    on conflict (singleton) do update set season_id = excluded.season_id, clock = excluded.clock`,
    [seasonId, JSON.stringify(clock)],
  );
}
