-- Resources that come from playing (ECO-03, 2027-01-01). New seasons opt in through seasons.config.activeEconomy;
-- running seasons never read any of this. Must be applied before the server that reads it.

-- Prizes that did not fit in the storehouse. A chest past `expires_at` is simply no longer read.
create table public.chests (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  -- Where it came from, with the event's own id: the same prize is never paid twice.
  source      text not null,
  holds       jsonb not null check (jsonb_typeof(holds) = 'object'),
  created_at  timestamptz not null,
  expires_at  timestamptz not null,
  -- Emptied; what the storehouse could not take yet stays in `holds`.
  opened_at   timestamptz,
  unique (kingdom_id, source)
);
create index chests_waiting_idx on public.chests (kingdom_id, expires_at) where opened_at is null;
alter table public.chests enable row level security;

-- What raiders took from a kingdom, for the most it can lose in a day. A land with nobody in it is no battle, so
-- battles cannot answer this.
create table public.raid_takings (
  id         bigint generated always as identity primary key,
  kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  amount     integer not null check (amount > 0),
  taken_at   timestamptz not null
);
create index raid_takings_kingdom_idx on public.raid_takings (kingdom_id, taken_at);
alter table public.raid_takings enable row level security;
