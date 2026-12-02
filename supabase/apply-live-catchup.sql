-- Al-Mamalik: bring the live playtest project up to date after apply-v2-live.sql.
-- Paste into Supabase (project sssmxfuakzooxovzkaju) → SQL Editor → Run. Safe to run more than once.
-- Same changes as these migrations, made idempotent:
--   20261202100000_march_battle.sql
--   20261202120000_journal_inbox.sql
--   20261202140000_desertion.sql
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

commit;

-- Check: both columns should say true.
select to_regclass('public.inbox_items') is not null as inbox,
       exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'kingdoms' and column_name = 'last_deserted_at') as desertion;
