-- Al-Mamalik — first migration (Milestone 1, step 1).
-- Tables: seasons, players, kingdoms, regions, region_adjacency, buildings, build_queue, scheduled_events.
--
-- Conventions
--   * Every timestamp is timestamptz and holds UTC (CLAUDE.md rule 6).
--   * Ids are uuid (gen_random_uuid, built into Postgres 13+), except scheduled_events, which is bigint
--     identity so "fires_at, id" gives a stable processing order.
--   * Game-rule enums (terrain, building type) are text + CHECK so they match packages/shared/config
--     and adding a value is a one-line migration. Keep them in sync with TERRAIN_IDS / BUILDING_IDS.
--   * The server talks to the database with the service role (server-authoritative, rule 1), so RLS is
--     enabled with no policies: anon/authenticated clients can read or write nothing directly.

-- ---------------------------------------------------------------------------------------------------
-- seasons
-- ---------------------------------------------------------------------------------------------------
create table public.seasons (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  status        text not null default 'pending'
                  check (status in ('pending', 'active', 'ended')),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  -- Snapshot of balance values the season was started with, so a later config change can't
  -- silently rewrite a running season. Filled by the server from packages/shared/config.
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- ---------------------------------------------------------------------------------------------------
-- players: one row per person, across seasons. Linked 1:1 to Supabase Auth.
-- ---------------------------------------------------------------------------------------------------
create table public.players (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (length(trim(display_name)) between 1 and 40),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------------
-- kingdoms: one player in one season. Holds the lazy resource state (rule 2):
--   current = min(cap, amount + rate_per_hour × (now − resources_updated_at))
-- All six resources share one resources_updated_at; the server settles all of them together.
-- ---------------------------------------------------------------------------------------------------
create table public.kingdoms (
  id                    uuid primary key default gen_random_uuid(),
  season_id             uuid not null references public.seasons (id) on delete cascade,
  player_id             uuid not null references public.players (id) on delete cascade,
  name                  text not null check (length(trim(name)) between 1 and 40),
  capital_region_id     uuid,  -- FK added below, after regions exists

  food_amount           double precision not null default 0 check (food_amount >= 0),
  food_rate_per_hour    double precision not null default 0,
  food_cap              double precision not null default 0 check (food_cap >= 0),
  wood_amount           double precision not null default 0 check (wood_amount >= 0),
  wood_rate_per_hour    double precision not null default 0,
  wood_cap              double precision not null default 0 check (wood_cap >= 0),
  stone_amount          double precision not null default 0 check (stone_amount >= 0),
  stone_rate_per_hour   double precision not null default 0,
  stone_cap             double precision not null default 0 check (stone_cap >= 0),
  iron_amount           double precision not null default 0 check (iron_amount >= 0),
  iron_rate_per_hour    double precision not null default 0,
  iron_cap              double precision not null default 0 check (iron_cap >= 0),
  gold_amount           double precision not null default 0 check (gold_amount >= 0),
  gold_rate_per_hour    double precision not null default 0,
  gold_cap              double precision not null default 0 check (gold_cap >= 0),
  horses_amount         double precision not null default 0 check (horses_amount >= 0),
  horses_rate_per_hour  double precision not null default 0,
  horses_cap            double precision not null default 0 check (horses_cap >= 0),
  resources_updated_at  timestamptz not null default now(),

  population            integer not null default 0 check (population >= 0),
  population_cap        integer not null default 0 check (population_cap >= 0),

  created_at            timestamptz not null default now(),
  unique (season_id, player_id),
  unique (season_id, name)
);

-- ---------------------------------------------------------------------------------------------------
-- regions: the nodes of the map graph (rule 5). One map per season.
-- ---------------------------------------------------------------------------------------------------
create table public.regions (
  id                uuid primary key default gen_random_uuid(),
  season_id         uuid not null references public.seasons (id) on delete cascade,
  name              text not null,
  terrain           text not null check (terrain in (
                      'plains', 'forest', 'mountain', 'river', 'gold_mine', 'pasture', 'ruins', 'great_citadel'
                    )),
  has_iron          boolean not null default false,
  owner_kingdom_id  uuid references public.kingdoms (id) on delete set null,
  -- Bandit garrison on a neutral region, e.g. {"spearman": 20, "archer": 10}. Empty once cleared.
  neutral_garrison  jsonb not null default '{}'::jsonb,
  -- Layout position for drawing the map (0..1 space). Not used for game rules; adjacency is.
  map_x             real not null,
  map_y             real not null,
  created_at        timestamptz not null default now(),
  unique (season_id, name),
  -- lets region_adjacency and kingdoms enforce "same season" with composite FKs
  unique (season_id, id),
  check (has_iron = false or terrain = 'mountain')
);

create index regions_owner_idx on public.regions (owner_kingdom_id);

alter table public.kingdoms
  add constraint kingdoms_capital_region_fk
  foreign key (season_id, capital_region_id) references public.regions (season_id, id)
  deferrable initially deferred;

create unique index kingdoms_capital_region_uq on public.kingdoms (capital_region_id)
  where capital_region_id is not null;

-- ---------------------------------------------------------------------------------------------------
-- region_adjacency: undirected edges, stored once with region_a < region_b.
-- To list neighbours of R: where region_a = R union where region_b = R.
-- ---------------------------------------------------------------------------------------------------
create table public.region_adjacency (
  season_id      uuid not null,
  region_a       uuid not null,
  region_b       uuid not null,
  crosses_river  boolean not null default false,
  primary key (region_a, region_b),
  check (region_a < region_b),
  foreign key (season_id, region_a) references public.regions (season_id, id) on delete cascade,
  foreign key (season_id, region_b) references public.regions (season_id, id) on delete cascade
);

create index region_adjacency_b_idx on public.region_adjacency (region_b);

-- ---------------------------------------------------------------------------------------------------
-- buildings: one row per building type per region. Created when level 1 finishes.
-- ---------------------------------------------------------------------------------------------------
create table public.buildings (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  region_id   uuid not null references public.regions (id) on delete cascade,
  type        text not null check (type in (
                'castle', 'houses', 'storehouse', 'granary', 'farm', 'woodcutter', 'quarry', 'mine',
                'stud_farm', 'barracks', 'archery_range', 'stable', 'siege_workshop', 'blacksmith',
                'healer', 'watchtower', 'fort', 'market', 'embassy', 'spy_den', 'hero_hall'
              )),
  level       integer not null check (level >= 1),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (region_id, type)
);

create index buildings_kingdom_idx on public.buildings (kingdom_id);

-- ---------------------------------------------------------------------------------------------------
-- build_queue: 2 running slots + 3 waiting (BUILD_SLOTS / BUILD_QUEUE_LENGTH in shared config).
-- Limits are enforced by the server; the partial unique index stops two entries racing for one slot.
-- ---------------------------------------------------------------------------------------------------
create table public.build_queue (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  region_id           uuid not null references public.regions (id) on delete cascade,
  building_type       text not null,     -- same values as buildings.type; validated by the server
  target_level        integer not null check (target_level >= 1),
  status              text not null default 'queued'
                        check (status in ('queued', 'in_progress', 'done', 'cancelled')),
  -- Order among this kingdom's waiting entries (1 = next to start).
  position            integer,
  -- What was paid, so a cancel can refund exactly. e.g. {"wood": 320, "stone": 320}.
  cost_paid           jsonb not null default '{}'::jsonb,
  started_at          timestamptz,
  completes_at        timestamptz,
  scheduled_event_id  bigint,  -- FK added below
  created_at          timestamptz not null default now(),
  check (status <> 'in_progress' or (started_at is not null and completes_at is not null)),
  check (status <> 'queued' or position is not null)
);

create index build_queue_active_idx on public.build_queue (kingdom_id, status)
  where status in ('queued', 'in_progress');

-- The same building can't be upgraded twice at once.
create unique index build_queue_one_per_building_uq on public.build_queue (region_id, building_type)
  where status in ('queued', 'in_progress');

-- ---------------------------------------------------------------------------------------------------
-- scheduled_events: everything timed (rule 3). The worker takes due rows in (fires_at, id) order.
-- Handlers must be idempotent; idempotency_key stops the same event being scheduled twice.
-- ---------------------------------------------------------------------------------------------------
create table public.scheduled_events (
  id               bigint generated always as identity primary key,
  season_id        uuid not null references public.seasons (id) on delete cascade,
  type             text not null,          -- e.g. 'build_complete', 'army_arrive', 'daily_journal'
  payload          jsonb not null default '{}'::jsonb,
  fires_at         timestamptz not null,
  status           text not null default 'pending'
                     check (status in ('pending', 'processing', 'done', 'failed', 'cancelled')),
  attempts         integer not null default 0 check (attempts >= 0),
  last_error       text,
  idempotency_key  text not null unique,   -- e.g. 'build_complete:<build_queue.id>'
  locked_until     timestamptz,            -- set while a worker holds the row; expired lock = retry
  processed_at     timestamptz,
  created_at       timestamptz not null default now()
);

create index scheduled_events_due_idx on public.scheduled_events (fires_at, id)
  where status = 'pending';

alter table public.build_queue
  add constraint build_queue_scheduled_event_fk
  foreign key (scheduled_event_id) references public.scheduled_events (id) on delete set null;

-- ---------------------------------------------------------------------------------------------------
-- Row-level security: on, no policies. Only the service role (server, worker) touches these tables.
-- ---------------------------------------------------------------------------------------------------
alter table public.seasons           enable row level security;
alter table public.players           enable row level security;
alter table public.kingdoms          enable row level security;
alter table public.regions           enable row level security;
alter table public.region_adjacency  enable row level security;
alter table public.buildings         enable row level security;
alter table public.build_queue       enable row level security;
alter table public.scheduled_events  enable row level security;
