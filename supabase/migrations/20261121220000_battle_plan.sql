-- Milestone 5, step 6: the defender's plan on the ground. Wall troops stand on the wall/tower cells the player
-- placed (empty = spread over the whole wall) and the reserve waits at `reserve_at` (null = middle of the castle).
-- The attacker's plan (lanes, siege target) travels inside the march payload, so it needs no column.
alter table public.garrisons
  add column posts      jsonb not null default '[]'::jsonb,
  add column reserve_at jsonb;
