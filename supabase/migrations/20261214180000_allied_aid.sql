create table public.allied_aid (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  treaty_id uuid not null references treaties(id) on delete cascade,
  sender_id uuid not null references kingdoms(id) on delete cascade,
  recipient_id uuid not null references kingdoms(id) on delete cascade,
  target_region_id uuid not null references regions(id) on delete cascade,
  unit text not null,
  count integer not null check (count between 1 and 30),
  status text not null check (status in ('requested','marching','defending','returning')),
  slot integer check (slot between 0 and 14),
  path uuid[],
  departs_at timestamptz,
  arrives_at timestamptz,
  clash_at timestamptz not null,
  check (status = 'requested' or (slot is not null and path is not null and departs_at is not null and arrives_at is not null))
);
create unique index allied_aid_clash on allied_aid (target_region_id, clash_at)
  where status in ('marching', 'defending');
create index allied_aid_treaty on allied_aid (treaty_id);
create index allied_aid_season on allied_aid (season_id, clash_at);
alter table public.allied_aid enable row level security;
