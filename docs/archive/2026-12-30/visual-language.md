# Visual language: "الدنيا الصغيرة" (Small World)

> **Binding.** Every screen, sprite and motion in the game follows this file. If a screen needs something that
> isn't here, add it to this file first (with the user's OK), then build it. Game rules live in `docs/GDD.md`.
> Agreed with the user on 2026-12-01. The discussion behind it is in `docs/archive/design-v2/`.

## Shared identity across agents (2026-12-12)

Hesham wants a single visual identity across the entire game. This guide is the reference for both workstreams.
The visual refresh owns the world, non-combat UI and reusable art for soldiers, terrain and maps, including
motion for later use in combat. The combat agent owns map assembly in planning and battles, formation, battle,
replay and result screens, including their layouts and interaction. Shared styling applies to both.

- **World and identity.** Use the painted **Arabian Dawn** diorama style below (approved 2026-12-20; supersedes Tiny Swords and pixel-only art).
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

### Arabian Dawn — Painterly Diorama (approved 2026-12-20; supersedes Tiny Swords & pixel-only rules)

One cohesive painted **Arabian Dawn** style everywhere across the map, buildings, UI chrome, battle arenas, and
characters (see `docs/decisions.md` 2026-12-20). Every on-screen Tiny Swords piece is replaced with painted art at
matching frame sizes (trees, bushes, rocks, gold, clouds, coast foam, map workers, UI sheets, icons).

- **Mobile identity (approved 2026-12-23):** تاج الممالك. The icon is a letter-free gold crown with a turquoise diamond on burgundy. The loading illustration shows the same crown on the council map at dawn, with the Arabic title on a red ribbon above and live status below.
- **Style anchor:** warm `#3a2210` ink outline, light from upper left with short grounded lower-right shadows,
  carved cedar, brass filigree, gilded parchment, enamel gems, limestone domes, arched gates, and restrained gold trim.
  Use the [approved capital](../apps/client/src/season/capital-b.png) and **angle B** roof/wall perspective
  ([reference](visual-refs/building-angle-b.png), approved 2026-12-15) as the architectural and shading anchor.
- **World & map ground:** one continuous landmass using seamless repeating painted biome tiles (plains, lush, forest,
  desert, mountain), smooth painterly river valleys with bridges/fords, quiet ground between interactive sites, and
  living animated palms & resource sites. Kingdoms are told apart by coloured borders, castles, and flags in their
  owner's colour. Things happen on the map where you can see them: soldiers walk along roads, burnt sites smoke,
  unknown land sits under clouds.
- **UI frames:** fully painted 9-slice cedar/brass/parchment frames (never smoothed copies of old pixel UI).
- **Characters & combat:** the seven battle fighters use our chibi painted style (`docs/characters/art-style.md`),
  never Tiny Swords soldiers. Each battle terrain has its own painted arena; the hex grid is clear on the formation
  board and faint during replay.

**Layout reference frames** (early v2 layout mockups — keep layout/readability principles, apply Arabian Dawn art & Hex combat):

- Live page: <https://claude.ai/artifact/HpD2aLGR6uAXawLkXKiwJu> (private to the user)
- Snapshot: [`visual-refs/small-world-v2.png`](visual-refs/small-world-v2.png)

| Frame           | What it shows                                                                                                                                                                                                                                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map, close zoom | Your land at about 1.35×. Each owned region is tinted in its owner's colour (yours slightly stronger) and each kingdom has a thick outer border, with faint lines between its own regions; neutral land is untinted. Sites are drawn inside regions (trees = forest, rocks = quarry, field = farm, iron mine, gold vein); ★ richness and building level discs show only at the closest zoom or on the picked region (building size still shows level). Roads between regions are the graph. Your army walks a road with a timer chip; an enemy army comes with a red warning chip. |
| Map, far zoom   | The whole room: up to 12 kingdoms with a flag and name chip at each capital, the number of regions shown as small flags, alliance / war / broken-treaty lines between capitals, and fog with clouds over land not seen yet.                                                                                                                    |
| Region card     | Bottom sheet over the dimmed map: ribbon title in the owner's colour, the sites with stars, building and output, free slots, defence summary, the last event ("كريم هجم امبارح…"), and actions.                                                                                                                                                |
| Battle setup    | Diagonal painted arena matching the region's terrain with a clear `7×4` hex deploy grid on your half, up to 12 single fighters, 6-slot reserve strip, terrain modifier chip, and relic/trap loadout.                                                                                                                                           |
| Battle replay   | Same painted diagonal arena with faint hex grid. 12v12 single fighters clash with active skills, terrain banners, relic/trap effects, strength bars, playback speed (`1×` / `2×`), reason card, and "ابعتها للجروب".                                                                                                                             |
| Unit roster     | The 7 battle characters (`سند، صخر، وتر، برق، هدّام، شعلة، بلسم`) with roles, counters, and kingdom upgrade levels (`1 → 4`).                                                                                                                                                                                                                |

## Art source (updated 2026-12-20)

- **Current source:** painted **Arabian Dawn** assets produced via our project art pipeline (`tools/art/`, logged in
  `docs/m4-assets.md`) using the approved capital as style reference. No paid asset packs unless the user decides otherwise.
- **History:** we originally started from Pixel Frog's free Tiny Swords pack (2026-12-01) and a Mamluk pixel hybrid
  (2026-12-12 / 2026-12-15). On 2026-12-20 the owner superseded both with the single painted Arabian Dawn style
  everywhere. Any remaining Tiny Swords files are legacy fallbacks being phased out, not a style target for new work.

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

**Player colours (20, owner-approved 2026-12-22):** blue `#0067c3`, red `#d8362e`, yellow `#ffe24b`, purple `#7b3398`,
green `#00892d`, orange `#ff9039`, pink `#ff94ea`, turquoise `#00acbe`, navy `#0e1379`, mint `#7fde79`, wine `#5f002b`,
brown `#784b00`; from the 13th player: white `#fffcf5`, sky `#41f1ff`, olive `#a28800`, dark green `#004400`, magenta
`#d12a92`, lavender `#938cff`, black `#0e1419`, dusty rose `#ccb8b2`. Colours 13 to 20 reuse the first 8 symbols with
the ink inverted. The pack's black sprites are kept for bandits. Every player's colour is made by a
**palette swap** of the blue sprite, so buildings and soldiers match the flag. A player's colour is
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
| **Sheet**                              | Banner 9-slice (parchment in the carved brass frame with turquoise corners)                                                                   | Slides up from the bottom over the dimmed world. Region card, army, treaty, journal.                                                                                                                                                                                                                                                                                                                                                                                             |
| **Title ribbon**                       | BigRibbons 3-slice, row = owner colour                                                                      | Sheet and arena titles. Neutral uses the black row.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Nameplate**                          | BigRibbons, small                                                                                           | Under each region on the map: the region name only (outlined text, owner-colour dot), shown at the closest zoom and fading out when zoomed out; the picked region always keeps its name. Owner and politics are shown by territory colour and the far-zoom chips, never per region.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Card row**                           | paper tint rounded rect                                                                                     | Icon or sprite on the start side, name, stars, state, output on the end side. Empty or actionable rows use a warm highlight.                                                                                                                                                                                                                                                                                                                                                     |
| **Button**                             | BigBlueButton / BigRedButton 9-slice                                                                        | Blue = normal action. Red = war or irreversible (march, attack, break treaty). A destructive action beside a main button (demolish) starts as an ink outline with red text and turns red only for the second, confirming tap.                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Round button**                       | SmallBlueRoundButton                                                                                        | Nav and replay controls.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Message bubble** | paper card row, narrow (up to 82% of the sheet) | Private messages. Mine on the right with a warm fill and thick ink border, the other player's on the left with a thin one. 16 px text, 12 px Cairo time under it. The field and its blue button stay pinned under the scroll. |
| **Chip**                               | paper pill with ink border                                                                                  | Timers, terrain tags, legend, hints. Danger chip is solid red with white text.                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Map marker: army**                   | 3–4 soldier sprites on the road + timer chip                                                                | Own army: paper chip with owner-colour text. Enemy coming: red ⚠ chip.                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Map marker: site**                   | terrain sprites inside the region + ★ under them                                                            | Forest, quarry, pasture, farm, gold vein, iron mine.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Kingdom flag**                       | pole + pennant in player colour + name chip                                                                 | Far zoom only. Your own capital gets a white ring and "إنت".                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Politics line**                      | dashed line between capitals + label chip                                                                   | Alliance gold, war red, broken treaty grey with ✗.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Fog**                                | dark gradient + drifting clouds (pack)                                                                      | Unknown land. Known but distant land stays visible.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Battle fighter**                     | 1 chibi character sprite + hollow team-colour ground ring + energy bar                                      | 12v12 single fighters on the `7×10` diagonal hex arena (`docs/characters/`).                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Hex formation cell**                 | 3/4-projected hex outline; gold highlight = valid snap drop target                                          | Clear on the `7×4` formation board; faint on the battle replay arena.                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Reserve socket & fighter token**     | recessed gilded reserve socket + character token with level pips                                            | Holds up to 6 reserve fighters in the formation editor; drag to/from hex cells.                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Terrain chip & modifier arrow**      | arena thumbnail + affected unit icons + green ↑ / red ↓ arrows                                              | Shown on region/attack cards and formation cells; replay shows a 2 s terrain banner then small arrows on affected fighters.                                                                                                                                                                                                                                                                                                                                                     |
| **Strength bar**                       | rounded bar in player colour on dark wood                                                                   | Battle header.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Ring menu**                          | 2–4 SmallBlueRoundButtons around a world object                                                             | Tap an army on the map: camera eases in, the ring opens around it. Icon + 12 px label under each. Construction and upgrades use the region sheet only.                                                                                                                                                                                                                                                                                                                    |
| **Build marker**                       | dashed paper circle + hammer icon on the ground                                                             | Empty slot in an own region. No direct construction menu on tap; select the region and build via its sheet.                                                                                                                                                                                                                                                                                                                                                                                |
| **Cost pips**                          | resource pack icons + digits on the action button                                                           | Missing resource: red digits and a short shake on tap. Paid: the icons fly from the HUD to the building.                                                                                                                                                                                                                                                                                                                                                                         |
| **Work dock**                          | row of round portraits above the bottom nav                                                                 | One per running build/training: building or unit sprite, progress ring, timer. Done = gold "✓" bounce; tap flies to it. From two done, a gold double-check button `شيلهم` stands first in the row and clears every done one.                                                                                                                                                                                                                                                                                                                                                          |
| **Army banner**                        | pole + pennant in owner colour + count chip                                                                 | Over a standing army on the map (3 soldiers under it). State icon: idle, moving, fighting, returning. Tap = ring menu.                                                                                                                                                                                                                                                                                                                                                           |
| **Level look**                         | building sprite scale/variant per level                                                                     | Level 1 small, 2 bigger, 3 biggest with a flag. Readable on the map without opening a card.                                                                                                                                                                                                                                                                                                                                                                                      |
| **Region tabs**                        | 3 equal segmented pills pinned in the sheet `topBar`                                                        | `الأرض والبناء`, `التدريب`, `الجيش` in RTL order, ≥44 px tall. Active tab uses blue fill + cream ink; inactive uses warm paper.                                                                                                                                                                                                                                                                                                                                                  |
| **Zero-scroll trainer**                | horizontal unit portrait strip + selected unit card + compact queue                                         | First unlocked unit is auto-selected; shows role, counters, `[−]/[+]` stepper + quick presets (`٥ / ١٠ / ٢٠ / الأقصى`), cost pips, primary `درّب` CTA, and compact queue strip without scrolling. Reflows into 2 RTL rows (`4+3`) when `n >= 6` so every tile stays `>= 44×44 px` at `360 px`. Shows a direct `ابني ثكنة هنا` CTA card when no barracks stands.                                                                                                                   |
| **Bottom nav bar & advisor** | WoodTable 5-tab bottom bar + slim paper advisor pill | Fixed 5-tab bar (`الخريطة`, `جيوشي`, `الديوان`, `الأخبار`, `المزيد`, ≥72×64 px; owner decision 2026-12-24) with icons, Arabic labels, and red count badges; slim dismissible/tappable paper advisor pill floating above it showing the single highest-priority next action. |
| **Map buttons & season chip** | dark wood disc with gold rim, painted icon, paper name tag; small paper chip | Drawn in the map scene at the lower right, 54 px: `ابني` (only while a builder is free and something can be paid for, badge = free builders) above `العالم`/`مملكتي`. Rank and time left in a chip at the top left. No other buttons are added to fill empty map. |

## Royal garden map (approved 2026-12-30, next season's bridge river map only)

- **Ground:** a bright, sunny green; terrain colours melt into each other over a wide band.
- **Pieces:** groves, orange orchards, cypress, golden rocks, flowers and hedges stand on the ground with a soft shadow. They never cover
  a road, a site, a building or its name. Land nobody has seen shows none.
- **Middle:** the castle on an island in a small lake with six pale bridges. Rose blossom and one old place (arches, gate, aqueduct,
  fountain) on four banks only, so each side has a mark.
- **Towers:** tall, lit, on a stone terrace; the pennant takes the holder's colour. No rings on the ground.

## Next-season battle preparation (approved 2026-12-28, pending implementation)

Open on the battlefield with the current army, preset and saved plans. A ready plan can proceed directly.
Tap a squad for «هتعمل إيه؟», «هتتحرك إمتى؟» and «هتستهدف مين؟». Show active orders, movement and
protection on the board with arrows and markers. Keep enemy plans private.

Defenders select and drag a trap on that board. Show its area, cost, trigger and when it can be wasted.
Allow repositioning. Attackers see their preparations and ambush when available. Separate the free
«جرّب» preview from «احفظ الدفاع» and «أرسل الجيش». Show the relevant costs, troops, equipment and
arrival time before confirmation. See GDD §8 and UX-01 in [الممالك Version 2](al-mamalik-version-2.md).

## Battle look (Hex combat — rules are in `docs/GDD.md` §8)

All legacy squad/continuous combat visuals (`V1`–`V5` and `V6x`) have been removed. The battle system uses a single
**`7×10` diagonal hex arena** (`sim_version: 11/12`) with **12v12 single fighters**:

- **Diagonal hex arena (owner decision, 2026-12-18):** the battle field is diagonal on a 360–430px portrait phone —
  red deploys top-left, teal deploys bottom-right, and the two lines meet across the diagonal so both sides show
  front/back three-quarter views and fighters stay large. Each side deploys on a `7×4` hex grid (3/4 projected); the
  hex grid is clear on the formation board and faint in the replay.
- **Battle terrain (owner decision, 2026-12-18 & 2026-12-20):** four painted arenas (`plain`, `forest`, `mountain`,
  `river`) with no props inside the play area — clear, low-contrast diagonal centre, dressing on edges/corners only,
  at least 15% brightness separation between terrains. Three UI components: (1) **terrain chip** (arena thumbnail +
  two unit icons with modifier arrows) on attack and region cards; (2) **modifier arrow** (green ↑ / red ↓) on affected
  cells on the formation board; (3) **replay terrain banner** (2 s at battle start), then a small arrow above affected
  fighters only, static under reduced motion. Spec: `docs/characters/terrain.md`.
- **Battle characters (owner decision, 2026-12-18):** the 7 fighters (`سند، هدام، صخر، برق، وتر، شعلة، بلسم`) use our
  painted chibi style (`docs/characters/art-style.md` and `docs/characters/*.md`), never Tiny Swords soldiers. Hollow
  team-colour ground rings, visible skill casts, and relic/trap indicators keep counters readable without hidden math.

**Tactical Ranks battle look (owner decision, 2026-12-23).** Used for `sim_version: 13/14/15`:

- **One painted figure per soldier**, up to 100 a side, own cloth teal and enemy cloth red with a team ring at the feet;
  the fallen stay on the ground for a while. Soldier art is the set approved on 2026-12-22.
- **The camera follows the fight** and zooms in; a tap shows the whole field. Volleys, pots, shield walls, breaches and
  the pot burst are drawn where they happen, each with a short Arabic pill.
- **Counters are written, not hidden:** "بيغلب / بيخسر قدام" on the formation board and the training card.

**New-player guide (owner-approved 2026-12-21).** Sanad (the shieldbearer art) speaks in one or two lines on light
paper with a gold rim: a bubble above the bottom nav on the map, and a strip pinned on top of an open sheet.

- **Spotlight:** everything except the wanted control is dimmed with ink (about 0.4 on the map, 0.5 in sheets), and
  the control or land gets a gold ring. It is only a picture: every other control still works.
- **Pointing hand:** one drawn cream hand with a teal cuff. It taps gently and then rests; on the training board it
  drags along the wanted path. With reduced motion it stands still.
- **Rules:** one control at a time, never two hands, a skip button always in view, and no second bubble while another
  sheet is open. Code: `ui/kit/guideSpot.ts`, `guide/guidePanels.ts`.
- **Tips (owner-approved 2026-12-24):** the same bubble without progress dots, with «فهمت» in place of the skip button; at
  most one a visit. On the defence board Sanad's line sits over the field and the ring marks one control.

## Motion principles

1. **Motion has a source.** Soldiers walk along roads, smoke rises from a burnt site, clouds drift over fog. No
   decorative motion without a cause in the game.
2. **Results stay after the motion ends.** Every effect leaves a state the player can see later.
3. **UI motion is short.** Sheet slide about 200 ms, ribbon unfurl, button press using the pack's pressed frames.
   Nothing bounces for long.
4. **The battle is the show.** Replays use our chibi character run, wind-up, strike, skill, and recoil animations at
   `1×` / `2×` with clear impact/skill VFX. This is the one place for spectacle.
5. **Respect reduced motion**: idle loops stop and the battle can skip to the result.

## Assets we still need

- Palette-swap shader for the player colours, plus a second identity cue per player (flag symbol).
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

- Art style: painted **Arabian Dawn** diorama (2026-12-20), carved cedar/brass/parchment UI. No web-page look.
- Art source: project-generated painted assets (`tools/art/`, `docs/m4-assets.md`), replacing on-screen Tiny Swords art. No paid packs now.
- The map is one continuous landmass with region borders. From 10 players up it is islands joined by bridges
  (owner decision 2026-12-22, `docs/decisions.md`; in real rooms since 2026-12-23).
- Regions show their sites as animated painted sprites with ★ richness.
- Two map zooms: close (my land, sites) and far (whole room, flags, politics, fog).
- 20 player colours via palette swap. Names are visible on regions and flags.
- Region card is a bottom sheet with sites, free slots, defence, last event and actions.
- Battles: 12v12 single chibi fighters on a `7×10` diagonal hex arena (`sim_version: 11/12`), 7 characters, region's
  terrain sets the painted arena and symmetric unit modifiers, replay with reason card and a WhatsApp share button.

## Open questions

- Are the 8 shader colours (green, orange, pink, teal, navy, lime, wine, brown) distinct enough on a real phone?
  Which second cue per player (flag symbol, shape)?
- Is the close zoom still too busy with ~12 kingdoms? Should roads show only near your land?
- Should the battle replay be portrait (as mocked) or rotate to landscape?
- The resource list in the HUD depends on the final economy (wood, food, stone, iron, gold?).
- How the capital looks different from other regions (perks are in `docs/GDD.md` §4).
- Map size per room (regions per player) decides how much the close zoom has to hold.
