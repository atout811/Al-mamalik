-- M5 step 4: popularity. Taxes, food rations and festivals move how happy the people are; happy people
-- come and multiply, unhappy ones leave. Lazy like resources: `popularity` and `population` are the values
-- at `popularity_updated_at`, and the server replays the time since then (shared/kingdom/popularity.ts).
--   tax_level / ration_level  the player's settings; settings_at = when they were last set (harsh ones
--                              lapse to normal after 12 h away, design rule 3)
--   festival_kind / festival_until  the festival in progress, if any
--   population becomes fractional (people arrive a little at a time); the API shows it rounded down.

alter table public.kingdoms
  alter column population type double precision,
  add column tax_level text not null default 'normal'
    check (tax_level in ('gifts', 'low', 'normal', 'high', 'harsh')),
  add column ration_level text not null default 'normal'
    check (ration_level in ('none', 'half', 'normal', 'double')),
  add column settings_at timestamptz,
  add column festival_kind text check (festival_kind is null or festival_kind in ('feast', 'games')),
  add column festival_until timestamptz,
  add column popularity double precision not null default 50 check (popularity >= 0 and popularity <= 100),
  add column popularity_updated_at timestamptz not null default now();

update public.kingdoms set popularity_updated_at = resources_updated_at;
