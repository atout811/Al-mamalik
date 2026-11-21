# M5 step 1: the calm world map

Screenshots are at 390 px wide (demo data, `?demo`), in `docs/m5-step1/`.

| Before                             | After (regions, selected: roads lit)      |
| ---------------------------------- | ----------------------------------------- |
| ![before](m5-step1/before-390.jpg) | ![after](m5-step1/after-390-selected.jpg) |

Other tiers: `after-390-regions.jpg` (default view) and `after-390-kingdoms.jpg` (zoomed out: kingdoms as coloured areas with names).

## What changed

- **Terrain:** ground tiles get a quiet tint per terrain (`TERRAIN_TINT`), so the pack's bright green no longer fills the screen.
- **Borders:** owner-coloured thick border with a dark edge and soft inner bands. Mine keeps a thin gold inner line. Free land has a thin muted grey line. Bandit land has a muted brick line and a faint dark wash.
- **Roads:** faint, drawn under the borders and stopped short of every castle. Supply lines (mine) are faint green, and red when cut. Roads to the selected region's neighbours light up. A marching army's route is still drawn in its colour.
- **Decorations:** about 45% as many, kept inside 60% of the region so none sit on or near borders. Shown only at close zoom.
- **Zoom tiers** (`TIER` in `map/mapTheme.ts`): below 0.55 kingdoms, with big coloured areas and a kingdom name; 0.55–1.15 regions with castles, armies and region names; above 1.15 decorations, owner names and garrison counts too.
- Every number and colour is in `apps/client/src/map/mapTheme.ts`. Tapping, the region card, march arrows, fog and the legend are untouched.

## Not verified

The preview pane's Phaser text is checked only on screen here, not on a real phone.
