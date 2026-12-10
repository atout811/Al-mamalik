-- Combat V4 can use every tile on the 3 x 5 deployment board.
-- Keep the limit for older rules in the server's formation validation.
alter table public.formations
  drop constraint formations_cells_check,
  add constraint formations_cells_count_check
    check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 15);
