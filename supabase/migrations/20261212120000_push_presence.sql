-- Al-Mamalik: no push while the game is open.
-- The client reports while the game is visible on screen; the worker skips (and marks done) any push
-- for a player whose app_active_until is still in the future. Cleared when the game is hidden or closed.
alter table public.players add column if not exists app_active_until timestamptz;
