-- Free slots can also hold a farm, lumber camp, quarry or iron mine (owner decision 2026-12-16).
alter table public.region_slots drop constraint region_slots_building_check;
alter table public.region_slots add constraint region_slots_building_check
  check (building in ('barracks', 'fort', 'watchtower', 'houses', 'storehouse',
                      'farmland', 'forest', 'quarry', 'iron_mine'));
alter table public.build_queue drop constraint build_queue_building_check;
alter table public.build_queue add constraint build_queue_building_check
  check (building in ('barracks', 'fort', 'watchtower', 'houses', 'storehouse',
                      'farmland', 'forest', 'quarry', 'iron_mine'));
