-- Al-Mamalik: apply v2 schema to the live project. Paste into Supabase → SQL Editor → Run.
-- All game tables are empty (checked 2026-12-02). Drops v1 game tables incl. roads, creates v2.
begin;
-- Schema v2 (build plan step 1). See docs/GDD.md v2 and the data model in CLAUDE.md.
--
-- Wipes every v1 game table and recreates the game model around rooms, region sites/slots and
-- auto-chess formations. Kept untouched: players, push_subscriptions, push_outbox (and auth).
-- Every game row (seasons, kingdoms, battles, events, chronicle…) is deleted. This is irreversible.
--
-- RLS: like every earlier migration, tables have RLS on and no policies. Only the server (service
-- role) reads and writes them; the client goes through the API.

-- ---------------------------------------------------------------------------------------------
-- 1. Drop v1 game tables. CASCADE also drops FKs pointing at them from kept tables (none expected).
-- ---------------------------------------------------------------------------------------------

drop table if exists
  public.roads,
  public.battle_shares,
  public.battles,
  public.border_scouts,
  public.build_queue,
  public.buildings,
  public.caravans,
  public.chronicle_entries,
  public.citadel_hours,
  public.fort_orders,
  public.fortifications,
  public.garrisons,
  public.politics_journal_lines,
  public.settlements,
  public.sieges,
  public.site_staffing,
  public.start_slots,
  public.trade_offers,
  public.training_queue,
  public.treaties,
  public.armies,
  public.region_adjacency,
  public.scheduled_events,
  public.kingdoms,
  public.regions,
  public.seasons
  cascade;

-- ---------------------------------------------------------------------------------------------
-- 2. Rooms. A friend group's room owns its seasons, members and chronicle.
-- ---------------------------------------------------------------------------------------------

create table public.rooms (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) between 1 and 40),
  created_by   uuid not null references public.players (id) on delete restrict,
  -- Short code friends type or open as a link. Unambiguous letters/digits only (no 0/O/1/I/L).
  invite_code  text not null unique check (invite_code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  created_at   timestamptz not null default now()
);

create index rooms_created_by_idx on public.rooms (created_by);

create table public.room_members (
  room_id     uuid not null references public.rooms (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'member')),
  joined_at   timestamptz not null default now(),
  -- Set when the member leaves; the row stays so the room's history (titles, chronicle) keeps them.
  left_at     timestamptz,
  primary key (room_id, player_id)
);

create index room_members_player_idx on public.room_members (player_id);
create unique index room_members_one_owner_uq on public.room_members (room_id) where role = 'owner';

-- ---------------------------------------------------------------------------------------------
-- 3. Seasons, kingdoms, the map graph.
-- ---------------------------------------------------------------------------------------------

create table public.seasons (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms (id) on delete cascade,
  -- 1, 2, 3… within the room.
  number      integer not null check (number >= 1),
  status      text not null default 'lobby' check (status in ('lobby', 'active', 'ended')),
  starts_at   timestamptz,
  ends_at     timestamptz,
  map_seed    text,
  -- Snapshot of the balance values the season started with (from packages/shared/config).
  config      jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  created_at  timestamptz not null default now(),
  unique (room_id, number),
  check (status = 'lobby' or (starts_at is not null and ends_at is not null and map_seed is not null)),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

-- A room plays one season at a time.
create unique index seasons_one_open_per_room_uq on public.seasons (room_id) where status <> 'ended';

create table public.kingdoms (
  id                    uuid primary key default gen_random_uuid(),
  season_id             uuid not null references public.seasons (id) on delete cascade,
  player_id             uuid not null references public.players (id) on delete cascade,
  name                  text not null check (length(trim(name)) between 1 and 40),
  -- Index into the visual-language player colours.
  color                 smallint not null check (color between 0 and 19),
  -- Start-pick order (1 picks first). Last season's last place picks first (GDD §2).
  pick_order            smallint check (pick_order >= 1),
  capital_region_id     uuid,  -- FK added below, after regions exists

  -- One stockpile per kingdom; lazy: current = min(cap, amount + rate × elapsed).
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
  resources_updated_at  timestamptz not null default now(),

  last_active_at        timestamptz,
  created_at            timestamptz not null default now(),
  unique (season_id, player_id),
  unique (season_id, name),
  unique (season_id, color),
  unique (season_id, id)
);

create index kingdoms_player_idx on public.kingdoms (player_id);
create unique index kingdoms_pick_order_uq on public.kingdoms (season_id, pick_order) where pick_order is not null;

create table public.regions (
  id                 uuid primary key default gen_random_uuid(),
  season_id          uuid not null references public.seasons (id) on delete cascade,
  name               text not null,
  -- Shapes the arena only, not the economy (GDD §4).
  terrain            text not null check (terrain in ('plains', 'forest', 'mountain', 'river')),
  richness           text not null check (richness in ('poor', 'normal', 'rich')),
  -- Null = neutral land, held by bandits (their troops are this region's garrison rows).
  owner_kingdom_id   uuid,
  -- Set on regions mapgen offers as a start; capitals are picked from these.
  start_slot         smallint check (start_slot >= 1),
  -- After an occupation: half production until then (GDD §8).
  stabilizing_until  timestamptz,
  -- Layout position for drawing (0..1). Rules use adjacency, not this.
  map_x              real not null check (map_x between 0 and 1),
  map_y              real not null check (map_y between 0 and 1),
  created_at         timestamptz not null default now(),
  unique (season_id, name),
  unique (season_id, id),
  foreign key (season_id, owner_kingdom_id) references public.kingdoms (season_id, id) on delete set null (owner_kingdom_id)
);

create index regions_owner_idx on public.regions (owner_kingdom_id);
create unique index regions_start_slot_uq on public.regions (season_id, start_slot) where start_slot is not null;

alter table public.kingdoms
  add constraint kingdoms_capital_region_fk
  foreign key (season_id, capital_region_id) references public.regions (season_id, id)
  deferrable initially deferred;

create unique index kingdoms_capital_region_uq on public.kingdoms (capital_region_id)
  where capital_region_id is not null;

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
create index region_adjacency_season_idx on public.region_adjacency (season_id);

-- Resource sites inside a region (GDD §4, §6). The site's building is implied by its kind
-- (farmland → farm, forest → woodcutter, quarry → quarry, iron_mine → mine, gold_vein → gold mine,
-- pasture → pasture); level 0 means nothing is built yet.
create table public.region_sites (
  id          uuid primary key default gen_random_uuid(),
  region_id   uuid not null references public.regions (id) on delete cascade,
  -- Order inside the region card (0-based).
  position    smallint not null check (position between 0 and 4),
  kind        text not null check (kind in ('farmland', 'forest', 'quarry', 'iron_mine', 'pasture', 'gold_vein')),
  stars       smallint not null check (stars between 1 and 3),
  level       smallint not null default 0 check (level between 0 and 10),
  -- Last time a raid burned this site; the map shows smoke for a while.
  burned_at   timestamptz,
  unique (region_id, position)
);

-- Free slots for general buildings (GDD §6). Capital has two more. Empty slot: building null, level 0.
create table public.region_slots (
  id          uuid primary key default gen_random_uuid(),
  region_id   uuid not null references public.regions (id) on delete cascade,
  position    smallint not null check (position between 0 and 3),
  building    text check (building in ('barracks', 'fort', 'watchtower', 'houses', 'storehouse')),
  level       smallint not null default 0 check (level between 0 and 10),
  burned_at   timestamptz,
  unique (region_id, position),
  check ((building is null) = (level = 0))
);

-- One fort per region: its level sets fence/wall pieces and the defender's squad count.
create unique index region_slots_one_fort_uq on public.region_slots (region_id) where building = 'fort';

-- Fog of war: each kingdom's last-seen snapshot of a region (owner, sites, stars as seen then).
create table public.region_sightings (
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  region_id   uuid not null references public.regions (id) on delete cascade,
  seen_at     timestamptz not null,
  snapshot    jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  primary key (kingdom_id, region_id)
);

create index region_sightings_region_idx on public.region_sightings (region_id);

-- ---------------------------------------------------------------------------------------------
-- 4. Troops: garrisons (per region), armies on the march.
-- Unit types (GDD §7): levy, swordsman, spearman, archer, healer.
-- ---------------------------------------------------------------------------------------------

-- Soldiers stationed in a region. They belong to the region's owner, or are bandits when the
-- region is neutral.
create table public.garrisons (
  region_id   uuid not null references public.regions (id) on delete cascade,
  unit_type   text not null check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer')),
  count       integer not null check (count >= 0),
  updated_at  timestamptz not null default now(),
  primary key (region_id, unit_type)
);

create table public.scheduled_events (
  id               bigint generated always as identity primary key,
  season_id        uuid not null references public.seasons (id) on delete cascade,
  type             text not null,
  payload          jsonb not null default '{}'::jsonb,
  fires_at         timestamptz not null,
  status           text not null default 'pending'
                     check (status in ('pending', 'processing', 'done', 'failed', 'cancelled')),
  attempts         integer not null default 0 check (attempts >= 0),
  last_error       text,
  idempotency_key  text not null unique,
  locked_until     timestamptz,
  processed_at     timestamptz,
  created_at       timestamptz not null default now()
);

create index scheduled_events_due_idx on public.scheduled_events (fires_at, id) where status = 'pending';
create index scheduled_events_season_idx on public.scheduled_events (season_id);

create table public.armies (
  id                  uuid primary key default gen_random_uuid(),
  season_id           uuid not null references public.seasons (id) on delete cascade,
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  status              text not null default 'marching' check (status in ('marching', 'returning', 'done')),
  goal                text not null check (goal in ('occupy', 'raid')),
  -- Raid choice (GDD §8): loot up to 20% of the stockpile, or burn one building down a level.
  raid_action         text check (raid_action in ('loot', 'burn')),
  origin_region_id    uuid not null references public.regions (id) on delete cascade,
  target_region_id    uuid not null references public.regions (id) on delete cascade,
  -- Region ids along the road, origin first.
  path                jsonb not null check (jsonb_typeof(path) = 'array'),
  departs_at          timestamptz not null,
  arrives_at          timestamptz not null,
  -- Loot carried home, e.g. {"food": 120}.
  cargo               jsonb not null default '{}'::jsonb check (jsonb_typeof(cargo) = 'object'),
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (arrives_at > departs_at),
  check (origin_region_id <> target_region_id),
  check ((goal = 'raid') = (raid_action is not null))
);

create index armies_season_idx on public.armies (season_id);
create index armies_kingdom_idx on public.armies (kingdom_id);
create index armies_origin_idx on public.armies (origin_region_id);
create index armies_target_idx on public.armies (target_region_id);
create index armies_event_idx on public.armies (scheduled_event_id);

create table public.army_units (
  army_id    uuid not null references public.armies (id) on delete cascade,
  unit_type  text not null check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer')),
  count      integer not null check (count >= 0),
  primary key (army_id, unit_type)
);

-- ---------------------------------------------------------------------------------------------
-- 5. Formations (GDD §8). Board half = 3 columns × 5 rows. One squad per tile.
-- ---------------------------------------------------------------------------------------------

-- Named templates, up to 5 per kingdom. Stored as ratios and positions; the server fills sizes
-- from the garrison. Cells: [{"unit": "spearman", "share": 0.25, "col": 0, "row": 2}, …].
create table public.formation_templates (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  -- 1..5; the unique (kingdom_id, slot) caps a kingdom at 5 templates.
  slot        smallint not null check (slot between 1 and 5),
  name        text not null check (length(trim(name)) between 1 and 24),
  kind        text not null check (kind in ('defence', 'attack')),
  -- New regions get the default defence template.
  is_default  boolean not null default false,
  cells       jsonb not null default '[]'::jsonb,
  updated_at  timestamptz not null default now(),
  unique (kingdom_id, slot),
  unique (kingdom_id, name),
  check (not is_default or kind = 'defence'),
  check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 15),
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer"))')),
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.col >= 0 && @.col <= 2 && @.row >= 0 && @.row <= 4))')),
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.share > 0 && @.share <= 1))')),
  check (not jsonb_path_exists(cells, '$[*] ? (!exists(@.unit) || !exists(@.share) || !exists(@.col) || !exists(@.row))'))
);

create unique index formation_templates_one_default_uq on public.formation_templates (kingdom_id) where is_default;

-- The concrete formation of one region (defence) or one army (attack). Cells:
-- [{"unit": "spearman", "size": 20, "col": 0, "row": 2}, …]; col/row null = reserve squad.
-- At most 8 squads (GDD §8). Fort pieces the owner placed by hand: [{"piece": "fence", "col": 0, "row": 1}, …].
create table public.formations (
  id           uuid primary key default gen_random_uuid(),
  kingdom_id   uuid not null references public.kingdoms (id) on delete cascade,
  region_id    uuid unique references public.regions (id) on delete cascade,
  army_id      uuid unique references public.armies (id) on delete cascade,
  -- Linked template: editing it re-fills every linked formation. Null = set by hand.
  template_id  uuid references public.formation_templates (id) on delete set null,
  cells        jsonb not null default '[]'::jsonb,
  fort_pieces  jsonb not null default '[]'::jsonb,
  updated_at   timestamptz not null default now(),
  check (num_nonnulls(region_id, army_id) = 1),
  check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 8),
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.unit == "levy" || @.unit == "swordsman" || @.unit == "spearman" || @.unit == "archer" || @.unit == "healer"))')),
  check (not jsonb_path_exists(cells, '$[*] ? (!(@.size >= 1))')),
  check (not jsonb_path_exists(cells, '$[*] ? (!exists(@.unit) || !exists(@.size))')),
  check (not jsonb_path_exists(cells, '$[*] ? (@.col != null && !(@.col >= 0 && @.col <= 2))')),
  check (not jsonb_path_exists(cells, '$[*] ? (@.row != null && !(@.row >= 0 && @.row <= 4))')),
  check (jsonb_typeof(fort_pieces) = 'array'),
  check (not jsonb_path_exists(fort_pieces, '$[*] ? (!(@.piece == "fence" || @.piece == "wall" || @.piece == "tower"))'))
);

create index formations_kingdom_idx on public.formations (kingdom_id);
create index formations_template_idx on public.formations (template_id);

-- ---------------------------------------------------------------------------------------------
-- 6. Queues: building and training.
-- ---------------------------------------------------------------------------------------------

-- 2 active builds per kingdom + a queue of 3; the capital has its own second lane (GDD §6).
create table public.build_queue (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  site_id             uuid references public.region_sites (id) on delete cascade,
  slot_id             uuid references public.region_slots (id) on delete cascade,
  -- For a slot: what goes there (same values as region_slots.building). Null for a site.
  building            text check (building in ('barracks', 'fort', 'watchtower', 'houses', 'storehouse')),
  target_level        smallint not null check (target_level between 1 and 10),
  lane                text not null default 'main' check (lane in ('main', 'capital')),
  status              text not null default 'queued'
                        check (status in ('queued', 'in_progress', 'done', 'cancelled')),
  -- Order among this kingdom's waiting entries in the lane (1 = next).
  position            smallint check (position >= 1),
  cost_paid           jsonb not null default '{}'::jsonb check (jsonb_typeof(cost_paid) = 'object'),
  started_at          timestamptz,
  completes_at        timestamptz,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (num_nonnulls(site_id, slot_id) = 1),
  check ((slot_id is not null) = (building is not null)),
  check (status <> 'in_progress' or (started_at is not null and completes_at is not null)),
  check (status <> 'queued' or position is not null)
);

create index build_queue_active_idx on public.build_queue (kingdom_id, lane, status)
  where status in ('queued', 'in_progress');
create index build_queue_site_idx on public.build_queue (site_id);
create index build_queue_slot_idx on public.build_queue (slot_id);
create index build_queue_event_idx on public.build_queue (scheduled_event_id);
create unique index build_queue_one_per_site_uq on public.build_queue (site_id)
  where status in ('queued', 'in_progress');
create unique index build_queue_one_per_slot_uq on public.build_queue (slot_id)
  where status in ('queued', 'in_progress');

-- Batches trained at a barracks; finished soldiers join the region's garrison.
create table public.training_queue (
  id                  uuid primary key default gen_random_uuid(),
  kingdom_id          uuid not null references public.kingdoms (id) on delete cascade,
  region_id           uuid not null references public.regions (id) on delete cascade,
  unit_type           text not null check (unit_type in ('levy', 'swordsman', 'spearman', 'archer', 'healer')),
  count               integer not null check (count >= 1),
  status              text not null default 'queued'
                        check (status in ('queued', 'in_progress', 'done', 'cancelled')),
  position            smallint check (position >= 1),
  cost_paid           jsonb not null default '{}'::jsonb check (jsonb_typeof(cost_paid) = 'object'),
  started_at          timestamptz,
  completes_at        timestamptz,
  scheduled_event_id  bigint references public.scheduled_events (id) on delete set null,
  created_at          timestamptz not null default now(),
  check (status <> 'in_progress' or (started_at is not null and completes_at is not null)),
  check (status <> 'queued' or position is not null)
);

create index training_queue_active_idx on public.training_queue (kingdom_id, status)
  where status in ('queued', 'in_progress');
create index training_queue_region_idx on public.training_queue (region_id);
create index training_queue_event_idx on public.training_queue (scheduled_event_id);

-- ---------------------------------------------------------------------------------------------
-- 7. Battles (seed + log), share links, chronicle.
-- ---------------------------------------------------------------------------------------------

create table public.battles (
  id                   uuid primary key default gen_random_uuid(),
  season_id            uuid not null references public.seasons (id) on delete cascade,
  -- 'march': a real battle when an army arrives. 'training': the training arena vs a dummy army.
  kind                 text not null default 'march' check (kind in ('march', 'training')),
  region_id            uuid references public.regions (id) on delete cascade,
  army_id              uuid references public.armies (id) on delete set null,
  attacker_kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  -- Null = bandits (neutral land) or the training dummy.
  defender_kingdom_id  uuid references public.kingdoms (id) on delete cascade,
  goal                 text check (goal in ('occupy', 'raid')),
  result               text not null check (result in ('attacker', 'defender')),
  -- What the result did: occupation, loot amounts, the burned building…
  effect               jsonb not null default '{}'::jsonb check (jsonb_typeof(effect) = 'object'),
  -- Secret seed drawn when the battle fired; the sim is deterministic from it.
  seed                 text not null,
  sim_version          smallint not null check (sim_version >= 1),
  log                  jsonb not null,
  fought_at            timestamptz not null,
  created_at           timestamptz not null default now(),
  check (kind = 'training' or (region_id is not null and goal is not null))
);

create index battles_season_idx on public.battles (season_id, fought_at desc);
create index battles_region_idx on public.battles (region_id);
create index battles_army_idx on public.battles (army_id);
create index battles_attacker_idx on public.battles (attacker_kingdom_id);
create index battles_defender_idx on public.battles (defender_kingdom_id);

create table public.battle_shares (
  id          uuid primary key default gen_random_uuid(),
  battle_id   uuid not null references public.battles (id) on delete cascade,
  created_by  uuid not null references public.players (id) on delete cascade,
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);

create unique index battle_shares_active_idx on public.battle_shares (battle_id) where revoked_at is null;
create index battle_shares_created_by_idx on public.battle_shares (created_by);

create table public.chronicle_entries (
  id            uuid primary key default gen_random_uuid(),
  season_id     uuid not null references public.seasons (id) on delete cascade,
  kind          text not null,
  -- Cairo calendar date the entry was published on, e.g. '2026-12-01'.
  day           text not null check (day ~ '^\d{4}-\d{2}-\d{2}$'),
  body          text not null,
  data          jsonb not null default '{}'::jsonb,
  published_at  timestamptz not null,
  created_at    timestamptz not null default now(),
  unique (season_id, kind, day)
);

create index chronicle_entries_season_idx on public.chronicle_entries (season_id, published_at desc);

-- ---------------------------------------------------------------------------------------------
-- 8. RLS on, no policies (server only).
-- ---------------------------------------------------------------------------------------------

alter table public.rooms                enable row level security;
alter table public.room_members         enable row level security;
alter table public.seasons              enable row level security;
alter table public.kingdoms             enable row level security;
alter table public.regions              enable row level security;
alter table public.region_adjacency     enable row level security;
alter table public.region_sites         enable row level security;
alter table public.region_slots         enable row level security;
alter table public.region_sightings     enable row level security;
alter table public.garrisons            enable row level security;
alter table public.scheduled_events     enable row level security;
alter table public.armies               enable row level security;
alter table public.army_units           enable row level security;
alter table public.formation_templates  enable row level security;
alter table public.formations           enable row level security;
alter table public.build_queue          enable row level security;
alter table public.training_queue       enable row level security;
alter table public.battles              enable row level security;
alter table public.battle_shares        enable row level security;
alter table public.chronicle_entries    enable row level security;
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
commit;
