-- Combat V6 formations (2026-12-19): single fighters in the side's own deploy frame.
--   formations.cells          [{"unit": "archer", "size": 1, "x": 40, "y": 80, "stance": "hold"}, ...]  (at most 12)
--   formation_templates.cells [{"unit": "archer", "share": 0.5, "x": 40, "y": 80}, ...]
-- The V5 xy checks stop at 63 (the V5 arena); the V6 field is 100 x 200, so x may reach 100 and y 200.
-- V5 cells (<= 63) stay valid. NOT applied anywhere.

alter table public.formations drop constraint formations_cells_xy_check;
alter table public.formations
  add constraint formations_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 100
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 200))'));

alter table public.formation_templates drop constraint formation_templates_cells_xy_check;
alter table public.formation_templates
  add constraint formation_templates_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 100
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 200))'));
