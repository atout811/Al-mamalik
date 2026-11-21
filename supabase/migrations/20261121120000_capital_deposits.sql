-- M5 step 3: Stronghold capital. Production buildings in the capital are placed by the player on or near
-- a deposit (deposits come from the kingdom id, so nothing is stored for them).
--   buildings.col / row   top-left cell of a placed building; null = the default layout (computed in shared)
--   buildings.outside_walls  hook for M5 step 8: outside the walls a raid can burn or plunder it
--   build_queue.col / row    the spot chosen when the first level was ordered
-- Existing kingdoms keep working: they have no capital production buildings yet (those were region-only),
-- and the fixed buildings only need their flag, backfilled below.

alter table public.buildings
  add column col integer check (col is null or (col >= 0 and col < 20)),
  add column row integer check (row is null or (row >= 0 and row < 20)),
  add column outside_walls boolean not null default false;

alter table public.build_queue
  add column col integer check (col is null or (col >= 0 and col < 20)),
  add column row integer check (row is null or (row >= 0 and row < 20));

-- Fixed capital slots that stand outside the walled compound (same rule as shared/capitalSite.ts).
update public.buildings b
set outside_walls = true
from public.kingdoms k
where b.kingdom_id = k.id and b.region_id = k.capital_region_id and b.type = 'watchtower';
