-- Quest completion comes from existing histories. Only the once-per-kingdom claims are stored.
alter table public.kingdoms add column claimed_quests text[] not null default '{}';

-- Keep the result as it was when the build finished, even if later orders change the economy.
alter table public.build_queue add column result_line text;
