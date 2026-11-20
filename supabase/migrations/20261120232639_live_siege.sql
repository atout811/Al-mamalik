-- M3 step 1: capital siege, starvation sieges, vassalage.
alter table public.kingdoms
  add column overlord_kingdom_id uuid references public.kingdoms (id) on delete set null,
  add column vassal_since        timestamptz,
  add column rebellion_at        timestamptz,
  add column fury_until          timestamptz,
  add column protected_until     timestamptz,
  add column tribute_rates       jsonb not null default '{}'::jsonb;

create index kingdoms_overlord_idx on public.kingdoms (overlord_kingdom_id);

alter table public.armies
  add column mode text not null default 'assault' check (mode in ('assault', 'siege'));

create table public.sieges (
  id                   uuid primary key default gen_random_uuid(),
  season_id            uuid not null references public.seasons (id) on delete cascade,
  region_id            uuid not null references public.regions (id) on delete cascade,
  besieger_kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  defender_kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  origin_region_id     uuid references public.regions (id) on delete set null,
  status               text not null default 'active'
                         check (status in ('active', 'surrendered', 'assaulted', 'broken', 'lifted')),
  started_at           timestamptz not null,
  food_out_at          timestamptz not null,
  famine_started_at    timestamptz,
  famine_ends_at       timestamptz not null,
  famine_event_id      bigint references public.scheduled_events (id) on delete set null,
  surrender_event_id   bigint references public.scheduled_events (id) on delete set null,
  ended_at             timestamptz,
  created_at           timestamptz not null default now()
);

create unique index sieges_one_active_uq on public.sieges (region_id) where status = 'active';
create index sieges_season_idx on public.sieges (season_id);
create index sieges_besieger_idx on public.sieges (besieger_kingdom_id);
create index sieges_defender_idx on public.sieges (defender_kingdom_id);
create index sieges_origin_idx on public.sieges (origin_region_id);
create index sieges_famine_event_idx on public.sieges (famine_event_id);
create index sieges_surrender_event_idx on public.sieges (surrender_event_id);

alter table public.sieges enable row level security;
