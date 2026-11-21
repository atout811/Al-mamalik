create table public.border_scouts (
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  region_id uuid not null references public.regions (id) on delete cascade,
  owner_id uuid not null references public.kingdoms (id) on delete cascade,
  seen_at timestamptz not null,
  troops_min integer not null,
  troops_max integer not null,
  primary key (kingdom_id, region_id)
);
alter table public.border_scouts enable row level security;

alter table public.kingdoms add column last_active_at timestamptz;
alter table public.kingdoms add column standing_defence boolean not null default true;
alter table public.battles add column outcome text check (outcome in ('captured', 'vassalised', 'rebellion', 'liberated'));
update public.battles b set outcome = case
  when b.captured and exists (select 1 from public.kingdoms k where k.id = b.defender_kingdom_id and k.capital_region_id = b.region_id) then 'vassalised'
  when b.captured then 'captured'
  when b.seed like 'rebellion:%' and b.result = 'attacker_won' then 'liberated'
  when b.seed like 'rebellion:%' then 'rebellion'
end;

-- Settle active kingdoms with their previous rates before recalculating production, housing and army bills.
insert into public.scheduled_events (season_id, type, payload, fires_at, idempotency_key)
select k.season_id, 'economy_rebalance', jsonb_build_object('kingdomId', k.id),
  greatest(now(), s.starts_at, k.resources_updated_at), 'round3_economy:' || k.id
from public.kingdoms k join public.seasons s on s.id = k.season_id
where s.status <> 'ended' and s.ends_at > now()
on conflict (idempotency_key) do nothing;

-- Freeze the force in any rebellion already booked when this migration runs.
update public.scheduled_events e
set payload = e.payload || jsonb_build_object('armyId', a.id, 'units', a.units)
from public.kingdoms k
join public.armies a on a.kingdom_id = k.id and a.region_id = k.capital_region_id and a.status = 'stationed'
where e.type = 'rebellion_fight' and e.status = 'pending' and e.payload->>'kingdomId' = k.id::text
  and not (e.payload ? 'armyId');
