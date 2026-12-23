-- Allied soldiers on arrival time (owner decision 2026-12-23): they stand in an ally's region, or join an ally's attack.
-- `defending` now means "present", for both sides.
alter table public.allied_aid
  add column side text not null default 'defence' check (side in ('defence', 'attack')),
  add column army_id uuid references public.armies(id) on delete set null,
  add column leg_id uuid,
  add column cargo jsonb not null default '{}'::jsonb,
  add column expires_at timestamptz,
  alter column clash_at drop not null;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.allied_aid'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%slot IS NOT NULL%'
  loop execute format('alter table public.allied_aid drop constraint %I', c); end loop;
end $$;
alter table public.allied_aid
  add constraint allied_aid_on_road check
    (status = 'requested' or (path is not null and departs_at is not null and arrives_at is not null)),
  add constraint allied_aid_attack_army check (side = 'defence' or leg_id is not null);
drop index public.allied_aid_clash;
create unique index allied_aid_one_defence on public.allied_aid (target_region_id)
  where side = 'defence' and status in ('marching', 'defending');
create unique index allied_aid_one_attack on public.allied_aid (leg_id)
  where side = 'attack' and status in ('marching', 'defending');

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in (
  'battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice',
  'betrayal', 'season_end', 'agreement', 'landmark', 'aid'
));
