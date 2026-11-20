# Art direction for the Kingdom and World Map

Build an original medieval Egyptian and Levantine fortress town in fixed 2:1 isometric projection.
Use the same sun, materials and sprite silhouettes on a relief campaign map. Start with one castle
at levels 1–3 and one patch of ground. The owner should be able to read the three upgrades on a
phone with the labels hidden before we produce the rest of the town.

## What makes Stronghold Crusader feel playable

The original _Stronghold Crusader_, as shown in the HD release, uses a three-quarter battlefield.
A keep has a roof, two visible faces and a shadow that falls onto ground it shares with its
neighbours. Paths, wall runs and building bases agree on the same axes, so a player can infer
where a person can walk and where the next wall piece will go. Sand has broad quiet patches,
groves and fields create dense pockets, and banks and rock shelves show a lit top lip and a
dark drop. The terrain gives the objects scale. [Firefly Studios reference footage](https://fireflyworlds.com/press/sheet.php?p=Stronghold+Crusader+HD)

- **Silhouette and density.** The keep is a single chunky landmark. Hovels, stockpiles and workshops
  read as smaller masses with job-specific shapes. Props cluster at doors and work sites, with
  open lanes in between. A gate is a dark opening in a continuous run of masonry. Roofs and
  crenellations read before stones, tools or text.
- **Lighting.** A warm lit roof, a mid-tone face, a darker face and a short cast shadow make each
  sprite occupy space. Door recesses and the meeting of walls and ground use the darkest tones.
  Repeated stone courses and material highlights establish scale across neighbouring sprites.
- **People and units.** The woodcutter leaves the hut and cuts trees. An ox hauls stone from a
  quarry to a stockpile. Tiny walking figures and carried loads explain what each building does.
  A soldier's shield, spear or banner changes the silhouette at the same scale.
  [Firefly Studios game manual, pages 18, 36–37 and 59](https://steamcdn-a.akamaihd.net/steam/apps/40970/manuals/Stronghold_Crusader_HD_Manual_-_English.pdf)
- **Feedback with sound off.** Treat a puff of dust at a footfall or impact, a smoke plume at a
  chimney and falling rubble at a breach as cues with a visible source and a short lifetime.
  Scaffold, a changed outline and a persistent progress bar carry a construction state across
  visits. A new silhouette makes a completed upgrade visible even if the player missed the effect.
- **A playable frame.** The original groups build categories and the current tools below the
  battlefield, with a minimap and status readouts beside them. Use a slim resource rail and a
  contextual action strip on mobile. Keep the scene large enough to read before opening details.
  [Firefly Studios game manual, section 2.1](https://steamcdn-a.akamaihd.net/steam/apps/40970/manuals/Stronghold_Crusader_HD_Manual_-_English.pdf)

Our capital already has level art, scaffolding, garrison figures and ambient motion. It paints
square plots, buildings and forts on a top-down board, with the buildings, forts and guards
composited into one texture in `CapitalGrid.tsx`. The World Map already has useful picking,
ownership, label priority and visibility states. `worldArt.ts` paints most of the terrain into
one atlas and `WorldMap.tsx` places emblem-like landmarks above it. The largest change in both
views is to give each important object a ground anchor, a face that shows height and a shadow
shared with the landscape. Keep the existing sandstone, walnut, teal and gold palette.
[Current demo guide](demo-visuals.md)

## Production choice and budgets

| Approach                                   | Cost for one developer                                                                                          | Main risk                                                                                                                                         | Transfer and runtime                                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **A. Original isometric canvas sprites**   | 1–2 engineering days for the slice, about 7–12 for the five passes below including review fixes                 | Art can look geometric. Hand-direct the silhouettes and bake material clusters, especially the first castle.                                      | 0 new raster bytes for the slice. Art code ships compressed. Bake reusable atlas frames once, then batch, cull and swap frames. |
| B. Top-down with heavier shading and props | Around a day for a comparable slice. Reuses current picking and layout.                                         | Roof-first silhouettes and flatter wall connections give a weaker sense of walking through a fortress.                                            | Can also ship 0 new raster bytes. Lowest renderer change and setup cost.                                                        |
| C. Licensed pixel or vector packs          | 1–3 days to find, audit, trim and adapt a small set, plus original work for the keep and upgrades               | Projection, period, scale and palette can clash. Pack breadth is of little use if none of its sprites fits the castle.                            | Budget up to 350 kB of selected supplemental frames. Rasterize vectors once and pack cropped frames for batching.               |
| D. AI-generated sheets, sliced into frames | 2–4 days for a usable small set after selecting, cleaning and aligning frames. Repeats for new types and poses. | Perspective, lighting, anchor position and silhouettes can drift across levels and walk cycles. Review provenance and tool terms before shipping. | Sheets can consume the optional raster budget quickly. Crop, remove near-duplicate frames, pack and measure the decoded atlas.  |

Choose **A** in TypeScript on the existing Phaser 4 PWA. Use a small set of reusable extruded
forms and hand-directed shapes, with seeded wear baked into the canvas textures. Reuse
`paintTexture`, the scene palette and the touch camera in `AtlasScene`. Draw and cache terrain in
chunks and use packed, individually anchored sprites for structures and actors. Make new
silhouettes, heraldry, motifs and interface art for Al-Mamalik. Keep all Firefly assets and
marks in the viewing references.

For C, Kenney's **Isometric Tiles Landscape** and **Sketch Desert** are verified CC0 terrain
references or placeholders. Both have a stylized finish and would need palette and scale matching.
CC0 permits reuse and adaptation without mandatory attribution. Log the pack, URL and license in
the repo's asset credits if selected. For any CC BY 4.0 asset, credit the creator, link the source
and license, retain supplied notices and identify changes. [Isometric Tiles Landscape](https://kenney.nl/assets/isometric-tiles-landscape),
[Sketch Desert](https://kenney.nl/assets/sketch-desert),
[CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/),
[CC BY 4.0 deed](https://creativecommons.org/licenses/by/4.0/)

- **Transfer** Keep the combined visual payload for both views **under 1.5 MB** (decimal) on a
  cold production load. Allocate 350 kB for compressed scene-art code and metadata, 350 kB for
  optional compressed raster atlases and 300 kB for scene SVG, fonts and frame chrome. That leaves
  just under 500 kB in reserve. Measure response transfer bytes across both tabs with a cleared
  service-worker cache and browser cache, counting shared art once. Track the Phaser and app
  bundles separately.
- **Memory** Target at most 16 MiB of art texture pixels per mounted scene, estimated as
  width × height × 4 summed across texture uploads. Each 1024 × 1024 RGBA page costs 4 MiB.
  Include terrain chunks, labels and temporary overlap during texture swaps. Release temporary
  canvases and dispose scene textures when switching tabs. Keep the canvas DPR cap at 2 and
  use 1.5 on the lower quality setting.
- **Frame time** Target **60 fps** at 60 Hz on a physical mid-range Android phone, using a
  Galaxy A54 as the proposed reference device. Aim for a p95 frame interval of about 16.7 ms
  (gate at 17.5 ms) and p99 at or below 33.4 ms in each 30-second warmed run. Measure focused
  idle, drag and pinch, and the busiest showcase on each tab. Also record cold first paint and
  check touch and layout on iOS Safari. Keep individual texture-generation work slices below
  50 ms on the reference phone. Rebuild dirty chunks only when source data changes, cap and
  pool moving sprites, and cull off-screen work. Reduce render scale, ambient effects and
  terrain variants in that order if the phone misses the target.

## Kingdom view

### Projection, ground and light

- Keep `GRID`, `BUILDING_SLOTS`, fort cells and server timestamps as the scene inputs. Project the
  **20 × 20** grid with **64 × 32** logical-pixel diamonds. A cell point `(col, row, z)` maps to
  `(ox + 32 × (col − row), oy + 16 × (col + row) − z)`. Project cell corners for the diamond
  and invert the `z = 0` plane for editing and placement. Reuse the same projection for a
  future replay renderer on the shared grid. [M2 plan](m2-plan.md)
- Start with four sand variants, two worn path variants and one cut-stone courtyard family,
  with straight, corner and end transitions. Blend with stepped sand lips and edge chips.
  Raise a decorative stone lip by 4–6 logical px and drop a channel by 6–8 px. Put the highest
  contrast at the ledge and use a darker ground contact line below it. Keep decor elevations
  visual so cell occupancy and pathing follow the existing rules.
- Use a fixed screen upper-left sun. For a nominal sandstone mid-tone, make tops about 15%
  lighter and the right-facing plane about 25% darker. Use a 2–4 px warm umber contact band
  and a cast shadow offset right/down by roughly `(0.35 × height, 0.20 × height)`, using the
  sprite's vertical rise as height. Bake both at 20–35% opacity into the receiving ground/shadow
  layer. Add a few larger chipped edges and staggered masonry courses, with shaded arches and
  beam ends. Reserve glazed teal, glazed bands and geometric inlay for focal structures and trim.
- Draw ground, water and cast shadows first. Sort upright sprites and actors by the projected
  front ground edge or foot, with a stable tie-break. Split tall multi-cell structures into
  depth slices where a path passes behind and in front. Anchor mounted guards to the parapet in
  the tower or wall's depth group. Put selection diamonds on the ground and labels above the art.

### Buildings and visible activity

Dimensions are logical-pixel **sprite boxes** at 1×, including the visible base and excluding the
cast shadow. Centre each drawn base in its reserved slot. Record the base's frontmost ground
vertex as the sprite anchor. A slot can retain empty courtyard around the sprite.

| Level | Keep, 4 × 4 slot                                                     | Houses and other 3 × 3 plots                       | Granary and other 2 × 2 plots        |
| ----- | -------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------ |
| 1     | 144 × 100, squat mudbrick hall, flat parapet and recessed arch       | 94 × 62, one low mass and a work yard              | 66 × 49, one bay and a job prop      |
| 2     | 160 × 122, limestone base, raised main block and one square tower    | 108 × 76, side wing or timber awning               | 74 × 59, annex or taller roof        |
| 3     | 180 × 145, flanking towers, staggered crenels and a shaded gatehouse | 124 × 88, second roofline and connected yard       | 86 × 69, paired bays or taller stack |
| 4–6   | 198 × 164, stepped upper court, taller towers                        | 140 × 100, enclosed compound                       | 96 × 80, walled work yard            |
| 7–10  | 224 × 184, layered stone citadel, restrained teal crown              | 152 × 116, stepped compound with job-specific trim | 108 × 91, expanded compound          |

Level 0 uses the reserved ground alone until an order shows. Within higher bands, use exact
level labels and small trim changes. Give houses plastered flat roofs and awnings, the storehouse
stacked cargo, the granary round bins, barracks a banner and spear rack, and the archery range
target butts and an open yard. In active plots, concentrate 2–4 props by entries and work areas
and leave at least one cell of visual lane between clusters where the grid permits.

- Start with two visible locals, a carrier and a yard worker. Use **24 × 32** boxes, four
  walk frames at 8 fps, two authored diagonal facings and their mirrors. A carrier walks
  a short ground-anchored lane, pauses to set down a sack and returns empty. A yard worker lifts
  or sweeps through three frames at the work site. End the path at a visible door or prop so
  the loop has a purpose. Decor loops carry no population or production meaning.
- Use the same body proportions for guards, with spear, shield or bow silhouettes. Give each
  visible garrison cluster one representative actor when the supplied split has troops for it.
  Use a four-frame flag flutter, a brief pale dust puff on a settled state change, and two or
  three slow smoke sprites from occupied chimneys. Keep at most **12 moving people and 16
  simultaneous effect sprites** in view. Pause loops outside the camera, skip small motion at fit,
  and hold representative poses and progress under reduced motion.

### Fortifications, state and camera

- **Palisade and stone wall** Use 16–20 px of rise for pointed timber and 22–28 px for
  limestone with a dark vertical face, wall walk and sunlit crenels. Join ends, straights,
  corners, tees and crosses with the existing four-neighbour mask. Pick faces and caps in
  projection and make merlons continuous over a whole wall run.
- **Gate and tower** A **64 × 66** arch sprite stands on its cell, with two axis variants
  matching the wall run. Iron-banded doors and the shaded tunnel give a visible closed and open
  state when the feed supplies one. A **64 × 88** square tower with a stair-side slit and deep
  parapet rises above the walls. Put guard positions behind the near crenels.
- **Moat and traps** Use matched diamond bank segments, a dark inner lip and teal water
  6–8 px below the rim. Ripples stay inside the channel. In the defence editor and other
  views entitled to display them, show spikes as dark pits with pale stake tips and oil as a
  bronze cauldron silhouette at its gate-side anchor. Keep the markers readable at editor zoom.
- **Plans, builds and damage** A queued plot gets stakes and a dashed diamond. An active first
  build gets a foundation, timber scaffold and progress bar. An active upgrade retains its
  built silhouette and adds scaffold. New fort edits use a ghost and one projected outline,
  and pending orders use braces and the server timer. On a confirmed completion swap the frame
  and play one short dust puff. At under 100% fort HP add surface chips, below 50% use a cracked
  face and missing crenels, and use a low rubble silhouette for a supplied breach or zero HP.
  Keep the HP readout on selection. Use damage art only for objects with supplied damage state.
- **Camera and controls** Fixed facing, drag pan, pinch or wheel about the gesture centre,
  fit-to-town and selector focus. Include the tallest roofs in fit bounds. Open at about
  **0.8×** around the keep on a 390 px phone, clamped to the fit and **1.6×** zoom limits.
  In normal mode, tap an exposed building or its ground footprint. In edit mode, pick the
  ground diamond, reveal grid and placement outlines and soften occluding sprites. A tap
  below **1.375×** focuses first so a diamond's short axis is at least 44 CSS px. Keep 44 px
  RTL controls and selector access, with Cairo labels and Aref Ruqaa headings. Frame the scene
  with a thin sandstone lip, an upper resource rail and a bottom walnut action strip for the
  current selection. At fit, show the keep and selected state first. At close zoom, reveal
  secondary labels as room permits.

## World Map

Treat the whole island as a relief campaign board under the capital's sun. Preserve `buildGeometry`
and `regionAt` for the coast, region cells and picking, and use the existing adjacency graph for
routes. Give the art the same three-quarter depth cues inside those polygons.

- **Terrain tiles** Fill the region polygons with a seamless **48 × 24** material-tile grid
  in world space, clipped at cell and coast edges. Use three seeded variants per material with
  quiet transitions at boundaries. Put a 4–8 px shadowed cut beneath exposed coastal edges, a
  thin sunlit beach lip and narrow foam against deep teal water. Use reeds, dark bank walls and
  a continuous channel wherever neighbouring revealed terrain supports it. Draw a bridge or
  ford marker at an actual `crossesRiver` link. Prefer dry ochre paths for other visible graph
  links. Draw ownership above the terrain with a narrow double stroke, owner flag and shape
  cues for selected or friendly regions. Keep the terrain hue legible through ownership.
- **Relief and placement** Use angular 36–64 px mountain clusters with a bright ridge, darker
  right plane, foothill and short cast shadow. Use 28–48 px palm and scrub clusters with layered
  crowns, trunks and common ground shadows. Lay crop rows on plains, clumped grass on pasture,
  ochre spoil and a dark portal at gold mines, and broken walls with low dunes in ruins.
  Build the Great Citadel's base as an exposed rock shelf. Seed placement by region ID, reserve
  clearings for landmarks and routes, and bake static terrain and relief into chunks.
- **Landmarks and armies** Use a **56 × 56** capital sprite, a **72 × 72** Great Citadel and a
  **32 × 28** bandit camp, all grounded by a plinth or contact shadow. Keep each capital about
  22–34 CSS px wide across zoom levels when space permits. Put ruler colours on cloth and crests.
  A march uses a **40 × 32** frame with two or three figures, a pennant and sparse trailing dust,
  at a target width of 28–36 CSS px. Interpolate its position using the supplied path and
  departure/arrival timestamps, through the current visible-route filter in `prepareAtlas`.
  Keep ETA and conflict icons tied to their feeds. Use crossed pennants for contested land and
  a red siege glyph at a besieged landmark, with text in the details panel.
- **Fog and zoom** Visible areas have full relief and current markers. Last-seen areas have
  desaturated snapshot terrain and owner, a clock and observation time, with still sprites.
  Unseen areas use an opaque slate-dust mask with a feathered edge drawn inward over the
  region boundary. Only the public coast and selectable region silhouette show there. Suppress
  hidden detail when building the terrain and marker layers. The live feed is currently full
  visibility. Exercise selective fog, conflicts and marches through the existing demo feed
  until the server supplies player-specific observations. At fit show the coast, the major
  landmarks and a few highest-priority labels. On zoom add local labels, camps and graph links.

## Five shippable passes

Run `pnpm --filter @mamalik/client dev` and use `?demo` for the normal flows. Extend the existing
read-only `?demo&visuals` fixture for controlled comparisons and crowded states. For each pass,
capture fit and focused scenes at **390 × 844** and **1280 × 800**, and check label and touch
fit at **360 px**. Profile interactions with the busiest demo fixtures during development.
Use a built client with seeded staging data (or a local production-mode benchmark with the
same fixtures) for the final phone and transfer gates. The demo query is dev-only. Estimates
are engineering days for one developer.

| Pass                                                    | Scope                                                                                                                                                                                                                                                                                | Demo sign-off                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Castle and ground vertical slice** (1–2 days)      | Add a demo-only capital preview at the existing keep slot. Cycle levels 1, 2 and 3 in place at fixed lighting, camera and ground. Build only the keep family and sand, path and courtyard tiles with edge and shadow.                                                                | Open the capital from `?demo` and use the preview level buttons. Capture all three levels with labels hidden at the same camera position. The owner can order them by silhouette at phone size and sees the structure sit on ground. Check drag, pinch, fit and selector focus. Get approval here before pass 2. |
| **2. Playable capital and first workers** (2–3 days)    | Apply approved projection to the full town, use shared modules for active capital building types and modular variants for remaining showcase types, add the two locals, construction art and the contextual action strip. Give existing forts projected placement art for this pass. | In `?demo` use building selection and a build order. In the showcase compare a queued, active and finished state. Follow a worker behind and in front of rooflines. Pause motion and read the same states. Check the defence editor still selects the correct cells.                                             |
| **3. Connected defences** (1–2 days)                    | Finish wall joins, two gate orientations, tower, moat, traps, garrison anchors and fort states.                                                                                                                                                                                      | Try starter layouts and edge editing in `?demo`, including the first tap to zoom and a precise placement tap. In the showcase compare intact and damaged masonry and both gate states, then check a continuous moat corner and garrison placement.                                                               |
| **4. Campaign terrain and capitals** (1–2 days)         | Swap the world base for chunked terrain, relief, shoreline and original grounded landmark sprites. Keep current map interaction and visibility states working.                                                                                                                       | Open the world in `?demo`. Identify forest, mountain and river with labels hidden, select a coastal and an interior region, then follow a crossing marker between the expected neighbours. Confirm fit and focus preserve label and territory selection.                                                         |
| **5. Campaign activity, fog and phone pass** (2–3 days) | Finish march frames, tactical feedback, fog edges and snapshot styling. Tune culling, atlas memory, label thresholds and motion caps.                                                                                                                                                | With `?demo&visuals`, watch the army follow its published route, check ETA and both conflict states, and compare unseen with last-seen. Profile both tabs on the reference phone and exercise reduce motion, touch and a cold tab switch. Verify the file-size and frame-time gates.                             |

## Three owner decisions

1. **Perspective.** After comparing the three castle levels in the phone demo, approve fixed
   2:1 isometric for the capital or choose shaded top-down. Recommend iso if the levels and
   ground depth read clearly at the same zoom.
2. **Architecture.** Choose limestone citadel with restrained teal trim, or an earthier
   mudbrick-led town with palm-timber roofs. Recommend mudbrick early and limestone at the
   fortified tiers, with teal reserved for the keep and civic accents.
3. **Motion density.** Choose quiet functional loops or a busier town within the same phone
   budget. Recommend the carrier, yard worker and representative guards as the default,
   with more people visible only at close zoom if the device meets the frame-time gate.
