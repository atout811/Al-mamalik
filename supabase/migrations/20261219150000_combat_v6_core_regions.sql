-- Combat V6 step 5 (2026-12-19): the protected core (GDD "الأرض المحمية"). Each kingdom's capital and its two
-- starting regions are never occupied, at most looted. Written once at season start; a region is a core only while
-- its owner is still the kingdom it is the core of. NOT applied anywhere.
alter table public.regions add column core_of_kingdom_id uuid references public.kingdoms (id) on delete set null;
create index regions_core_idx on public.regions (core_of_kingdom_id) where core_of_kingdom_id is not null;
