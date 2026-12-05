-- Al-Mamalik: bring the live playtest project up to date after apply-v2-live.sql.
-- Paste into Supabase (project sssmxfuakzooxovzkaju) → SQL Editor → Run. Safe to run more than once.
-- Same changes as these migrations, made idempotent:
--   20261202100000_march_battle.sql
--   20261202120000_journal_inbox.sql
--   20261202140000_desertion.sql
--   20261202160000_politics_batch4.sql
--   20261204120000_free_armies.sql
-- When a new migration lands, append its idempotent form here.
begin;

-- march_battle: what an army needs besides its units.
alter table public.armies
  add column if not exists warned_at timestamptz,
  add column if not exists start_fraction real not null default 0
    check (start_fraction >= 0 and start_fraction < 1),
  add column if not exists raid_target jsonb
    check (raid_target is null or jsonb_typeof(raid_target) = 'object'),
  add column if not exists finished_at timestamptz;

create index if not exists scheduled_events_army_idx
  on public.scheduled_events ((payload->>'armyId')) where status = 'pending';

-- journal_inbox: the per-kingdom results inbox.
create table if not exists public.inbox_items (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  kind        text not null,
  ref         text not null,
  data        jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at  timestamptz not null,
  seen_at     timestamptz,
  unique (kingdom_id, kind, ref)
);

create index if not exists inbox_items_unseen_idx
  on public.inbox_items (kingdom_id, created_at desc) where seen_at is null;

alter table public.inbox_items enable row level security;

-- desertion: unpaid wages.
alter table public.kingdoms add column if not exists last_deserted_at timestamptz;

alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items
  add constraint inbox_items_kind_check check (kind in ('battle', 'returned', 'warning', 'wages'));

-- Politics batch 4: seasonal shields, scouting reports and non-aggression pacts.
alter table public.kingdoms
  add column if not exists shield_blocks_used smallint not null default 0 check (shield_blocks_used between 0 and 2),
  add column if not exists shield_until timestamptz,
  add column if not exists betrayal_until timestamptz;

-- Save the decree multiplier at order placement. Earlier orders keep their original duration rules.
alter table public.build_queue add column if not exists decree_multiplier double precision not null default 1;
alter table public.training_queue add column if not exists decree_multiplier double precision not null default 1;

create table if not exists public.scouting_reports (
  season_id uuid not null,
  kingdom_id uuid not null,
  region_id uuid not null,
  scouted_at timestamptz not null,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  primary key (kingdom_id, region_id),
  foreign key (season_id, kingdom_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, region_id) references public.regions (season_id, id) on delete cascade
);

create table if not exists public.treaties (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  proposer_id uuid not null,
  recipient_id uuid not null,
  duration_hours smallint not null check (duration_hours in (24, 48, 72)),
  status text not null default 'proposed' check (status in ('proposed', 'active', 'declined', 'expired', 'ended', 'betrayed')),
  proposal_ends_at timestamptz not null,
  accepted_at timestamptz,
  ends_at timestamptz,
  notice_at timestamptz,
  betrayed_at timestamptz,
  betrayer_id uuid,
  acceptance_published boolean not null default false,
  betrayal_published boolean not null default false,
  check (proposer_id <> recipient_id),
  foreign key (season_id, proposer_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, recipient_id) references public.kingdoms (season_id, id) on delete cascade,
  check (betrayer_id is null or betrayer_id in (proposer_id, recipient_id))
);

create unique index if not exists treaties_active_pair_idx
  on public.treaties (season_id, least(proposer_id, recipient_id), greatest(proposer_id, recipient_id))
  where status = 'active';

alter table public.scouting_reports enable row level security;
alter table public.treaties enable row level security;

alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (
  kind in ('battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice', 'betrayal')
);

-- Already running seasons switch their lazy rates when the catch-up event runs.
alter table public.seasons add column if not exists decrees_from timestamptz;
with enabled as (
  update public.seasons set decrees_from = now()
    where status = 'active' and starts_at <= now() and ends_at > now() and decrees_from is null
  returning id, decrees_from
)
insert into public.scheduled_events (season_id, type, payload, fires_at, idempotency_key)
select s.id, 'daily_decree', jsonb_build_object('kingdomId', k.id), s.decrees_from, 'daily_decree:catchup:' || k.id
from enabled s join public.kingdoms k on k.season_id = s.id
on conflict (idempotency_key) do nothing;

commit;

-- Check: both columns should say true.
select to_regclass('public.inbox_items') is not null as inbox,
       exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'kingdoms' and column_name = 'last_deserted_at') as desertion;

-- 20261204120000_free_armies.sql
begin;
do $free_armies$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'armies' and column_name = 'created_order'
  ) then
-- Persistent armies. Legacy legs retain their IDs, timing, scheduled events and formations.
alter table public.armies
  drop constraint armies_status_check,
  add constraint armies_status_check check (status in ('standing', 'moving', 'marching', 'fighting', 'returning', 'done')),
  alter column goal drop not null,
  alter column origin_region_id drop not null,
  alter column target_region_id drop not null,
  alter column path drop not null,
  alter column departs_at drop not null,
  alter column arrives_at drop not null,
  add column region_id uuid references public.regions (id) on delete cascade,
  add column name text not null default 'جيش' check (char_length(name) between 1 and 32),
  add column created_order bigint generated always as identity,
  add column leg_id uuid,
  add column legacy_detachment boolean not null default false,
  add column abroad boolean not null default false,
  add constraint armies_position_check check (
    (status = 'standing' and region_id is not null) or
    (status = 'done' and region_id is null) or
    (status in ('moving', 'marching', 'fighting', 'returning') and region_id is null
      and num_nonnulls(origin_region_id, target_region_id, path, departs_at, arrives_at) = 5)
  );

create index armies_standing_region_idx on public.armies (region_id, created_order) where status = 'standing';

-- Reserve the three persistent slots for the royal army and the two oldest existing legs.
-- Earlier rules allowed more detachments in flight. Let the surplus finish their journeys.
with ranked as (
  select id, row_number() over (partition by kingdom_id order by created_at, id) as n
  from public.armies where status in ('marching', 'returning')
)
update public.armies a set abroad = true, legacy_detachment = ranked.n > 2
from ranked where a.id = ranked.id;

with royals as (
  insert into public.armies (season_id, kingdom_id, status, region_id, name)
  select season_id, id, 'standing', capital_region_id, 'الجيش الملكي'
  from public.kingdoms where capital_region_id is not null
  returning id, region_id
)
insert into public.army_units (army_id, unit_type, count)
select r.id, g.unit_type, g.count from royals r
join public.garrisons g on g.region_id = r.region_id where g.count > 0;

delete from public.garrisons g using public.armies a
where a.status = 'standing' and a.region_id = g.region_id;

  end if;
end
$free_armies$;
commit;

-- 20261204150000_season_end
begin;
alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (
  kind in ('battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice', 'betrayal', 'season_end')
);
commit;

-- 20261205120000_combat_v2_catapult (safe to rerun: drops the unit checks that list healer, re-adds them with catapult)
begin;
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
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult'));
alter table public.army_units
  add constraint army_units_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult'));
alter table public.training_queue
  add constraint training_queue_unit_type_check
  check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult'));
alter table public.formation_templates
  add constraint formation_templates_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult"))'));
alter table public.formations
  add constraint formations_cells_unit_check
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer" || @.unit == "catapult"))'));
commit;

-- 20261206120000_combat_v3_cavalry (safe to rerun: drops the unit checks that list healer, re-adds them with catapult and cavalry, and switches running active seasons to Combat V3)
begin;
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

update public.seasons
   set config = coalesce(config, '{}'::jsonb) || '{"combatV2":false,"combatV3":true}'::jsonb
 where status = 'active' and ends_at > now();
commit;
