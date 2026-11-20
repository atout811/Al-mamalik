-- Milestone 2, step 2: capital fortifications. One piece per grid cell; `kind` matches FORT_KINDS in
-- packages/shared/config/fortify.ts. Pieces are built in timed batches (fort_orders), one running batch
-- per kingdom. The server (service role) is the only writer, so RLS has no policies.
create table public.fortifications (
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  col         smallint not null check (col between 0 and 19),
  row         smallint not null check (row between 0 and 19),
  kind        text not null
                check (kind in ('wall_wood', 'wall_stone', 'gate', 'tower', 'moat', 'spikes', 'oil')),
  -- Current HP (the battle sim of step 4 will damage it and repairs will restore it).
  hp          integer not null check (hp >= 0),
  built_at    timestamptz not null default now(),
  primary key (kingdom_id, col, row)
);

create table public.fort_orders (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  -- Pieces being built: [{"kind":"wall_wood","col":3,"row":0}, ...]
  place               jsonb not null,
  -- What was paid, so a cancel refunds exactly.
  cost_paid           jsonb not null default '{}'::jsonb,
  status              text not null default 'in_progress'
                        check (status in ('in_progress', 'done', 'cancelled')),
  started_at          timestamptz not null,
  completes_at        timestamptz not null,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now()
);

-- One running batch per kingdom.
create unique index fort_orders_one_running_uq on public.fort_orders (kingdom_id) where status = 'in_progress';

alter table public.fortifications enable row level security;
alter table public.fort_orders enable row level security;
create index fort_orders_scheduled_event_idx on public.fort_orders (scheduled_event_id);
