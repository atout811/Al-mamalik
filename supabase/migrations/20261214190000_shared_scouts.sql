-- Separate copies never advance the recipient's scout cooldown or become a new source.
create table public.shared_scouts (
  kingdom_id uuid not null references public.kingdoms(id) on delete cascade,
  region_id uuid not null references public.regions(id) on delete cascade,
  scouted_at timestamptz not null,
  report jsonb not null,
  primary key (kingdom_id, region_id)
);
alter table public.shared_scouts enable row level security;
