alter table public.kingdoms
  add column oathbreaker_until timestamptz,
  add unique (season_id, id);

create table public.treaties (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null,
  proposer_id uuid not null,
  recipient_id uuid not null,
  duration_hours integer not null check (duration_hours > 0),
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected', 'broken', 'ended')),
  offered_until timestamptz not null,
  accepted_at timestamptz,
  ends_at timestamptz,
  notice_by uuid references public.kingdoms (id) on delete cascade,
  broken_by uuid references public.kingdoms (id) on delete cascade,
  created_at timestamptz not null,
  foreign key (season_id, proposer_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, recipient_id) references public.kingdoms (season_id, id) on delete cascade,
  check (proposer_id <> recipient_id)
);

create unique index treaties_live_pair_idx
  on public.treaties (season_id, least(proposer_id, recipient_id), greatest(proposer_id, recipient_id))
  where status in ('pending', 'active');
create index treaties_recipient_idx on public.treaties (season_id, recipient_id);

create table public.trade_offers (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null,
  maker_id uuid not null,
  taker_id uuid,
  give jsonb not null,
  want jsonb not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'cancelled')),
  created_at timestamptz not null,
  foreign key (season_id, maker_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, taker_id) references public.kingdoms (season_id, id) on delete cascade,
  check (maker_id <> taker_id)
);

create index trade_offers_season_idx on public.trade_offers (season_id, created_at desc);

create table public.caravans (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null,
  sender_id uuid not null,
  recipient_id uuid not null,
  offer_id uuid references public.trade_offers (id) on delete cascade,
  cargo jsonb not null,
  path uuid[] not null check (cardinality(path) >= 2),
  raid_risk uuid[] not null,
  arrives_at timestamptz not null,
  status text not null default 'travelling' check (status in ('travelling', 'delivered', 'raided')),
  delivered double precision,
  foreign key (season_id, sender_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, recipient_id) references public.kingdoms (season_id, id) on delete cascade,
  check (sender_id <> recipient_id)
);

create index caravans_sender_idx on public.caravans (season_id, sender_id);
create index caravans_recipient_idx on public.caravans (season_id, recipient_id);

create table public.politics_journal_lines (
  id bigint generated always as identity primary key,
  season_id uuid not null references public.seasons (id) on delete cascade,
  happened_at timestamptz not null,
  body text not null
);

create index politics_journal_window_idx on public.politics_journal_lines (season_id, happened_at, id);

alter table public.treaties enable row level security;
alter table public.trade_offers enable row level security;
alter table public.caravans enable row level security;
alter table public.politics_journal_lines enable row level security;
