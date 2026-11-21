# M4 step 2: world map in Tiny Swords

Branch `m4/02-map`. Run `pnpm --filter @mamalik/client dev`, open `/?demo`, go to the map tab. The first paint takes a few
seconds while about 110 pack files load. Screenshots: `docs/visuals/m4-02/` (390×844 and the whole island).

## What you see

- Pack ground (grass, cliffs, plateaus on mountain regions, rivers with fords, animated shore foam), trees, bushes, rocks,
  gold stones, sheep, all from the pack.
- Every owned region has its castle or tower in the owner's colour (mine is blue); neutral regions with bandits show a
  black camp with a fire and guards; production shows as a pack icon; rare land glows gold.
- Roads are drawn paths between neighbouring regions. A march shows 1–3 running soldiers on the road at the real
  position, with trail and ETA. The demo has one marching column out of your capital.
- Siege = besiegers with campfires and a burning keep; fights = two warriors and dust; fog = clouds; last seen = greyed.
- Picking, tap to select, long-press drag to march, route preview and the live layer are unchanged.

## For the next steps

- Sprite helpers live in `WorldMap.tsx` (`put`, `building`); the pure plan is in `map/worldGround.ts`
  (`buildGrid`, `groundTile`, `decorFor`, `cloudsFor`, `factionMap`).
- The pack has no tents, no horse and no stone/iron icons (stone = rock, iron = tool, horses = sheep for now); step 3 or
  7 could pick better art.

## Check on a real phone

- Soldiers and buildings are sharp (not smeared) at the opening zoom and when pinching; at the far-out zoom the pixel art
  is downscaled and will shimmer a little.
- Names under regions and the ETA/troop labels read right-to-left (the preview draws no Phaser text; the map text still
  uses Phaser's `rtl`, see the step 1 note about zoom 2, so check it).
- Long-press drag still lifts an army; the map pans smoothly with the heavier scene.
