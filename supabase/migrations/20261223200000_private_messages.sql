-- Private messages between two kingdoms of the same season (GDD §10). Only the API reads this table: RLS is on
-- with no policy, and the server returns a row to its sender and its recipient only.
create table public.private_messages (
  id              bigint generated always as identity primary key,
  from_kingdom_id uuid not null references public.kingdoms (id) on delete cascade,
  to_kingdom_id   uuid not null references public.kingdoms (id) on delete cascade,
  -- Made by the client once per message: a retried send never writes a second row.
  client_id       uuid not null,
  body            text not null check (char_length(body) between 1 and 300),
  created_at      timestamptz not null,
  read_at         timestamptz,
  check (from_kingdom_id <> to_kingdom_id),
  unique (from_kingdom_id, client_id)
);
create index private_messages_sent_idx on public.private_messages (from_kingdom_id, to_kingdom_id, id desc);
create index private_messages_received_idx on public.private_messages (to_kingdom_id, from_kingdom_id, id desc);
create index private_messages_unread_idx on public.private_messages (to_kingdom_id, from_kingdom_id)
  where read_at is null;

alter table public.private_messages enable row level security;
