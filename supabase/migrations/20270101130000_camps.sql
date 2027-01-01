-- The camps and the tries they cost (ECO-03, 2027-01-01). Only seasons with seasons.config.activeEconomy read any of this.
-- Must be applied before the server that reads it.

-- One pool of tries for every side quest. No row: a kingdom that has not spent any yet.
create table public.kingdom_tries (
  kingdom_id uuid primary key references public.kingdoms (id) on delete cascade,
  amount     integer not null check (amount >= 0),
  -- `amount` was true at this moment; the rest comes back with time.
  counted_at timestamptz not null,
  -- Tries won since the season began: every few of them fill a chest.
  won        integer not null default 0 check (won >= 0)
);
alter table public.kingdom_tries enable row level security;

create table public.camp_fights (
  id          uuid primary key default gen_random_uuid(),
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  slot        integer not null check (slot >= 0),
  kind        text not null,
  goal        text not null,
  tries       integer not null check (tries > 0),
  -- What it pays when it is won, as it was promised when he went in.
  pays        jsonb not null,
  status      text not null default 'open' check (status in ('open', 'won', 'lost')),
  seed        text not null,
  setup       jsonb not null,
  orders      jsonb not null default '[]'::jsonb,
  opened_at   timestamptz not null,
  -- The fight is over without its player from here on.
  due_at      timestamptz not null,
  finished_at timestamptz,
  -- What it came to, so that an answer that was lost on the way can be given again.
  result      jsonb,
  check (status = 'open' or (finished_at is not null and result is not null))
);
create unique index camp_fights_one_open on public.camp_fights (kingdom_id) where status = 'open';
create index camp_fights_won_idx on public.camp_fights (kingdom_id, slot, finished_at) where status = 'won';
alter table public.camp_fights enable row level security;
