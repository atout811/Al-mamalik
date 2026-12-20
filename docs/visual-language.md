# Visual language: "الدنيا الصغيرة" (Small World)

> **Binding.** Every screen, sprite and motion in the game follows this file. If a screen needs something that
> isn't here, add it to this file first (with the user's OK), then build it. Game rules live in `docs/GDD.md`.
> Agreed with the user on 2026-12-01. The discussion behind it is in `docs/archive/design-v2/`.

## Shared identity across agents (2026-12-12)

Hesham wants a single visual identity across the entire game. This guide is the reference for both workstreams.
The visual refresh owns the world, non-combat UI and reusable art for soldiers, terrain and maps, including
motion for later use in combat. The combat agent owns map assembly in planning and battles, formation, battle,
replay and result screens, including their layouts and interaction. Shared styling applies to both.

- **World and identity.** Use the small living pixel world below, the free pack and original matching art.
  Carry the same kingdom colour and secondary symbol across views wherever identity is visible. Preserve fog
  and scouting limits. A change in camera or scene must not change what a kingdom's symbol means.
- **Materials and controls.** Use the Palette and component list below. Reuse `apps/client/src/ui/kit/`
  (`theme.ts` for colours and patches, `text.ts` for Arabic text, `parts.ts` for controls, `index.ts` for exports).
  Keep the same wood, paper, ink, buttons and state meanings in the world and in combat. Check all consumers
  before changing a shared default. Coordinate changes that affect another agent's screens.
- **Type and motion.** Apply Typography and Motion principles below. Check Lalezar titles, Cairo labels,
  RTL digits, 12 px minimum and 14 px decision text at 360 px. Motion follows a game event, respects reduced
  motion and leaves the resulting state readable. Keep scene-specific effects consistent with that hierarchy.
- **Review.** Compare the same kingdom and a shared control side by side across screens at phone size.
  Include a long Arabic name, selected and disabled states and a reduced-motion frame where applicable.
  Call out missing device checks. If worktrees differ, compare the approved guide sections before integration.
  Bring new visual conventions to Hesham here before adopting them. Concept images are proposals until approved.

## The chosen direction

### Mamluk Pixel Art (approved 2026-12-12)

[Approved reference for all agents](visual-refs/mamluk-pixel.png). This hybrid of the simple and detailed
pixel studies supersedes the earlier mockup for art direction. The reference shows a close view. Its scale,
composition and example kingdom colours do not prescribe map layout, player assignments or new game rules.

- **Building perspective (approved 2026-12-15).** Use [angle B](visual-refs/building-angle-b.png) for all future building designs. Match the visible roof depth, open tower tops and foreshortened front walls against a neighbouring house at map scale. The projection guide used 57° elevation. The image is the visual target. Use the [approved capital](../apps/client/src/season/capital-b.png) for limestone shading, wood, stepped edges and short lower-right contact shadows.
- **Season buildings (approved 2026-12-15).** The [house](../apps/client/src/season/house.png), [barracks](../apps/client/src/season/barracks.png), [fort](../apps/client/src/season/fort.png), [watchtower](../apps/client/src/season/watchtower.png) and [storehouse](../apps/client/src/season/storehouse.png) use 40×40 sprites. Preserve angle B roof depth with broad highlights, bright team trim, warm wood and simplified doors and windows.
- **Season environment — palms & resource sites (approved 2026-12-15).** The 2 date palms (`palm1.png`, `palm2.png`) and 6 resource sites (`site-*.png`) use chunky, low-noise 40×40 × 48-frame (12fps) pixel spritesheets with `#25233a` stepped outlines and matching lower-right contact shadows so they read as one family with the buildings. Map trees remain on the existing Tiny Swords sprites (`ts:tree:1`–`4`).
- Keep chunky pixel silhouettes with stepped dark outlines, warm limestone, arched gates, a patterned dome
  and restrained gold trim. Spend detail on focal surfaces. Leave quiet grass between interactive sites.
- The example capital has two low towers, a clear entrance and one readable standard against open ground.
  Carry the owner's colour and existing symbol. The blue and diamond in the study are one example.
- Light from upper left with short grounded shadows to lower right. Group palms and reeds, step turquoise
  shallows into deeper water, separate golden wheat, timber stacks and quarry blocks by shape at phone size.
- Small workers have oversized heads, distinct loads and a clear stride. Animate cloth, water, footsteps
  and other moving parts independently. Provide a composed still for reduced motion.
- Use this same material, lighting and silhouette language in combat under the combat agent's direction.
  Preserve the shared palette and typography below. Validate a playable region before wider rollout.

The game looks like a **small living diorama** drawn in the Tiny Swords style we already own: chunky pixel
sprites, soft green land, teal water with foam, wood and paper UI. The world is one continuous landmass. Kingdoms
are told apart by coloured borders, castles and flags in their owner's colour. Things happen on the map where you
can see them: soldiers walk along roads, burnt sites smoke, unknown land sits under clouds.

We looked at three directions (diorama, war-table parchment, flat Mamluk mosaic). The user chose the diorama's
art style, then rejected the first map (separate islands felt like isolated cases and the other kingdoms felt
absent) and the first battle (too poor). Version 2 below fixes both and is what we agreed.

**Reference frames** (mockups, not final art):

- Live page: <https://claude.ai/artifact/HpD2aLGR6uAXawLkXKiwJu> (private to the user)
- Snapshot: [`visual-refs/small-world-v2.png`](visual-refs/small-world-v2.png)

| Frame           | What it shows                                                                                                                                                                                                                                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map, close zoom | Your land at about 1.35×. Each owned region is tinted in its owner's colour (yours slightly stronger) and each kingdom has a thick outer border, with faint lines between its own regions; neutral land is untinted. Sites are drawn inside regions (trees = forest, rocks = quarry, sheep = pasture, field = farm, gold stones = gold vein); ★ richness and building level discs show only at the closest zoom or on the picked region (building size still shows level). Roads between regions are the graph. Your army walks a road with a timer chip; an enemy army comes with a red warning chip. |
| Map, far zoom   | The whole room: 12 kingdoms with a flag and name chip at each capital, the number of regions shown as small flags, alliance / war / broken-treaty lines between capitals, and fog with clouds over land not seen yet.                                                                                                                        |
| Region card     | Bottom sheet (Banner paper) over the dimmed map: ribbon title in the owner's colour, the sites with stars, building and output, free slots, defence summary with squad figures, the last event ("كريم هجم امبارح…"), and actions.                                                                                                            |
| Battle setup    | The arena takes the region's terrain (forest on a flank, river with a ford). Dashed 3×5 grid per side. Your squads on your half; the enemy half is under cloud except scouted squads. A wood tray at the bottom holds the 5 unit types with remaining counts.                                                                                |
| Battle replay   | Same terrain without the grid. Squads move, arrows arc, dust at the clash, healer glow, squads drawn with fewer figures as they lose men. Two strength bars, round counter, one narration line, play / speed / "ابعتها للجروب".                                                                                                              |
| Unit roster     | The 5 unit types with role and weakness, and a dashed slot for cavalry later.                                                                                                                                                                                                                                                                |

## Art source (decided 2026-12-01)

We use the **free Tiny Swords pack** by Pixel Frog (<https://pixelfrog-assets.itch.io/tiny-swords>).
It is "name your own price" at $0. The licence allows commercial use and editing, credit is optional, and
redistributing or reselling the assets, or using them to train AI, is not allowed.
Cavalry and walls are not in the free pack. We draw them ourselves in the same style, or postpone them.
**Update 2026-12-15 (owner decision, supersedes the 2026-12-14 update):** we do not draw new art. Every time we drew our own pieces they came out worse than the pack, so new visuals come from the Tiny Swords pack (its sprites, recolours and arrangement). Art-feel work goes into layout, borders, sheet size and use of the pack, not new sprites.
**Update 2026-12-20 (owner decision, supersedes the 2026-12-15 update above; see docs/decisions.md):** one painted
Arabian Dawn style everywhere. Every Tiny Swords piece players see is replaced by painted art with the same frame
sizes (trees, bushes, rocks, gold, sheep, clouds, coast foam, map workers, UI sheets, icons). Card and button
frames are fully painted (cedar, brass, parchment, enamel). Each battle terrain has its own painted arena; the
hex grid shows faintly in the replay and clearly only on the formation board. Map ground stays seamless repeating
painted tiles. Light from the upper left, warm ink outline `#3a2210`, the approved capital as the style reference.
The paid **Tiny Swords: Warfare** expansion (cavalry, king, walls, towers, siege; about $15–30, early access)
is the upgrade path if we ever want to pay. It is not part of the plan now.

We compared it with other packs, free and paid: MiniWorld + Puny Characters (Shade, CC0), Mini Medieval + desert,
Cute Fantasy, Tiny Kingdom Armies, Kenney Medieval RTS, CitrusGames units, Ivess tileset and VectoRaith's Arabian
buildings. None covers soldiers, land, buildings and UI at the same quality and size, and mixing packs breaks the
look. The comparison is at <https://claude.ai/artifact/6HrSfMYqsE3cDJjN8wdDRR> (private). We use VectoRaith's
Arabian buildings only as a reference when drawing domes, arches and palms in our own style.

## How each frame serves "people and politics"

- Player **names** are on every owned region (ribbon nameplate) and every capital flag. You always see whose
  land you are looking at.
- **Consequences stay visible as state**: a burnt site keeps smoke or rubble, a lost region changes colour, a
  broken treaty is drawn on the far map. Effects alone are not enough; a player who missed the moment still sees
  the result.
- **Threats are physical**: an army is soldiers on a road with a timer, not a row in a list.
- The far zoom is the **politics view**: who is big, who is allied, who betrayed whom. It should look good as a
  WhatsApp screenshot.

## Palette

Taken from the Tiny Swords art so UI and world match. Exact values go into a theme config file, not into code.

| Role              | Colour                                 | Use                                  |
| ----------------- | -------------------------------------- | ------------------------------------ |
| Grass             | `#8fb54a` (pack tile)                  | land                                 |
| Water             | `#47aba9` (pack tile) + foam `#dcf8f0` | sea, lakes, rivers                   |
| River banks (map) | earth `#7d5c38`, sand `#dbc28d`        | river regions on the season map      |
| Mountain (map)    | pack slate tinted to `#9c9a8c`         | stone ground and rim peaks           |
| Cliff             | `#4b7a73` / `#2f4f4b`                  | land edge depth                      |
| Wood              | `#8a5a3a`, dark `#3a2210`              | HUD bars, trays                      |
| Paper             | `#f0e2c0`                              | sheets, cards, chips                 |
| Ink               | `#3a2210`                              | text on paper, outlines              |
| Star gold         | `#ffd54a` with ink outline             | richness stars                       |
| Danger            | `#8a2a20`                              | incoming attack, losses, red buttons |
| Gain              | `#2e6a3a`                              | production, gains                    |
| Neutral / bandits | pack black units `#56657e`             | bandits, unowned land                |

**Player colours (12):** blue `#3d8aa6`, red `#c8544a`, yellow `#c9a83d`, purple `#9a68a3`, green `#5a9a4a`,
orange `#d9823b`, pink `#d06a96`, teal `#2f9e8f`, navy `#4a5fa8`, lime `#9bb83a`, wine `#8a2f45`,
brown `#8a5a3a`. The pack ships only blue, red, yellow, purple and black sprites, and black is kept for bandits.
The other 8 colours are made by a
**palette-swap shader** on the nearest base sprite (the mockup fakes this with CSS filters). A player's colour is
used for: region border band and tint, castle/house/tower, soldiers, nameplate ribbon, flag. Each player also needs a
**second cue besides colour** (flag shape or symbol) so close colours and colour-blind players still work.

## Typography (Arabic, RTL)

- **Display: Lalezar.** Ribbon titles, region name on the card, round counter, big numbers. Chunky and playful,
  fits the pixel art.
- **UI and body: Cairo** (600–800 for labels, 400 for sentences). Nameplates, chips, rows, narration.
- **Arabic-Indic digits** (٠١٢٣…) everywhere in the game.
- **Minimum 12px at a 360px-wide screen**; 14px for anything a player must read to decide.
- **Text over the map always has an outline or sits on a chip/ribbon.** Never plain text on grass.
- All text is drawn in Phaser with `rtl: true` and must be checked on a real phone. The mockups used canvas text
  in a browser, which is not proof that Phaser renders it the same.

## Components

Every screen is built from this list. A new screen that needs something else adds it here first.

| Component                              | Built from                                                                                                  | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HUD bar**                            | WoodTable 9-slice                                                                                           | Top: resources with pack icons + day counter chip. Bottom: 4 round nav buttons with labels.                                                                                                                                                                                                                                                                                                                                                                                      |
| **Sheet**                              | Banner 9-slice (paper with rolled bottom)                                                                   | Slides up from the bottom over the dimmed world. Region card, army, treaty, journal.                                                                                                                                                                                                                                                                                                                                                                                             |
| **Title ribbon**                       | BigRibbons 3-slice, row = owner colour                                                                      | Sheet and arena titles. Neutral uses the black row.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Nameplate**                          | BigRibbons, small                                                                                           | Under each region on the map: the region name only (outlined text, owner-colour dot), shown at the closest zoom and fading out when zoomed out; the picked region always keeps its name. Owner and politics are shown by territory colour and the far-zoom chips, never per region.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Card row**                           | paper tint rounded rect                                                                                     | Icon or sprite on the start side, name, stars, state, output on the end side. Empty or actionable rows use a warm highlight.                                                                                                                                                                                                                                                                                                                                                     |
| **Button**                             | BigBlueButton / BigRedButton 9-slice                                                                        | Blue = normal action. Red = war or irreversible (march, attack, break treaty). A destructive action beside a main button (demolish) starts as an ink outline with red text and turns red only for the second, confirming tap.                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Round button**                       | SmallBlueRoundButton                                                                                        | Nav and replay controls.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Chip**                               | paper pill with ink border                                                                                  | Timers, terrain tags, legend, hints. Danger chip is solid red with white text.                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Map marker: army**                   | 3–4 soldier sprites on the road + timer chip                                                                | Own army: paper chip with owner-colour text. Enemy coming: red ⚠ chip.                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Map marker: site**                   | terrain sprites inside the region + ★ under them                                                            | Forest, quarry, pasture, farm, gold vein, iron mine.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Kingdom flag**                       | pole + pennant in player colour + name chip                                                                 | Far zoom only. Your own capital gets a white ring and "إنت".                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Politics line**                      | dashed line between capitals + label chip                                                                   | Alliance gold, war red, broken treaty grey with ✗.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Fog**                                | dark gradient + drifting clouds (pack)                                                                      | Unknown land. Known but distant land stays visible.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Battle squad**                       | 3 figures of one unit type + count badge                                                                    | Fewer figures as the squad shrinks. Badge in owner colour.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Formation tile**                     | dashed outline; gold outline = drop target                                                                  | Setup only. Hidden during replay.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Unit tray card**                     | paper card with sprite, name, remaining count                                                               | Greyed when none left. Drag to a tile. Reflows into 2 RTL rows (`4+3`) when `n >= 6` so every card stays `>= 44×44 px` at `360 px`.                                                                                                                                                                                                                                                                                                                                              |
| **Strength bar**                       | rounded bar in player colour on dark wood                                                                   | Battle header.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Cohesion bar (Combat V2)**           | slim rounded gold strip (`#f2c14e` / `#d9a23b` low) on `#3a2210` wood base                                  | Sits directly under each side's strength bar in the arena header (`sim_version >= 5` only); drains toward the middle and reaches zero on army collapse.                                                                                                                                                                                                                                                                                                                          |
| **Catapult (Combat V2)**               | drawn in Phaser Graphics (`catapultArt.ts`) + pack Pawn, Wood Resource, `Rock2`, `Explosion_02` / `Dust_02` | Wooden siege frame with two iron-hub wheels, faction-coloured pennant and 3-pose throwing arm (`cocked` / `release` / `settle`), drawn in Tiny Swords ink outline and flat fills (`56×44` base). In the arena: one Pawn crewman stands behind the machine alongside a small Wood Resource pile; throws a rotating `Rock2` stone on an arc (`Explosion_02` + `Dust_02` on wall/piece hits, `Dust_01` on squad hits). Cards and the formation tray use the static cocked-arm icon. |
| **Heavy Cavalry (Combat V3)**          | drawn warhorse (`cavalryArt.ts`, `52×38`, 2 gallop poses) + pack `Lancer` (`0.56×` rider)                   | Chestnut warhorse with dark ink outline, flat fills, faction caparison and iron chamfron (`2` mounted figures per squad on the arena/formation board; static `cavalryIconKey` in tray & train strip).                                                                                                                                                                                                                                                                            |
| **Charge cue & aura (Combat V3)**      | `2 px` gold bar inside `30×16` squad badge + `0xf2c14e` (`ADD`) ground aura                                 | Sits along the bottom edge of the existing `30×16` squad count badge (count text nudged `-1 px` so `BADGE_H = 16` stays unchanged); gold ground aura glows when `charge >= 100`.                                                                                                                                                                                                                                                                                                 |
| **Synergy tether & pills (Combat V3)** | `3 px` dashed gold/emerald tethers (formation) + paper/ink pills (`>= 12 px`, arena)                        | Formation editor draws `3 px` dashed tethers between qualifying squads on selection with brief Arabic labels. Arena plays a `650 ms` Round-0 pulse and up to `3` pills (`تلاحم`, `حماية`, `حرم الحكيم`), then vanishes.                                                                                                                                                                                                                                                          |
| **Arena living stage & battle scars**  | `hybridStage.ts` cutaway + `T_FOAM` river exit + `sceneryArt.ts` / `dressing.ts` + `MAX_SCARS = 24`         | Default arena stage across all terrains/versions: raised cutaway, flowing river exit, dirt clash-road across rows 1–3, flank camps/banners, subtle cloud shadows (`alpha <= 0.12`), wall torches (`fire2`), and capped persistent arrow/scorch/rubble scars (`prefers-reduced-motion` freezes loops).                                                                                                                                                                            |
| **Ring menu**                          | 2–4 SmallBlueRoundButtons around a world object                                                             | Tap an army on the map: camera eases in, the ring opens around it. Icon + 12 px label under each. Construction and upgrades use the region sheet only.                                                                                                                                                                                                                                                                                                                    |
| **Build marker**                       | dashed paper circle + hammer icon on the ground                                                             | Empty slot in an own region. No direct construction menu on tap; select the region and build via its sheet.                                                                                                                                                                                                                                                                                                                                                                                |
| **Cost pips**                          | resource pack icons + digits on the action button                                                           | Missing resource: red digits and a short shake on tap. Paid: the icons fly from the HUD to the building.                                                                                                                                                                                                                                                                                                                                                                         |
| **Work dock**                          | row of round portraits above the bottom nav                                                                 | One per running build/training: building or unit sprite, progress ring, timer. Done = gold "✓" bounce; tap flies to it.                                                                                                                                                                                                                                                                                                                                                          |
| **Army banner**                        | pole + pennant in owner colour + count chip                                                                 | Over a standing army on the map (3 soldiers under it). State icon: idle, moving, fighting, returning. Tap = ring menu.                                                                                                                                                                                                                                                                                                                                                           |
| **Level look**                         | building sprite scale/variant per level                                                                     | Level 1 small, 2 bigger, 3 biggest with a flag. Readable on the map without opening a card.                                                                                                                                                                                                                                                                                                                                                                                      |
| **Region tabs**                        | 3 equal segmented pills pinned in the sheet `topBar`                                                        | `الأرض والبناء`, `التدريب`, `الجيش` in RTL order, ≥44 px tall. Active tab uses blue fill + cream ink; inactive uses warm paper.                                                                                                                                                                                                                                                                                                                                                  |
| **Zero-scroll trainer**                | horizontal unit portrait strip + selected unit card + compact queue                                         | First unlocked unit is auto-selected; shows role, counters, `[−]/[+]` stepper + quick presets (`٥ / ١٠ / ٢٠ / الأقصى`), cost pips, primary `درّب` CTA, and compact queue strip without scrolling. Reflows into 2 RTL rows (`4+3`) when `n >= 6` so every tile stays `>= 44×44 px` at `360 px`. Shows a direct `ابني ثكنة هنا` CTA card when no barracks stands.                                                                                                                   |
| **Bottom nav bar & advisor**           | WoodTable 4-tab bottom bar + slim paper advisor pill                                                        | Fixed 4-tab bar (`الخريطة`/`العالم`, `جيوشي`, `الأخبار`, `المزيد`) with icons, Arabic labels, and red count badges; slim dismissible/tappable paper advisor pill floating above it showing the single highest-priority next action.                                                                                                                                                                                                                                              |

## Battle look (rules are in `docs/GDD.md`)

**Combat V6 diagonal arena (owner decision, 2026-12-18):** the battle field is drawn on the diagonal, as in Codex's
lab (`art-src/lab/codex/diagonal/`): the red side starts top-left, the teal side bottom-right, and the two lines
meet across the screen's diagonal on a 360–430px portrait phone. The sim field itself is diagonal (each side deploys
from its corner and the field fills the screen, so fighters stay large); this changes distances, charge paths and
flanks, so balance is re-run on the diagonal field. Fighters use the front-3/4
and back-3/4 views from `docs/characters/art-style.md`.

**Combat V6 terrain (owner decision, 2026-12-18):** four arenas (plain, forest, mountain, river) with no props inside the
play area: a clear, low-contrast diagonal centre, dressing on edges and corners only, at least 15% brightness separation
between terrains. Three new components: (1) **terrain chip** (arena thumbnail + two unit icons with modifier arrows) on
the attack card and region card; (2) **modifier arrow** (shape + colour, green up / red down) on affected unit slots on
the formation board, which takes the terrain tint; (3) **replay terrain banner** (2 s at battle start), then a small
arrow above the ring of affected units only, flashing on hits, static under reduced motion. Arena delivery spec is in
`docs/characters/terrain.md`.

**Combat V6 characters (owner decision, 2026-12-18):** the seven fighters use our own AI-drawn chibi style from Codex's
study (`art-src/lab/codex/`) with six fixes, never Tiny Swords soldiers. Proportions, team vs role colours, directions,
animation list and effect language are in `docs/characters/art-style.md`; per-character looks and skill visuals are in
`docs/characters/*.md`. This supersedes the realistic V6 prototype art in `apps/client/public/assets/v6/`.

**Combat V4 approved direction (2026-12-06; not implemented yet):** keep the Tiny Swords diorama and formation board. Hide the navigation grid during combat; interpolate continuous paths and replay independently timed movement, attacks, impacts and healing concurrently. Use elapsed battle time instead of round count for V4 only. Keep legacy replay visuals and controls for old logs.

- **One tile = one squad** of a single type. Up to 8 squads on a 3×5 half-board; extra squads wait in reserve
  (the tray shows them).
- **Counters** (rules in `docs/GDD.md` §7–8): Spearmen beat Swordsmen (and Cavalry in Combat V3), Swordsmen beat Archers, Archers
  beat Spearmen, and Combat V3 Cavalry beat Archers & Catapults; Levy has no counter; Archers target Healers. The roster card shows each unit's "beats" and
  "beaten by" with small unit icons so players learn the triangle without reading rules.
- **7 unit types (5 base from the pack + 2 opt-in drawn/hybrid units):** حشد Levy (Pawn), سيافة Swordsmen (Warrior), رماحة Spearmen (Lancer, on foot),
  رماة Archers (Archer), حكيم Healer (Monk).
  - **Combat V2 siege unit (opt-in seasons):** منجنيق Catapult (drawn machine + Pawn crew, `catapultArt.ts`; no paid Warfare pack).
  - **Combat V3 heavy cavalry (opt-in seasons):** فارس / فرسان Cavalry (drawn chestnut warhorse in `cavalryArt.ts` + pack `Lancer` rider, `2` mounted figures per squad).
- **Depth through position, terrain and information**, not more unit types. The arena is the attacked region's
  terrain.
- Sides face each other left and right because the sprites are side-view. On a portrait phone this fits 3 columns
  per side with a river or gap in the middle.

### Hybrid replay direction (owner approved 2026-12-05)

- Living diorama + Persistent Battle Scars (`MAX_SCARS = 24`) is the default arena composition across all terrains and sim versions (2026-12-06): raised cutaway stage, flowing `T_FOAM` river exit, worn dirt clash-road, flank camps/banners, drifting cloud shadows, wall torches, and capped arrow/scorch/rubble scars. Preserve the exact logged terrain/formation cells.
- Selective cinematic focus on real decisive logged events (breach, rout, heavy attack), with a
  bounded brief close framing and return to the wide overview. Keep the wood/paper HUD and controls
  stable; reduced motion and skip restore wide framing. No fabricated action or altered outcomes.
- Use existing Tiny Swords assets and drawn compatible scenery. The concept image is directional,
  not a literal asset/UI specification; no paid pack or new combat mechanics. Validate in DEV first.

## Motion principles

1. **Motion has a source.** Soldiers walk along roads, smoke rises from a burnt site, clouds drift over fog. No
   decorative motion without a cause in the game.
2. **Results stay after the motion ends.** Every effect leaves a state the player can see later.
3. **UI motion is short.** Sheet slide about 200 ms, ribbon unfurl, button press using the pack's pressed frames.
   Nothing bounces for long.
4. **The battle is the show.** Replays use the pack's run, attack, shoot and heal animations at 1× / 2×, with
   dust and hit effects from `Particle FX`. This is the one place for spectacle.
5. **Respect reduced motion**: idle loops stop and the battle can skip to the result.

## Assets we still need

- Palette-swap shader for 8 extra player colours, plus a second identity cue per player (flag symbol).
- Farm field sprite (drawn in code in the mockup), iron mine, a clearer gold vein.
- Mountains / raised land. The tileset's cliff tiles need work to use.
- Bridge over rivers, and a ford for the arena.
- Arena terrain sets per region type: plain, forest, river, hill, walled (defender).
- One consistent resource icon set matching the final resource list.
- Capital / throne marker on the map.
- Cavalry unit (optional, later). Drawn by us, or Warfare if we ever pay.
- Walls and gates for defended regions and the walled arena. Drawn by us.
- Arabic flavour on top of the pack's style: flags, domes, palms, sandy palette variants.

## Agreed

- Art style: Tiny Swords "small world" diorama, wood and paper UI. No web-page look.
- Art source: the free Tiny Swords pack only. Missing pieces are drawn by us in the same style. No paid packs now.
- The map is one continuous landmass with region borders, not islands.
- Regions show their sites as sprites with ★ richness.
- Two map zooms: close (my land, sites) and far (whole room, flags, politics, fog).
- 12 player colours via palette swap. Names are visible on regions and flags.
- Region card is a bottom sheet with sites, free slots, defence, last event and actions.
- Battles: one tile = one squad, 5 unit types from the pack, the region's terrain shapes the arena, enemy hidden
  except scouted squads, replay with narration and a WhatsApp share button.

## Open questions

- Are the 8 shader colours (green, orange, pink, teal, navy, lime, wine, brown) distinct enough on a real phone?
  Which second cue per player (flag symbol, shape)?
- Is the close zoom still too busy with ~12 kingdoms? Should roads show only near your land?
- Should the battle replay be portrait (as mocked) or rotate to landscape?
- The resource list in the HUD depends on the final economy (wood, food, stone, iron, gold?).
- How the capital looks different from other regions (perks are in `docs/GDD.md` §4).
- Map size per room (regions per player) decides how much the close zoom has to hold.
