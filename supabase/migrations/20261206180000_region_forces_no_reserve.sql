-- Unified region forces (owner decision 2026-12-06):
-- Remove standing armies and reserve split. Fold all standing armies' units into their region's
-- `garrisons` table and retire those standing army rows. In-transit armies (`moving`, `marching`,
-- `fighting`, `returning`) continue uninterrupted and land in `garrisons` when they arrive.

insert into garrisons (region_id, unit_type, count, updated_at)
select a.region_id, u.unit_type, sum(u.count)::int, now()
from armies a
join army_units u on u.army_id = a.id
where a.status = 'standing'
  and a.region_id is not null
  and u.count > 0
group by a.region_id, u.unit_type
on conflict (region_id, unit_type) do update
  set count = garrisons.count + excluded.count,
      updated_at = excluded.updated_at;

delete from army_units
where army_id in (select id from armies where status = 'standing');

update armies
set status = 'done',
    region_id = null,
    finished_at = now(),
    cargo = '{}',
    scheduled_event_id = null,
    abroad = false
where status = 'standing';
