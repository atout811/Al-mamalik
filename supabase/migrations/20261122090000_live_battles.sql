-- Milestone 5, step 7: battles take game time and can be watched live.
-- The sim runs when the armies meet; the full log is stored then (same seed, same result). The result is applied
-- by a `battle_end` scheduled event at `ends_at`. Until then the row is 'running': every report reader filters
-- on status = 'done', and the live API serves only the part of the log that has already happened.
alter table public.battles
  add column status     text not null default 'done' check (status in ('running', 'done')),
  add column started_at timestamptz,
  add column ends_at    timestamptz,
  -- What the end event needs that is not in the log: the attacking army, a raided site, the leader flags.
  add column pending    jsonb;

create index battles_running_idx on public.battles (region_id) where status = 'running';
create index battles_running_end_idx on public.battles (ends_at) where status = 'running';
