-- Tactical Ranks formations (sim_version 13, owner decision 2026-12-21):
--   formations.cells          [{"unit": "shieldbearer", "size": 20, "rows": 4, "x": 153, "y": 333, "angle": 0, "order": "hold"}, ...]
--   formation_templates.cells [{"unit": "shieldbearer", "share": 0.5, "rows": 4, "x": 153, "y": 333, "angle": 0, "order": "hold"}, ...]
-- Widens x/y bounds from 100×200 (Hex) to 400×540 (Tactical Ranks vertical battlefield).
-- Existing Hex rows (<= 100×200) remain valid.

alter table public.formations drop constraint formations_cells_xy_check;
alter table public.formations
  add constraint formations_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 400
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 540))'));

alter table public.formation_templates drop constraint formation_templates_cells_xy_check;
alter table public.formation_templates
  add constraint formation_templates_cells_xy_check
    check (not jsonb_path_exists(cells, '$[*] ? (exists(@.x) && !(@.x.type() == "number" && @.x == @.x.floor() && @.x >= 0 && @.x <= 400
      && @.y.type() == "number" && @.y == @.y.floor() && @.y >= 0 && @.y <= 540))'));
