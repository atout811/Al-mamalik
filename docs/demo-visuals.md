# Kingdom and World Map visual demo

## Open the demo

Run `pnpm --filter @mamalik/client dev` and open [the demo](http://localhost:5173/?demo). Use the
**العاصمة** tab for the capital grid and **الخريطة** for the world. Drag to pan, pinch or scroll to zoom,
and use the map-shaped button to fit the whole scene. Both views have Arabic selectors that move the
camera to the chosen building or region. The controls are at least 44 CSS pixels tall.

[The visual showcase](http://localhost:5173/?demo&visuals) adds read-only demo examples to both views.

- **Capital.** Compare the level 7 citadel, level 4 houses, and smaller farms and workshops. Select
  **المخزن** to check scaffolding and progress. Inspect the west stone wall for damaged masonry, the
  north wall for palisades and an active fort order, and the south gate for guards, water, oil, and
  stakes. In plain `?demo`, open **صمّم الدفاع** to preview the existing layouts and **الحامية** for
  the existing garrison form. A tap on a tiny grid cell brings the editor in to a usable size.
- **World.** The full-map zoom shows the capitals and their crests. Zoom in for ordinary region names,
  fields, palm groves, hills, dunes, riverbanks, and camps. Tap a cloud or a clock marker to see
  the difference between an unseen region and a dated observation. Look for the marching column and
  the two red markers for a contested region and a siege. Reopen the map tab to restart the showcase march.

## Art and rendering

Both scenes use camel-brown ink, sunlit sandstone, glazed teal, and gold leaf. The source of the
palette, including terrain washes and ruler colours, is `apps/client/src/ui/sceneArt.ts`. The same
tokens feed Phaser's illustration textures and the CSS chrome.

| Tokens                                                | Use                                  |
| ----------------------------------------------------- | ------------------------------------ |
| `ink` #35241c, `night` #241b17, `walnut` #613f2a      | Ink, shaded wood, controls           |
| `parchment` #e5c897, `cream` #ffecc0, `stone` #ddb98a | Paper, highlights, masonry           |
| `gold` #d9a851, `sun` #ffdc8b, `clay` #a64e38         | Inlay, selection, roofs              |
| `olive` #52664a, `tile` #346e68, `water` #377b7d      | Palms, glazed domes, water           |
| `ash` #9d8f78, `rust` #a53c2c, `lapis` #406389        | Old observations, conflict, heraldry |

The capital ground, building and fort illustrations, atlas paper, terrain, and marker sheets are
original procedural art drawn at runtime by `capitalArt.ts`, `fortArt.ts`, `worldArt.ts`, and the two
scenes. It follows the project's CC0 art convention. The legacy castle, citadel, tent and UI SVGs,
and the Cairo and Aref Ruqaa fonts retain their [existing credits](../apps/client/public/assets/CREDITS.md).
New shipped raster assets total **0 bytes**.

The passes for the capital covered ground and silhouettes, state and fort art, then touch targets
and smaller labels. The World Map passes covered the painted atlas, fog and tactical markers, then
label priority, edge readability, and reduced motion. The static paint goes into cached textures.
A small fixed set of sprites handles smoke, birds, trees, water and marches. Reduced motion removes
ambient movement and camera glide while keeping progress and countdowns readable.

## Verification and limits

- Lint, TypeScript, 427 tests, and the production client build passed. On the managed Windows
  checkout, `pnpm test --configLoader runner` and
  `pnpm --filter @mamalik/client build --configLoader runner` use the runner to avoid esbuild's
  permission error while loading configuration from this worktree.
- The demo dev server returned its HTML and client modules. The browser access host was unavailable
  and native Chrome automation was denied. Before/after screenshots at 390×844 and 1280×800 were
  therefore unavailable. Visual clarity, physical pinch gestures, and frame rate on a mid-range
  phone still need browser or device verification.
- The live map still uses the current full-visibility feed. Fog, timed route markers, and conflicts
  render from supplied observations, paths, and status fields in the showcase. Route movement
  interpolates those timestamps for display, and its ETA is the supplied arrival time. The dunes
  illustrate existing ruins terrain.
- The linked worktree index lives outside the writable sandbox and Git could not create its
  lock file. The changes are present in the `visuals/kingdom-and-map` working tree.
