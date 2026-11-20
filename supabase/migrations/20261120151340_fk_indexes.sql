-- Covering indexes for foreign keys flagged by the Supabase performance advisor.
-- Deletes/updates on the referenced rows (and joins) stay index-backed.
create index build_queue_scheduled_event_idx on public.build_queue (scheduled_event_id);
create index kingdoms_season_capital_idx on public.kingdoms (season_id, capital_region_id);
create index kingdoms_player_idx on public.kingdoms (player_id);
create index region_adjacency_season_a_idx on public.region_adjacency (season_id, region_a);
create index region_adjacency_season_b_idx on public.region_adjacency (season_id, region_b);
create index scheduled_events_season_idx on public.scheduled_events (season_id);
create index start_slots_season_capital_idx on public.start_slots (season_id, capital_region_id);
