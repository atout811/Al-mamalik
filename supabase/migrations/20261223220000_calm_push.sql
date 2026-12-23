-- Calmer notifications (GDD §13): every queued push says what it is about, so the sender can group, hold or skip it.
-- 'other' is what a server from before this change writes: it is sent at once, as it always was.
alter table public.push_outbox
  add column if not exists kind       text not null default 'other',
  add column if not exists data       jsonb not null default '{}'::jsonb,
  add column if not exists expires_at timestamptz;
create index if not exists push_outbox_sent_idx on public.push_outbox (player_id, sent_at) where last_error is null;

-- push_level: 'important' (default) or 'all'. app_seen_at: the last time the game reported it was on screen.
alter table public.players
  add column if not exists push_level  text not null default 'important' check (push_level in ('important', 'all')),
  add column if not exists app_seen_at timestamptz;
