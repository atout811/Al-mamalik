-- Milestone 1, step 8: the chronicle. One row per season per kind per Cairo day; the daily journal
-- ("جرنال الممالك") is kind = 'daily_journal'. `data` holds the structured facts (per kingdom + battles),
-- `body` the ready-to-copy group text. Written once by the worker at 09:00 Cairo, never edited.
create table public.chronicle_entries (
  id            uuid primary key default gen_random_uuid(),
  season_id     uuid not null references public.seasons (id) on delete cascade,
  kind          text not null,
  -- Cairo calendar date the entry was published on, e.g. '2026-11-21'.
  day           text not null,
  body          text not null,
  data          jsonb not null default '{}'::jsonb,
  published_at  timestamptz not null,
  created_at    timestamptz not null default now(),
  unique (season_id, kind, day)
);

create index chronicle_entries_season_idx on public.chronicle_entries (season_id, published_at desc);

alter table public.chronicle_entries enable row level security;
