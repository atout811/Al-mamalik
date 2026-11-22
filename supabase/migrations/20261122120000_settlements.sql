create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  kingdom_id uuid not null references public.kingdoms(id) on delete cascade,
  region_id uuid not null references public.regions(id) on delete cascade,
  origin_region_id uuid not null references public.regions(id) on delete cascade,
  status text not null check (status in ('walking', 'building', 'intercepted', 'failed', 'done')),
  departs_at timestamptz not null,
  arrives_at timestamptz not null,
  done_at timestamptz not null,
  cost jsonb not null,
  check (departs_at < arrives_at and arrives_at < done_at)
);

create index settlements_season_idx on public.settlements (season_id, done_at);
create index settlements_target_idx on public.settlements (region_id, status);
create unique index settlements_one_party_idx on public.settlements (kingdom_id, region_id)
  where status in ('walking', 'building', 'intercepted');
create unique index settlements_one_builder_idx on public.settlements (region_id) where status = 'building';

alter table public.settlements enable row level security;
