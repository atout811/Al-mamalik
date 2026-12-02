-- Step 10 (journal-v2): the per-kingdom results inbox. One row per thing that happened to a kingdom
-- (a battle it fought, an army back home, an army heading for it). `seen_at` is set when the player
-- taps "تمام"; the journal itself reuses `chronicle_entries` from schema v2.

create table public.inbox_items (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  kind        text not null check (kind in ('battle', 'returned', 'warning')),
  -- Natural key of the event, so a retried worker event never writes a second card.
  ref         text not null,
  data        jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  created_at  timestamptz not null,
  seen_at     timestamptz,
  unique (kingdom_id, kind, ref)
);

create index inbox_items_unseen_idx on public.inbox_items (kingdom_id, created_at desc) where seen_at is null;

alter table public.inbox_items enable row level security;
