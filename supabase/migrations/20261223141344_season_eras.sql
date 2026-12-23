-- Season eras (2026-12-23): the first neutral lands of the first era pay points, one ledger slot each.
-- Widens two checks only; existing rows stay valid. Must be applied before the server that writes these rows.
alter table public.score_events drop constraint score_events_kind_check;
alter table public.score_events add constraint score_events_kind_check
  check (kind in ('ranked_win', 'key_hold', 'repel', 'treaty_keep', 'betrayal_win', 'land_race'));
alter table public.score_events drop constraint score_events_slot_check;
alter table public.score_events add constraint score_events_slot_check
  check (slot in ('ranked_win', 'key_hold', 'repel', 'treaty', 'land_1', 'land_2', 'land_3'));
