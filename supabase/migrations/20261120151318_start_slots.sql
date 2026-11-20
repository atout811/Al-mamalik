-- Milestone 1, step 2: joining a season.
-- A season's map is generated once, when the season is created, with one start slot per expected
-- player. Joining claims the next free slot: a capital plus two adjacent regions.

alter table public.seasons
  add column max_players integer not null default 12 check (max_players between 3 and 16),
  add column map_seed    text    not null default '';

create table public.start_slots (
  season_id          uuid    not null references public.seasons (id) on delete cascade,
  slot               integer not null check (slot >= 0),
  -- Joining players take slots in fill_order, so early joiners spread around the map.
  fill_order         integer not null check (fill_order >= 0),
  capital_region_id  uuid    not null,
  extra_region_ids   uuid[]  not null check (cardinality(extra_region_ids) = 2),
  kingdom_id         uuid    unique references public.kingdoms (id) on delete set null,
  claimed_at         timestamptz,
  primary key (season_id, slot),
  unique (season_id, fill_order),
  foreign key (season_id, capital_region_id) references public.regions (season_id, id) on delete cascade
);

create index start_slots_free_idx on public.start_slots (season_id, fill_order) where kingdom_id is null;

alter table public.start_slots enable row level security;
