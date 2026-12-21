-- New seasons opt in via seasons.config.arabianDawn. Old logs and armies stay unchanged.
alter table public.kingdoms add column expedition jsonb;
alter table public.armies add column march_relic text;
alter table public.regions add column defence_trap jsonb;
-- An occupation must never pass a trap to the next owner.
create function public.clear_defence_trap() returns trigger language plpgsql set search_path = '' as $$
begin
  new.defence_trap := null;
  return new;
end;
$$;
create trigger reset_defence_trap before update of owner_kingdom_id on public.regions
for each row when (old.owner_kingdom_id is distinct from new.owner_kingdom_id)
execute function public.clear_defence_trap();
