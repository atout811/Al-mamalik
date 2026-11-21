-- Playtest round 2: one-step pact renewal. The first side to ask for a renewal is recorded here; when the
-- partner asks too, the pact is extended by `renewal_hours` and both columns are cleared.
alter table public.treaties
  add column renewal_by uuid references public.kingdoms (id) on delete set null,
  add column renewal_hours integer check (renewal_hours is null or renewal_hours > 0);
