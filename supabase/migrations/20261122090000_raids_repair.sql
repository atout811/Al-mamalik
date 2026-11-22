-- Milestone 5, step 8: attack goals, visible damage and repair.
-- Damage level: 0 sound, 1 damaged, 2 burned. Output drops with it (never to zero) until a repair finishes.
-- A repair is paid up front and finished by a `repair_done` scheduled event; `repair_until` marks it in progress.
-- Fortification hp already exists: a siege now writes the hp left back, and a repair restores it.
alter table public.buildings
  add column damage       smallint not null default 0 check (damage between 0 and 2),
  add column repair_until timestamptz;

alter table public.site_staffing
  add column damage       smallint not null default 0 check (damage between 0 and 2),
  add column repair_until timestamptz;

alter table public.fortifications
  add column repair_until timestamptz;

-- What the attacker set out to do, and what it did (taken resources, burned target), for the report.
alter table public.battles
  add column goal   text not null default 'capture' check (goal in ('capture', 'plunder', 'burn', 'siege')),
  add column effect jsonb;
