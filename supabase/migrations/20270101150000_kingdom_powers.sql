-- The corridors of the four powers (2027-01-01). New seasons opt in through seasons.config.powers; running seasons never
-- read any of this. Must be applied before the server that reads it.

-- How far a kingdom has come down each corridor. At the end of one it has the power until the season ends.
create table public.kingdom_corridors (
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  power      text not null check (power in ('storm', 'dome', 'reaper', 'net')),
  -- Stages won, in order. The fifth is the beast that guards the power.
  stage      smallint not null default 0 check (stage between 0 and 5),
  -- What is left of the beast: what a kingdom did to her stays done. Null: nobody touched her.
  beast_left integer check (beast_left >= 0),
  -- Half way he may take the power into one battle.
  tried_at   timestamptz,
  won_at     timestamptz,
  primary key (kingdom_id, power)
);
alter table public.kingdom_corridors enable row level security;

-- A fight in a corridor. Nobody waits for it, so it has no end of its own: whoever left it finds it where it was.
create table public.corridor_fights (
  id          uuid primary key default gen_random_uuid(),
  season_id   uuid not null references public.seasons (id) on delete cascade,
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  power       text not null check (power in ('storm', 'dome', 'reaper', 'net')),
  stage       smallint not null check (stage between 1 and 5),
  status      text not null default 'open' check (status in ('open', 'done')),
  opened_at   timestamptz not null,
  -- The way in he chose, what it took, and what it pays if he wins.
  door        text check (door in ('risk', 'need', 'hero')),
  tries       smallint not null default 0 check (tries between 0 and 12),
  pays        jsonb not null default '{}'::jsonb,
  seed        text not null,
  setup       jsonb not null,
  orders      jsonb not null default '[]'::jsonb,
  finished_at timestamptz,
  result      jsonb
);
create unique index corridor_fights_one_open on public.corridor_fights (kingdom_id) where status = 'open';
create index corridor_fights_kingdom_idx on public.corridor_fights (kingdom_id);
create index corridor_fights_season_idx on public.corridor_fights (season_id);
alter table public.corridor_fights enable row level security;
