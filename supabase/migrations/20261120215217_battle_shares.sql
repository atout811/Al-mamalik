-- Milestone 2, step 7: shareable replay links. A battle gets an unguessable token; anyone holding the link
-- can read that one battle's replay (no login). Only the server reads this table.
create table public.battle_shares (
  id          uuid primary key default gen_random_uuid(),
  battle_id   uuid not null references public.battles (id) on delete cascade,
  created_by  uuid not null references public.players (id) on delete cascade,
  -- 24 random bytes, base64url (32 chars). Not derivable from anything else.
  token       text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);

-- At most one live link per battle.
create unique index battle_shares_active_idx on public.battle_shares (battle_id) where revoked_at is null;
create index battle_shares_created_by_idx on public.battle_shares (created_by);

alter table public.battle_shares enable row level security;
