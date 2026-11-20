-- Al-Mamalik — Web Push (Milestone 1, step 4).
-- push_subscriptions: one row per browser/device a player turned notifications on for.
-- push_outbox: notifications waiting to be sent. Event handlers add rows inside their own transaction;
-- the worker sends them afterwards, so no network call ever happens while a game transaction is open,
-- and a failed send is simply retried.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index push_subscriptions_player_idx on public.push_subscriptions (player_id);

create table public.push_outbox (
  id          bigint generated always as identity primary key,
  player_id   uuid not null references public.players (id) on delete cascade,
  title       text not null,
  body        text not null,
  url         text not null default '/',
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index push_outbox_pending_idx on public.push_outbox (id) where sent_at is null;
create index push_outbox_player_idx on public.push_outbox (player_id);

alter table public.push_subscriptions enable row level security;
alter table public.push_outbox        enable row level security;
