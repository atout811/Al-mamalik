# M4 step 4: capital in Tiny Swords

Branch `m4/04-capital`. Run `pnpm --filter @mamalik/client dev`, open `/?demo` (or `/?demo&visuals` for a fully built
town with walls), menu → العاصمة, or tap your castle on the map. Screenshots (390 wide): `docs/visuals/m4-04/`.

## What you see

- **A top-down town** on pack grass: 21 plots, stone walls, wooden palisades, gates, towers, a moat, a plaza, streets,
  and a forest margin. Empty plots are dashed earth with a hammer waiting.
- **Tap a plot → the build ring.** Round buttons arc over it (hammer = build/upgrade, swords = train 5 on military
  buildings, shield = garrison and red swords = design defence on the castle, X = close) and a paper card below shows the
  name, level, cost and time, or why it cannot be done ("ناقص خشب").
- **Build:** two pawns run out of the castle, hammer with dust puffs while the bar fills, then walk home; the building
  pops up with a dust burst. Upgrades do the same; a gold hammer bobs over anything you can afford to upgrade.
- **Train:** two warriors drill outside the barracks while the batch runs; when it finishes new soldiers walk out of the
  barracks and join the parade on the plaza.
- **Garrison:** the same drag panel (button "الحامية" or the shield); saved guards walk up to the towers and walls.
- **Alive:** townsfolk stroll, carriers shuttle goods, sheep graze, chimneys smoke, the forge burns, trees sway.

## For the next steps

- `kingdom/townLayout.ts`: `lookFor(type, level, size)` decides how every building looks; add a building there.
- `CapitalGrid.tsx`: `TownData` / `TownActions` / `PlotPlan` are the whole interface to the screen.
- Step 5 moves the dock (garrison panel, defence editor, practice fights) into Phaser; the ring then replaces the train shortcut.
- Step 7 adds sound to the ring buttons, build start/finish and training; the hooks are `onBuild`, `grew` in `drawTown` and `reconcileSoldiers`.

## Check on a real phone

- Frame rate with ~30 sprites animating (the preview pane runs at about 1 fps, so motion was not judged by eye).
- Arabic on the ring card and plot labels; the ring and card clear the bottom dock for plots at every edge.
- Pawn and soldier feet line up with the ground (origins were guessed from the sheets); sheep and carriers look right.
- Stone wall tile reads as a wall (it is the cliff face of the ground sheet, blue-grey); the gate arch is drawn in code.
- Pinching and panning still feel right with the 460 px overscan; tapping a tall tower roof picks that building.

## Missing art

No farm, mine, market, forge, stable or wall/gate pieces in the free pack (see decisions). Gate arch is drawn in code.
