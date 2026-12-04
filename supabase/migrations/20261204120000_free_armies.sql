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
