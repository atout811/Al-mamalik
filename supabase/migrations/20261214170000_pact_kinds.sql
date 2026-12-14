alter table public.treaties
  add column kind text not null default 'nonAggression'
    check (kind in ('nonAggression', 'defensive', 'full')),
  add column upgrade_of uuid references public.treaties (id) on delete cascade;
