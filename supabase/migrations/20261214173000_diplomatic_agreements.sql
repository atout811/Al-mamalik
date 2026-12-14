create table public.diplomatic_agreements (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  proposer_id uuid not null,
  recipient_id uuid not null,
  awaiting_id uuid not null,
  terms jsonb not null,
  revision integer not null default 0 check (revision >= 0),
  status text not null default 'offered' check (status in ('offered', 'active', 'declined', 'expired', 'fulfilled', 'refunded', 'partial')),
  expires_at timestamptz not null,
  ends_at timestamptz,
  escrow integer not null default 0 check (escrow >= 0),
  check (proposer_id <> recipient_id and awaiting_id in (proposer_id, recipient_id)),
  foreign key (season_id, proposer_id) references public.kingdoms (season_id, id) on delete cascade,
  foreign key (season_id, recipient_id) references public.kingdoms (season_id, id) on delete cascade
);
create index diplomatic_agreement_parties on public.diplomatic_agreements (season_id, proposer_id, recipient_id);
alter table public.diplomatic_agreements enable row level security;

create table public.agreement_shipments (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.diplomatic_agreements (id) on delete cascade,
  reverse boolean not null default false,
  installment integer not null check (installment > 0),
  status text not null check (status in ('traveling','delivered','intercepted','missed')),
  path uuid[],
  path_index integer not null default 0 check (path_index >= 0),
  arrives_at timestamptz,
  unique (agreement_id, installment, reverse)
);
alter table public.agreement_shipments enable row level security;

create table public.protection_clashes (
  agreement_id uuid not null references public.diplomatic_agreements (id) on delete cascade,
  clash_at timestamptz not null,
  fulfilled boolean,
  primary key (agreement_id, clash_at)
);
alter table public.protection_clashes enable row level security;

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in (
  'battle', 'returned', 'warning', 'wages', 'shield', 'scout', 'pact_offer', 'pact_notice',
  'betrayal', 'season_end', 'agreement'
));
