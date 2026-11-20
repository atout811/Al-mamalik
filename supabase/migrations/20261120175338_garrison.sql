-- Milestone 2, step 3: capital garrison. The player assigns troops to the wall and the gate; the rest of the
-- stationed army stands in the reserve (derived, not stored). `rule` is one of DEFENCE_RULE_IDS in
-- packages/shared/config/garrison.ts. Counts are clamped against the real stationed army when read.
-- The server (service role) is the only writer, so RLS has no policies.
create table public.garrisons (
  kingdom_id  uuid primary key references public.kingdoms (id) on delete cascade,
  -- e.g. {"archer": 10}
  wall        jsonb not null default '{}'::jsonb,
  gate        jsonb not null default '{}'::jsonb,
  rule        text not null default 'reserve_to_breach'
                check (rule in ('reserve_to_breach', 'archers_hunt_siege', 'knights_sortie')),
  updated_at  timestamptz not null default now()
);

alter table public.garrisons enable row level security;
