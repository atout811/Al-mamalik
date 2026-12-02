-- Al-Mamalik: bring the live playtest project up to date after apply-v2-live.sql.
-- Paste into Supabase (project sssmxfuakzooxovzkaju) → SQL Editor → Run. Safe to run more than once.
-- Same changes as these migrations, made idempotent:
--   20261202100000_march_battle.sql
--   20261202120000_journal_inbox.sql
--   20261202140000_desertion.sql
--   20261202160000_politics_batch4.sql
-- When a new migration lands, append its idempotent form here.
begin;

-- march_battle: what an army needs besides its units.
alter table public.armies
  add column if not exists warned_at timestamptz,
  add column if not exists start_fraction real not null default 0
    check (start_fraction >= 0 and start_fraction < 1),
  add column if not exists raid_target jsonb
    check (raid_target is null or jsonb_typeof(raid_target) = 'object'),
  add column if not exists finished_at timestamptz;

create index if not exists scheduled_events_army_idx
  on public.scheduled_events ((payload->>'armyId')) where status = 'pending';

-- journal_inbox: the per-kingdom results inbox.
create table if not exists public.inbox_items (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  kind        text not null,
  ref         text not null,
  data        jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at  timestamptz not null,
  seen_at     timestamptz,
  unique (kingdom_id, kind, ref)
);

create index if not exists inbox_items_unseen_idx
  on public.inbox_items (kingdom_id, created_at desc) where seen_at is null;

alter table public.inbox_items enable row level security;

-- desertion: unpaid wages.
alter table public.kingdoms add column if not exists last_deserted_at timestamptz;

alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items
  add constraint inbox_items_kind_check check (kind in ('battle', 'returned', 'warning', 'wages'));

-- Politics batch 4: seasonal shields, scouting reports and non-aggression pacts.
alter table public.kingdoms
  add column if not exists shield_blocks_used smallint not null default 0 check (shield_blocks_used between 0 and 2),
  add column if not exists shield_until timestamptz,
  add column if not exists betrayal_until timestamptz;

-- Save the decree multiplier at order placement. Earlier orders keep their original duration rules.
alter table public.build_queue add column if not exists decree_multiplier double precision not null default 1;
alter table public.training_queue add column if not exists decree_multiplier double precision not null default 1;

create table if not exists public.scouting_reports (
  season_id uuid not null,
  kingdom_id uuid not null,
  region_id uuid not null,
  scouted_at timestamptz not null,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  primary key (kingdom_id, region_id),
  foreign key (season_id, kingdom_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, region_id) references public.regions (season_id, id) on delete cascade
);

create table if not exists public.treaties (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  proposer_id uuid not null,
  recipient_id uuid not null,
  duration_hours smallint not null check (duration_hours in (24, 48, 72)),
  status text not null default 'proposed' check (status in ('proposed', 'active', 'declined', 'expired', 'ended', 'betrayed')),
  proposal_ends_at timestamptz not null,
  accepted_at timestamptz,
  ends_at timestamptz,
  notice_at timestamptz,
  betrayed_at timestamptz,
  betrayer_id uuid,
  acceptance_published boolean not null default false,
  betrayal_published boolean not null default false,
  check (proposer_id <> recipient_id),
  foreign key (season_id, proposer_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, recipient_id) references public.kingdoms (season_id, id) on delete cascade,
  check (betrayer_id is null or betrayer_id in (proposer_id, recipient_id))
);

create unique index if not exists treaties_active_pair_idx
  on public.treaties (season_id, least(proposer_id, recipient_id), greatest(proposer_id, recipient_id))
  where status = 'active';

alter table public.scouting_reports enable row level security;
alter table public.treaties enable row level security;

alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (
  kind in ('battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice', 'betrayal')
);

-- Already running seasons switch their lazy rates when the catch-up event runs.
alter table public.seasons add column if not exists decrees_from timestamptz;
with enabled as (
  update public.seasons set decrees_from = now()
    where status = 'active' and starts_at <= now() and ends_at > now() and decrees_from is null
  returning id, decrees_from
)
insert into public.scheduled_events (season_id, type, payload, fires_at, idempotency_key)
select s.id, 'daily_decree', jsonb_build_object('kingdomId', k.id), s.decrees_from, 'daily_decree:catchup:' || k.id
from enabled s join public.kingdoms k on k.season_id = s.id
on conflict (idempotency_key) do nothing;

commit;

-- Check: both columns should say true.
select to_regclass('public.inbox_items') is not null as inbox,
       exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'kingdoms' and column_name = 'last_deserted_at') as desertion;
