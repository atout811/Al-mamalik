alter table public.armies
  add column is_returning boolean not null default false,
  add column return_start_fraction double precision not null default 0
    check (return_start_fraction between 0 and 1);
