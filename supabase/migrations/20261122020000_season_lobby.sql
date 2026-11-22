-- The capital foreign key is already nullable. A lobby kingdom gets its capital at season start.
alter table public.seasons rename column max_players to seats_max;
alter table public.seasons drop constraint seasons_max_players_check;
alter table public.seasons drop constraint seasons_status_check;
alter table public.seasons
  alter column seats_max set default 20,
  add check (seats_max between 3 and 20),
  add check (status in ('pending', 'active', 'ended', 'cancelled')),
  add column reserve_wedges int not null default 0 check (reserve_wedges between 0 and 2),
  add column start_postponed int not null default 0 check (start_postponed >= 0);

alter table public.start_slots add column is_reserve boolean not null default false;
alter table public.kingdoms
  add column lobby_join_order int,
  add column late_join_catch_up_until timestamptz;

-- Existing maps and their scheduled gameplay are preserved.
insert into public.scheduled_events (season_id, type, payload, fires_at, idempotency_key)
select id, 'season_start', jsonb_build_object('seasonId', id), starts_at, 'season_start:legacy:' || id
from public.seasons where status = 'pending';
