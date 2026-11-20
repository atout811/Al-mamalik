-- Milestone 1, step 6: armies, training queue and marches.

-- ---------------------------------------------------------------------------------------------------
-- armies: either stationed in a region (at most one stationed row per kingdom per region, units merge)
-- or marching from one region to another along `path`.
-- ---------------------------------------------------------------------------------------------------
create table public.armies (
  id                  uuid primary key default gen_random_uuid(),
  season_id           uuid not null references public.seasons (id) on delete cascade,
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  status              text not null check (status in ('stationed', 'marching')),
  -- Where a stationed army is. Null while marching.
  region_id           uuid references public.regions (id) on delete cascade,
  -- e.g. {"spearman": 20, "archer": 10}
  units               jsonb not null default '{}'::jsonb,
  -- Marching only:
  origin_region_id    uuid references public.regions (id) on delete cascade,
  target_region_id    uuid references public.regions (id) on delete cascade,
  path                jsonb,
  departs_at          timestamptz,
  arrives_at          timestamptz,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (status <> 'stationed' or region_id is not null),
  check (status <> 'marching' or (target_region_id is not null and departs_at is not null and arrives_at is not null))
);

create unique index armies_one_stationed_uq on public.armies (kingdom_id, region_id) where status = 'stationed';
create index armies_kingdom_idx on public.armies (kingdom_id);
create index armies_target_idx on public.armies (target_region_id) where status = 'marching';
create index armies_season_idx on public.armies (season_id);

-- ---------------------------------------------------------------------------------------------------
-- training_queue: one running order per training building type; the rest wait. Cost is paid up front.
-- ---------------------------------------------------------------------------------------------------
create table public.training_queue (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  building_type       text not null,
  unit_type           text not null,
  count               integer not null check (count >= 1),
  status              text not null default 'queued'
                        check (status in ('queued', 'in_progress', 'done', 'cancelled')),
  position            integer,
  cost_paid           jsonb not null default '{}'::jsonb,
  duration_seconds    integer not null check (duration_seconds >= 1),
  started_at          timestamptz,
  completes_at        timestamptz,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (status <> 'in_progress' or (started_at is not null and completes_at is not null)),
  check (status <> 'queued' or position is not null)
);

create index training_queue_active_idx on public.training_queue (kingdom_id, building_type, status)
  where status in ('queued', 'in_progress');
create unique index training_queue_one_running_uq on public.training_queue (kingdom_id, building_type)
  where status = 'in_progress';

alter table public.armies         enable row level security;
alter table public.training_queue enable row level security;
