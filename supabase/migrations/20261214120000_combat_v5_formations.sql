-- Combat V5 "Free-form Warfare" (sim_version 8): formations are cells in fine arena cells.
--   formations.cells          [{"unit": "spearman", "size": 20, "x": 18, "y": 36}, …]
--   formations.fort_pieces    [{"piece": "wall", "x": 12, "y": 12}, …]
--   formation_templates.cells [{"unit": "spearman", "share": 0.25, "x": 18, "y": 36}, …]
-- The arena is 36 x 48 fine cells; the checks accept 0..63 so a later arena size change needs no migration. A
-- cell is either the older {col, row} shape (Combat V1-V4 seasons) or the V5 {x, y} shape. At most 48 squads
-- (the V5 squad cap is derived from the arena and never exceeds it). Older rows are not touched.

-- Drop the position and count checks that only know {col, row}; the unit and share checks stay.
do $$
declare
  r record;
begin
  for r in
    select conrelid::regclass as tbl, conname
      from pg_constraint
     where contype = 'c'
       and conrelid in ('public.formation_templates'::regclass, 'public.formations'::regclass)
       and (pg_get_constraintdef(oid) like '%@."col"%'
            or pg_get_constraintdef(oid) like '%@."row"%'
            or pg_get_constraintdef(oid) like '%jsonb_array_length%')
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.formation_templates
  add constraint formation_templates_cells_count_check
    check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 48),
  add constraint formation_templates_cells_shape_check
    check (not jsonb_path_exists(cells, '$[*] ? (!exists(@.unit) || !exists(@.share)
      || !((exists(@.col) && exists(@.row)) || (exists(@.x) && exists(@.y))))')),
  add constraint formation_templates_cells_board_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.col) && !(@.col >= 0 && @.col <= 2 && @.row >= 0 && @.row <= 4))')),
  add constraint formation_templates_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 63
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 63))'));

alter table public.formations
  add constraint formations_cells_count_check
    check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 48),
  add constraint formations_cells_shape_check
    check (not jsonb_path_exists(cells, '$[*] ? (!exists(@.unit) || !exists(@.size)
      || !((exists(@.col) && exists(@.row)) || (exists(@.x) && exists(@.y))))')),
  add constraint formations_cells_board_check
    check (not jsonb_path_exists(cells, '$[*] ? (@.col != null && !(@.col >= 0 && @.col <= 2))')),
  add constraint formations_cells_rows_check
    check (not jsonb_path_exists(cells, '$[*] ? (@.row != null && !(@.row >= 0 && @.row <= 4))')),
  add constraint formations_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 63
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 63))')),
  add constraint formations_fort_pieces_xy_check
    check (jsonb_array_length(fort_pieces) <= 12
      and not jsonb_path_exists(fort_pieces, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 63
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 63))'));
