-- Milestone 1, step 7: battle reports. The simulator runs once when an army arrives; the log is stored
-- and the client only reads it.
create table public.battles (
  id                    uuid primary key default gen_random_uuid(),
  season_id             uuid not null references public.seasons (id) on delete cascade,
  region_id             uuid not null references public.regions (id) on delete cascade,
  attacker_kingdom_id   uuid not null references public.kingdoms (id) on delete cascade,
  -- Null when the defenders were bandits (neutral garrison).
  defender_kingdom_id   uuid references public.kingdoms (id) on delete cascade,
  result                text not null check (result in ('attacker_won', 'defender_won')),
  -- True when the region changed hands.
  captured              boolean not null default false,
  seed                  text not null,
  log                   jsonb not null,
  fought_at             timestamptz not null,
  created_at            timestamptz not null default now()
);

create index battles_attacker_idx on public.battles (attacker_kingdom_id, fought_at desc);
create index battles_defender_idx on public.battles (defender_kingdom_id, fought_at desc);
create index battles_season_idx on public.battles (season_id);
create index battles_region_idx on public.battles (region_id);

alter table public.battles enable row level security;
