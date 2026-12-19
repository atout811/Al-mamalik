-- Combat V6 step 6 (2026-12-19): objective scoring ledger and the 4 h core loot shield. NOT applied anywhere.
-- A V6 season's live score = land (10 x sqrt regions) + independent capital + the sum of this ledger.
create table public.score_events (
  id          uuid primary key default gen_random_uuid(),
  season_id   uuid not null references public.seasons (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  kingdom_id  uuid not null,
  kind        text not null check (kind in ('ranked_win', 'key_hold', 'repel', 'treaty_keep', 'betrayal_win')),
  -- Treaty keep and betrayal win share the slot 'treaty': at most one of them per player per day.
  slot        text not null check (slot in ('ranked_win', 'key_hold', 'repel', 'treaty')),
  -- Game day: the Cairo date ('2026-12-19'), or 'gN' in a paced season.
  cairo_day   text not null,
  points      integer not null check (points > 0),
  -- What earned it: a battle id, a region id or a treaty id (text, for audit only).
  ref         text,
  awarded_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  foreign key (season_id, kingdom_id) references public.kingdoms (season_id, id) on delete cascade,
  unique (season_id, player_id, slot, cairo_day)
);
create index score_events_kingdom_idx on public.score_events (kingdom_id, awarded_at);
alter table public.score_events enable row level security;

-- Until this moment no core region of this kingdom can be looted again (an attack still fights, but takes no loot).
alter table public.kingdoms add column core_loot_shield_until timestamptz;
