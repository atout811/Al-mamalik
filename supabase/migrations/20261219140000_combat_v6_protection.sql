-- Combat V6 step 4 (2026-12-19): one hour of protection after any battle on a region (GDD §8, Combat V6).
-- An army that reaches a protected region waits and fights when the hour ends (the arrival event is rescheduled).
-- Only combatV6 seasons write it. NOT applied anywhere.
alter table public.regions add column protected_until timestamptz;
