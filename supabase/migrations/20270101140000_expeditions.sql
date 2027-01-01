-- The expedition (ECO-03, 2027-01-01). Only seasons with seasons.config.activeEconomy read any of this.
-- Must be applied before the server that reads it.
create table public.expeditions (
  id         uuid primary key default gen_random_uuid(),
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  -- Where they left from: their places there stay theirs.
  region_id  uuid not null references public.regions (id) on delete cascade,
  road       text not null,
  units      jsonb not null,
  -- Drawn when they left, and told when they are back.
  find       text not null,
  pays       jsonb not null,
  died       jsonb not null default '{}'::jsonb,
  status     text not null default 'away' check (status in ('away', 'back')),
  left_at    timestamptz not null,
  back_at    timestamptz not null check (back_at > left_at)
);
create unique index expeditions_one_away on public.expeditions (kingdom_id) where status = 'away';
create index expeditions_kingdom_idx on public.expeditions (kingdom_id, left_at desc);
create index expeditions_region_idx on public.expeditions (region_id) where status = 'away';
alter table public.expeditions enable row level security;
