-- War rules (2026-12-29). New seasons opt in through seasons.config.warRules; running seasons never read this column.
-- Must be applied before the server that reads it.
alter table public.regions add column refill_off boolean not null default false;

-- The next owner starts with the switch on, and never with another kingdom's trap or buff.
create or replace function public.clear_defence_trap() returns trigger language plpgsql set search_path = '' as $$
begin
  new.defence_trap := null;
  new.defence_kit := null;
  new.refill_off := false;
  return new;
end;
$$;

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in (
  'battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice',
  'betrayal', 'season_end', 'agreement', 'landmark', 'aid', 'ship', 'beast', 'siege'
));
