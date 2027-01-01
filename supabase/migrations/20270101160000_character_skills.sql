-- The characters' own skills (BAL-02, 2027-01-01). New seasons opt in through seasons.config.skills; running seasons
-- never read any of this. Must be applied before the server that reads it.
create table public.kingdom_skills (
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  unit_type  text not null,
  -- One for each level that opens a place, in their order; null: nothing picked yet.
  picks      jsonb not null,
  -- How often a picked one was changed for another.
  changes    smallint not null default 0 check (changes >= 0),
  updated_at timestamptz not null,
  primary key (kingdom_id, unit_type)
);
alter table public.kingdom_skills enable row level security;
