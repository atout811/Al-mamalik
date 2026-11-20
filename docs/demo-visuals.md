# Kingdom and World Map visual demo

## Open the demo

Run `pnpm --filter @mamalik/client dev` and open [the demo](http://localhost:5173/?demo). Use the
**العاصمة** tab for the capital grid and **الخريطة** for the world. Drag to pan, pinch or scroll to zoom,
and use the map-shaped button to fit the whole scene. Both views have Arabic selectors that move the
camera to the chosen building or region. The controls are at least 44 CSS pixels tall.

## Pass 1 · Castle and ground

1. Open [http://localhost:5173/?demo](http://localhost:5173/?demo) and choose **العاصمة** in the bottom
   navigation. Click **معاينة القلعة** beside the building selector. This button is also available in
   [the visual showcase](http://localhost:5173/?demo&visuals).
2. Click **مستوى ١**, **مستوى ٢**, and **مستوى ٣**. The same keep slot and courtyard stay in view at the
   current zoom and pan, with building labels hidden. Level 1 is a low mudbrick hall. Level 2 has a
   taller bannered tower, a wider limestone base, and a low courtyard wall. Level 3 adds a recessed
   gatehouse and two taller crenellated towers. Compare all three at the default phone zoom.
3. Drag, pinch, or scroll to move the view. Click **ركّز على القلعة** to centre the keep, or use the
   map button **عرض الساحة بالكامل** to fit the ground patch. Click **ارجع للعاصمة** to return to the
   capital grid.

All three levels share the capital's 2:1 projection, upper-left light, soft cast shadows, and
stone courtyard. Frame changes are local to the preview.

## Pass 2 · Playable capital and first workers

1. In [the playable demo](http://localhost:5173/?demo), open **العاصمة** and tap the keep roof.
   Try the same selection through **مباني العاصمة**. The gold ground outline marks the selected
   plot. An affordable upgrade adds a glow around the plot and shows **متاح للتطوير** on selection.
2. Select **القلعة** and click **طوّر**. Keep the plot selected to see the scaffold and both progress
   indicators. New demo builds use a short local timer of about 14 seconds once they start. The keep
   swaps to level 2 when the demo reports completion. Reload the page to reset local orders.
3. Use [the read-only showcase](http://localhost:5173/?demo&visuals) to compare **مخزن** (first
   build with foundation and scaffold), **مزرعة** (queued upgrade with stakes and a dashed outline),
   and the finished level 7 **القلعة**. Select smaller plots to inspect their job-specific props.
4. Focus **بيوت** to follow the carrier from the rear of the house to the crate in its front yard.
   Focus **مزرعة** to see the yard worker tend the furrows. Chimney smoke appears at the houses
   and at a built blacksmith. Enable reduced motion to see the workers hold at their work sites
   while construction timers keep updating.
5. Back in `?demo`, open **صمّم الدفاع** and choose a starter layout or a piece. From fit, tap an
   empty perimeter diamond to zoom, then tap its centre to place a draft piece. At editor zoom
   the diamond is at least 44 CSS pixels high. Choose **امسح** to remove a draft piece or click
   **ابني** to apply a valid layout. **الحامية** opens the existing garrison form.

The showcase west stone wall includes damaged masonry. The north wall has a pending palisade
piece, and the south side has a gate, guards and moat. Pass 3 covers the final wall and gate art.

## Isometric battle replay

1. Open [`?demo`](http://localhost:5173/?demo), choose **العاصمة**, and click **معركة تجريبية**.
2. Pause or use **×2**, then drag the timeline or tap an event mark to inspect a shot or breach.
   Drag the battlefield to pan and pinch or scroll to zoom. The fit button shows the whole battlefield.
3. Toggle **خريطة الحرارة** to see damage, breaches, tower kills, and traps on the same diamonds.
   Use **صلّحها** in a defender lesson to open the defence editor at the suggested cell. Change the layout
   and click **جرّب التعديل** to see the before/after comparison.

The practice replay uses the capital's current building levels and the selected defence layout.
An undefended capital uses the starter layout for practice.
Public share links use the structures and events in the stored battle log. Those logs contain no
building levels and record moats and traps only when an event identifies them.

## World Map showcase

The full-map zoom shows the capitals and their crests. Zoom in for ordinary region names, fields,
palm groves, hills, dunes, riverbanks, and camps. Tap a cloud or a clock marker to compare an unseen
region with a dated observation. Look for the marching column and the two red markers for a
contested region and a siege. Reopen the map tab to restart the showcase march.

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
original procedural art drawn at runtime. The capital uses cached ground chunks, reusable masonry
and roof modules, and separate depth-sorted sprites for workers and structures. Mudbrick gives
way to limestone at fortified levels, with glazed teal on the keep and civic buildings. The art
follows the project's CC0 convention. The legacy castle, citadel, tent and UI SVGs,
and the Cairo and Aref Ruqaa fonts retain their [existing credits](../apps/client/public/assets/CREDITS.md).
New shipped raster assets total **0 bytes**.

The capital keeps its camera facing fixed. Close zoom reveals the workers' walk cycles and drifting
smoke. Reduced motion holds worker poses and keeps progress and countdowns active.

## Verification and limits

- Lint, TypeScript, the test suite, and the production client build passed. The tests cover
  the isometric projection, ground and sprite picking, worker depth, keep footprints, building
  level specs, demo build completion, the Phaser resize lifecycle, and simulated pan and pinch.
  On the managed Windows checkout, use
  `pnpm.cmd` in PowerShell and append `--configLoader runner` to the test and client dev/build
  commands to work around the configuration loader's access error.
- Both demo URLs and the capital modules returned HTTP 200. The browser access host was unavailable
  and Computer Use was denied access to Chrome. Screenshots at 390×844 and 1280×800, readability at
  360 px, physical pinch gestures, and device frame rate remain unverified.
- The live map still uses the current full-visibility feed. Fog, timed route markers, and conflicts
  render from supplied observations, paths, and status fields in the showcase. Route movement
  interpolates those timestamps for display, and its ETA is the supplied arrival time. The dunes
  illustrate existing ruins terrain.
- The linked Git index lives outside the writable worktree. The changes are uncommitted on
  `visuals/kingdom-and-map`.
