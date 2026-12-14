-- Al-Mamalik: remember which kingdom got an army's warning (owner decision 2026-12-14).
-- On arrival, if the target now belongs to a kingdom that was never warned about this army
-- (the region changed hands during the march), the army goes home without a battle.
alter table public.armies
  add column if not exists warned_kingdom_id uuid references public.kingdoms (id) on delete set null;

-- Armies already on the road: their warning went to the target's current owner.
update public.armies a
set warned_kingdom_id = r.owner_kingdom_id
from public.regions r
where r.id = a.target_region_id
  and a.status = 'marching'
  and a.warned_at is not null
  and a.warned_kingdom_id is null;
