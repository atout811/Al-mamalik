-- M5 step 5: world resource sites. Which sites a region has comes from its id and terrain (shared/sites),
-- so nothing is stored for them. This table holds only what a player did to one: the crew, the tools and
-- the idle time a raid left behind.
--   workers     people taken from the kingdom's headcount (they count like soldiers for recruiting)
--   tools       bought once; they stay when the crew goes home
--   idle_until  a raid keeps the site idle until then; a scheduled economy_rebalance restarts the output
-- Rows follow the region: when it is captured, they are deleted.

create table public.site_staffing (
  region_id   uuid not null references public.regions (id) on delete cascade,
  site_key    text not null,
  kingdom_id  uuid not null references public.kingdoms (id) on delete cascade,
  workers     integer not null default 0 check (workers >= 0 and workers <= 20),
  tools       boolean not null default false,
  idle_until  timestamptz,
  raided_at   timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (region_id, site_key)
);

create index site_staffing_kingdom_idx on public.site_staffing (kingdom_id);

alter table public.site_staffing enable row level security;
