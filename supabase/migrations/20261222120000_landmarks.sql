-- Scarce landmarks (owner decision 2026-12-22, trial). Rows exist only in seasons with config.landmarks = true.
create table public.season_landmarks (
  region_id       uuid primary key references public.regions (id) on delete cascade,
  season_id       uuid not null references public.seasons (id) on delete cascade,
  kind            text not null check (kind in ('castle', 'tower')),
  -- When the present owner took it; null while bandits hold it.
  held_since      timestamptz,
  -- Castle only: who earned a power at the last nightly reading, until when, and the one they chose.
  power_holder_id uuid references public.kingdoms (id) on delete set null,
  power_until     timestamptz,
  power           text check (power in ('lighthouse', 'market', 'post')),
  -- Gold from the market power, paid out at the next reading or when the castle falls.
  market_income   integer not null default 0 check (market_income >= 0)
);
create index season_landmarks_season_idx on public.season_landmarks (season_id);
create unique index season_landmarks_castle_idx on public.season_landmarks (season_id) where kind = 'castle';
alter table public.season_landmarks enable row level security;

-- News of the landmarks: one taken, or the castle's power announced.
alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in (
  'battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice',
  'betrayal', 'season_end', 'agreement', 'landmark'
));
