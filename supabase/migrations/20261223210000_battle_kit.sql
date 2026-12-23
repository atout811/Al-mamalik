-- Battle kit (2026-12-23): buffs, paid traps and paid preparations in place of relics. New seasons opt in through
-- seasons.config.battleKit; running seasons keep relics. Only adds columns: must be applied before the server that
-- reads them.
alter table public.armies add column march_kit jsonb;
alter table public.regions add column defence_kit jsonb;
-- An occupation must never pass a trap or a defence buff to the next owner.
create or replace function public.clear_defence_trap() returns trigger language plpgsql set search_path = '' as $$
begin
  new.defence_trap := null;
  new.defence_kit := null;
  return new;
end;
$$;
