-- The assault (2026-12-31). New seasons opt in through seasons.config.assault; running seasons never read any of this.
-- Must be applied before the server that reads it.

-- What an owner prepared: one plan for the whole kingdom, and another for a region he wants to be different.
alter table public.kingdoms add column assault_plan jsonb;
alter table public.regions add column assault_plan jsonb;

-- An army that stands at a region's border until its owner plays the battle, or the wait is over.
create table public.assaults (
  id                  uuid primary key default gen_random_uuid(),
  season_id           uuid not null references public.seasons (id) on delete cascade,
  region_id           uuid not null references public.regions (id) on delete cascade,
  army_id             uuid not null references public.armies (id) on delete cascade,
  attacker_kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  defender_kingdom_id uuid references public.kingdoms (id) on delete cascade,
  -- The arrival that began it: finished from here once the battle is over.
  arrival             jsonb not null,
  status              text not null default 'waiting' check (status in ('waiting', 'open', 'done')),
  arrived_at          timestamptz not null,
  -- Waiting: when the army attacks by itself. Open: when the battle is over without its player.
  due_at              timestamptz not null,
  opened_at           timestamptz,
  -- Both sides as they stood when it was opened, so nothing sent there later changes a battle being played.
  seed                text,
  setup               jsonb,
  orders              jsonb not null default '[]'::jsonb,
  finished_at         timestamptz,
  battle_id           uuid references public.battles (id) on delete set null,
  check (status <> 'open' or (opened_at is not null and seed is not null and setup is not null))
);
create unique index assaults_one_per_region on public.assaults (region_id) where status <> 'done';
create index assaults_attacker_idx on public.assaults (attacker_kingdom_id) where status <> 'done';
create index assaults_defender_idx on public.assaults (defender_kingdom_id) where status <> 'done';
create index assaults_army_idx on public.assaults (army_id);
alter table public.assaults enable row level security;

-- The next owner never gets another kingdom's plan.
create or replace function public.clear_defence_trap() returns trigger language plpgsql set search_path = '' as $$
begin
  new.defence_trap := null;
  new.defence_kit := null;
  new.refill_off := false;
  new.assault_plan := null;
  return new;
end;
$$;
