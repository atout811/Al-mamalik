create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  treaty_id uuid not null references treaties(id) on delete cascade,
  proposer_id uuid not null references kingdoms(id) on delete cascade,
  recipient_id uuid not null references kingdoms(id) on delete cascade,
  proposer_target_id uuid not null references regions(id) on delete cascade,
  recipient_target_id uuid not null references regions(id) on delete cascade,
  proposer_role text not null check (proposer_role in ('raid','occupy')),
  recipient_role text not null check (recipient_role in ('raid','occupy')),
  proposer_army_id uuid references armies(id) on delete set null,
  recipient_army_id uuid references armies(id) on delete set null,
  proposer_leg_id uuid,
  recipient_leg_id uuid,
  clash_at timestamptz not null,
  status text not null default 'proposed' check (status in ('proposed','active','declined','withdrawn','completed')),
  check (proposer_id <> recipient_id)
);
create index campaigns_season_idx on campaigns(season_id,clash_at);
create unique index campaigns_proposer_leg_idx on campaigns(proposer_leg_id) where proposer_leg_id is not null;
create unique index campaigns_recipient_leg_idx on campaigns(recipient_leg_id) where recipient_leg_id is not null;
alter table public.campaigns enable row level security;
