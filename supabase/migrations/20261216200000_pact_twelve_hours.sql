-- Seven-day seasons offer 12-hour pacts as well (owner decision, 2026-12-16).
alter table public.treaties drop constraint if exists treaties_duration_hours_check;
alter table public.treaties add constraint treaties_duration_hours_check check (duration_hours in (12, 24, 48, 72));
