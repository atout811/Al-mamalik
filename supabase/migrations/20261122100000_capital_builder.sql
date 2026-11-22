-- M6 batch B: capital builder 2.0 (the player designs the city).
-- Roads: one row per road tile. Instant and cheap (stone, set in packages/shared/config/capitalCity.ts), so no
-- orders table. They link a building to its stockpile and raise its output (the server folds that into the
-- lazy production rates). The server (service role) is the only writer, so RLS has no policies.
--
-- Moving a building and placing fixed buildings anywhere reuse buildings.col/row and build_queue.col/row, which
-- already exist. "Inside the walls" is now the area the drawn walls (fortifications) enclose, so
-- buildings.outside_walls is recomputed whenever walls, roads or buildings change; no schema change for that.
create table public.roads (
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  col         smallint not null check (col between 0 and 19),
  row         smallint not null check (row between 0 and 19),
  created_at  timestamptz not null default now(),
  primary key (kingdom_id, col, row)
);

alter table public.roads enable row level security;
