-- Unpaid wages (GDD §7): while gold is 0 the soldiers desert hourly, applied by a scheduled event.
-- `last_deserted_at` keeps a recompute from causing an extra loss.
alter table public.kingdoms add column last_deserted_at timestamptz;

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items
  add constraint inbox_items_kind_check check (kind in ('battle', 'returned', 'warning', 'wages'));
