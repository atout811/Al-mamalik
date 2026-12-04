alter table public.inbox_items drop constraint if exists inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (
  kind in ('battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice', 'betrayal', 'season_end')
);
