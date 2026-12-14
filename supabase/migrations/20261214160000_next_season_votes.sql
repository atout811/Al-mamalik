-- Al-Mamalik: "I'm in for the next season" votes on an ended season (owner decision 2026-12-14).
-- One row per member who tapped the button; the room owner sees who is ready before opening the lobby.
create table if not exists public.next_season_votes (
  season_id  uuid not null references public.seasons (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  voted_at   timestamptz not null default now(),
  primary key (season_id, player_id)
);

alter table public.next_season_votes enable row level security;
