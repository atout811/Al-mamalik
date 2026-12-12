-- Gold market (owner decision, 2026-12-12): how many bundles a kingdom bought and sold of each resource during
-- one market day (a day runs from one 21:00 Cairo clash to the next). The price of the next bundle follows
-- these counters; a new day simply starts a new row, so nothing needs resetting.
create table public.market_counters (
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  market_day  text not null check (market_day ~ '^\d{4}-\d{2}-\d{2}$'),
  resource    text not null check (resource in ('food', 'wood', 'stone', 'iron')),
  bought      integer not null default 0 check (bought >= 0),
  sold        integer not null default 0 check (sold >= 0),
  updated_at  timestamptz not null default now(),
  primary key (kingdom_id, market_day, resource)
);

alter table public.market_counters enable row level security;
