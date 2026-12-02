-- Step 7 (train): troops walking between two own regions. While a row is 'moving' the soldiers are in
-- neither region's garrison; the arrival event adds them to the destination.
create table public.garrison_moves (
  id                  uuid primary key default gen_random_uuid(),
  season_id           uuid not null references public.seasons (id) on delete cascade,
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  from_region_id      uuid not null references public.regions (id) on delete cascade,
  to_region_id        uuid not null references public.regions (id) on delete cascade,
  -- e.g. {"levy": 5, "archer": 3}
  units               jsonb not null check (jsonb_typeof(units) = 'object'),
  status              text not null default 'moving' check (status in ('moving', 'done')),
  departs_at          timestamptz not null,
  arrives_at          timestamptz not null,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (arrives_at > departs_at),
  check (from_region_id <> to_region_id)
);

create index garrison_moves_kingdom_idx on public.garrison_moves (kingdom_id) where status = 'moving';
create index garrison_moves_event_idx on public.garrison_moves (scheduled_event_id);

alter table public.garrison_moves enable row level security;

-- Starvation (GDD §7): when the stockpile has no food the garrisons lose a share each hour, applied by a
-- scheduled event. This remembers when it last did, so a recompute never triggers an extra loss.
alter table public.kingdoms add column last_starved_at timestamptz;
