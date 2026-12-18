-- Combat V6 data model (2026-12-19): four new unit ids and kingdom-wide per-type levels.
-- V6 adds shieldbearer, halberdier, sapper and hakim; its swordsman, archer and cavalry reuse the existing ids.
-- A season with "combatV6": true in seasons.config trains only the seven V6 types (the server enforces it), and
-- older seasons never hold the four new ids. Id <-> Arabic name map: packages/shared/src/config/v6Units.ts.

do $$
declare r record;
begin
  for r in
    select conrelid::regclass as tbl, conname
      from pg_constraint
     where contype = 'c'
       and conrelid in ('public.garrisons'::regclass, 'public.army_units'::regclass,
                        'public.training_queue'::regclass, 'public.formation_templates'::regclass,
                        'public.formations'::regclass)
       and pg_get_constraintdef(oid) like '%cavalry%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.garrisons
  add constraint garrisons_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry',
                       'shieldbearer', 'halberdier', 'sapper', 'hakim'));
alter table public.army_units
  add constraint army_units_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry',
                       'shieldbearer', 'halberdier', 'sapper', 'hakim'));
alter table public.training_queue
  add constraint training_queue_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry',
                       'shieldbearer', 'halberdier', 'sapper', 'hakim'));
alter table public.formation_templates
  add constraint formation_templates_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult" || @.unit == "cavalry" || @.unit == "shieldbearer" || @.unit == "halberdier" || @.unit == "sapper" || @.unit == "hakim"))'));
alter table public.formations
  add constraint formations_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult" || @.unit == "cavalry" || @.unit == "shieldbearer" || @.unit == "halberdier" || @.unit == "sapper" || @.unit == "hakim"))'));

-- Kingdom-wide level per V6 type. No row = the start level (config `V6_START_LEVEL`).
create table public.kingdom_unit_levels (
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  unit_type   text not null check (unit_type in ('shieldbearer', 'swordsman', 'halberdier', 'cavalry', 'archer', 'sapper', 'hakim')),
  level       smallint not null check (level between 1 and 4),
  updated_at  timestamptz not null default now(),
  primary key (kingdom_id, unit_type)
);

-- An upgrade in flight or finished: a scheduled `unit_upgrade` event raises the level when it fires.
create table public.unit_upgrades (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  unit_type           text not null check (unit_type in ('shieldbearer', 'swordsman', 'halberdier', 'cavalry', 'archer', 'sapper', 'hakim')),
  from_level          smallint not null check (from_level between 1 and 3),
  to_level            smallint not null check (to_level between 2 and 4 and to_level = from_level + 1),
  status              text not null default 'in_progress' check (status in ('in_progress', 'done', 'cancelled')),
  cost_paid           jsonb not null default '{}'::jsonb check (jsonb_typeof(cost_paid) = 'object'),
  started_at          timestamptz not null default now(),
  completes_at        timestamptz not null,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now()
);

-- One upgrade at a time per kingdom.
create unique index unit_upgrades_one_running_uq on public.unit_upgrades (kingdom_id)
  where status = 'in_progress';
create index unit_upgrades_event_idx on public.unit_upgrades (scheduled_event_id);

alter table public.kingdom_unit_levels enable row level security;
alter table public.unit_upgrades       enable row level security;
