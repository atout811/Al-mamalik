-- Playtest round 2, pass 2 (late game and catch-up).
--   * citadel_hours: one row per hour of the Great Citadel's hourly points. The primary key makes the
--     hourly event idempotent (a retried tick cannot pay twice).
--   * battles.vs_leader: the attacker beat the #1 kingdom, so that win counts 1.5x (GDD).
--   * Seasons already running get their phase events and first citadel tick.
create table public.citadel_hours (
  season_id  uuid not null references public.seasons (id) on delete cascade,
  hour_at    timestamptz not null,
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  points     integer not null check (points > 0),
  primary key (season_id, hour_at)
);

create index citadel_hours_kingdom_idx on public.citadel_hours (kingdom_id);

alter table public.citadel_hours enable row level security;

alter table public.battles add column vs_leader boolean not null default false;

-- Phase length in whole days is round(days / 3) and round(2 days / 3), as packages/shared/season/phases.ts.
with s as (
  select id, starts_at, ends_at,
         floor(extract(epoch from (ends_at - starts_at)) / 86400 + 1) as days
  from public.seasons
  where status <> 'ended'
),
p as (
  select id, starts_at, ends_at,
         starts_at + round(days / 3.0)::int * interval '1 day' as contest_at,
         starts_at + round(days * 2 / 3.0)::int * interval '1 day' as endgame_at
  from s
)
insert into public.scheduled_events (season_id, type, payload, fires_at, idempotency_key)
select id, 'season_phase', jsonb_build_object('seasonId', id, 'index', 2), contest_at,
       'season_phase:' || id || ':2'
from p where contest_at > now()
union all
select id, 'season_phase', jsonb_build_object('seasonId', id, 'index', 3), endgame_at,
       'season_phase:' || id || ':3'
from p where endgame_at > now()
union all
select id, 'citadel_tick', jsonb_build_object('seasonId', id),
       greatest(contest_at + interval '1 hour', date_trunc('hour', now()) + interval '1 hour'),
       'citadel_tick:' || id || ':' ||
         to_char(greatest(contest_at + interval '1 hour', date_trunc('hour', now()) + interval '1 hour')
                   at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
from p
on conflict (idempotency_key) do nothing;
