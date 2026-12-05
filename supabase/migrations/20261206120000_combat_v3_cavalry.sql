-- Combat V3 (2026-12-06): heavy cavalry is a seventh unit type, trainable only in seasons whose
-- config has "combatV3": true (the server refuses it elsewhere, so other seasons never hold one).
-- Drop the unit checks that list healer and re-add them with both catapult and cavalry.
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
       and pg_get_constraintdef(oid) like '%healer%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.garrisons
  add constraint garrisons_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry'));
alter table public.army_units
  add constraint army_units_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry'));
alter table public.training_queue
  add constraint training_queue_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult', 'cavalry'));
alter table public.formation_templates
  add constraint formation_templates_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult" || @.unit == "cavalry"))'));
alter table public.formations
  add constraint formations_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult" || @.unit == "cavalry"))'));
