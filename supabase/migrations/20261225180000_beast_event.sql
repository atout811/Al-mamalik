-- The scorpion event (trial 2026-12-25): one enemy with one health for a whole season. A season without a row has none.
create table public.season_beasts (
  id          uuid primary key default gen_random_uuid(),
  season_id   uuid not null references public.seasons (id) on delete cascade,
  omen_at     timestamptz not null,
  opens_at    timestamptz not null,
  closes_at   timestamptz not null,
  status      text not null default 'waiting' check (status in ('waiting', 'omen', 'here', 'slain', 'survived')),
  -- Set when she appears: the active players then, what she learnt from this room's last event, and her health.
  players     integer,
  strength    real,
  health      integer check (health > 0),
  health_left integer check (health_left >= 0),
  ended_at    timestamptz,
  -- By kingdom: the reward, or the names of the lands lost.
  outcome     jsonb not null default '{}'::jsonb,
  unique (season_id, opens_at),
  check (omen_at <= opens_at and opens_at < closes_at),
  check (status in ('waiting', 'omen') or (health is not null and health_left is not null))
);
alter table public.season_beasts enable row level security;

-- One try. Written when it starts, so leaving the fight does not give it back.
create table public.beast_fights (
  id          uuid primary key default gen_random_uuid(),
  beast_id    uuid not null references public.season_beasts (id) on delete cascade,
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  seed        text not null,
  units       jsonb not null,
  -- Her health when it began: the fight ends when that is gone.
  health      integer not null check (health > 0),
  started_at  timestamptz not null,
  finished_at timestamptz,
  damage      integer check (damage >= 0),
  orders      jsonb
);
create index beast_fights_beast_idx on public.beast_fights (beast_id, kingdom_id, started_at desc);
alter table public.beast_fights enable row level security;

-- 'ship' belongs to the ghost ship's own migration, kept here so the order of the two does not matter.
alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in (
  'battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice',
  'betrayal', 'season_end', 'agreement', 'landmark', 'aid', 'ship', 'beast'
));
