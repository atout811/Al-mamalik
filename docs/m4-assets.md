# M4 assets: Tiny Swords

## Mamluk Pixel Art region study (2026-12-12)

The approved `visual-refs/mamluk-pixel.png` is an OpenAI image generation concept from the two original
pixel studies. It is a reference only. The DEV diorama draws original castle, site, palm, worker, boat
and terrain textures in `apps/client/src/diorama/` and reuses the existing Tiny Swords UI kit.
The gallery and season share original procedural soldiers, horse, catapult and riverbank in apps/client/src/gallery/
(soldiers.ts, guard.ts, cart.ts and ground.ts). For comparisons the gallery reuses the diorama palm, existing cavalry and catapult painters,
and Tiny Swords unit sheets and UI under the same pack terms below.

Pack: **Tiny Swords (Free Pack)** by Pixel Frog, https://pixelfrog-assets.itch.io/tiny-swords. Top-down pixel art,
64 px grid, 10 fps animation. Licence: commercial use and edits allowed, no credit needed, **no redistribution**
(keep the repo private). Raw pack: `art-src/Tiny Swords (Free Pack)/Tiny Swords (Free Pack)/` (git-ignored, never commit).
Game copy: `apps/client/public/assets/ts/`, same folder names, 295 files, 2.9 MB. Loader and keys: `apps/client/src/ui/tsAssets.ts`.

Not copied (not needed yet): the paid-pack goblin enemies (not in the free pack), human avatars, other Lancer
directions (Up, Down, diagonals), other Pawn tool/carry variants, the Aseprite sources, `__MACOSX`.

## Units (per colour: Blue, Red, Yellow, Purple, Black)

Frames are square (192 px; Lancer 320 px), laid out in one row. Keys: `unitTexture(faction, unit, anim)`
= `ts:unit:<faction>:<unit>:<anim>`; the animation has the same key.

| Unit    | Animations (frames, loops?)                                                                                      | Game use                          |
| ------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| warrior | idle 8 loop, run 6 loop, attack 4, attack2 4, guard 6 loop                                                       | swordsman and default             |
| archer  | idle 6 loop, run 4 loop, shoot 8 (+ `arrowTexture(f)` 64 px image)                                               | archer                            |
| lancer  | idle 12 loop, run 6 loop, attack 3, guard 6 loop (faces right; the pack's other directions are not copied)       | spearman                          |
| monk    | idle 6 loop, run 4 loop, heal 11, healFx 11 (green swirl, draw over the target)                                  | healer                            |
| pawn    | idle 8, run 6, idleHammer 8, runHammer 6, hammer 3, axe 6, pickaxe 6, runWood 6, runGold 6, runMeat 6 (all loop) | builder, worker (capital, step 4) |

Non-looping animations (attack, shoot, heal) play once; replay them on `animationcomplete`.

## Buildings (per colour)

Single images, origin at the bottom centre. Key: `buildingTexture(faction, name)` = `ts:bld:<faction>:<name>`.
castle 320×256, tower 128×256, barracks 192×256, archery 192×256, monastery 192×320, house1/2/3 128×192.

## Terrain (`loadTsAssets` group `terrain`)

| Keys                                                                                    | What                                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `tilesetTexture(1..5)`                                                                  | 576×384 ground sheets, 9×6 tiles of 64 px; 5 colour variants (1 is green) |
| `T_WATER`, `T_SHADOW`, `T_FOAM`                                                         | flat sea tile, 192 px blob shadow, 16-frame foam ring (animated)          |
| `ts:tree:1..4` (8 frames, animated), `ts:stump:1..4`                                    | trees 192×256 (1–2) and 192×192 (3–4), stumps                             |
| `ts:bush:1..4` (8 frames), `ts:rock:1..4`, `ts:waterrock:1..4` (16 frames)              | decoration                                                                |
| `ts:gold`, `ts:goldstone:1..6`, `ts:goldglow` (6 frames)                                | gold nuggets and the highlight shimmer                                    |
| `ts:sheep:idle`, `:move`, `:graze` (animated), `ts:meat`, `ts:woodpile`, `ts:tool:1..4` | food and wood icons, sheep                                                |
| `ts:cloud:1..8`                                                                         | 576×256 cloud images (fog of war, step 2)                                 |

## Particle FX (group `fx`)

`fxKey(name)`: dust1 (8 f), dust2 (10), explosion1 (8), explosion2 (10), splash (9) play once; fire1 (8), fire2 (10), fire3 (12) loop.
Frames are 64 px (dust, fire) or 192 px (explosion, splash).

## UI (group `ui`)

Source sheets are 3×3 grids with 64 px gaps. `ui/kit/theme.ts` holds the opaque cut rectangle of every piece
(`PATCHES`) and `prepareKit(scene)` cuts them into frames.

| Key / file                                             | Used for                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| paper, paper2 (RegularPaper, SpecialPaper)             | parchment panel (paper2 is slate with gold corners: use light text)                                              |
| banner (Banners/Banner), table (WoodTable)             | scroll and wooden table panels                                                                                   |
| BigRibbons rows blue, red, yellow, purple, black       | banner titles (`ribbonBlue` … `ribbonBlack`)                                                                     |
| BigBlue/BigRed button, regular and pressed             | main buttons (nine-patch)                                                                                        |
| SmallBlue/Red Square/Round button, regular and pressed | 64 px icon buttons (drawn at 0.5 scale)                                                                          |
| BigBar_Base, BigBar_Fill (+ Small)                     | progress bar                                                                                                     |
| Icon_01–12                                             | `ICON`: 1 hammer, 2 wood, 3 gold, 4 meat, 5 sword, 6 shield, 7 play, 8 back, 9 close, 10 gear, 11 info, 12 music |
| Swords, Cursor_01/02, SmallBar_*, store-page banners   | loaded or copied, not used by the kit yet                                                                        |

The resource icons the game needs (food, stone, iron, horses) are not in the pack. Food = meat (4), wood = 2,
gold = 3; stone, iron and horses need a pick in step 3 (the pack has the pickaxe/gold stones in Terrain).

## Faction colours

`factionForKingdom(index)`: kingdom 0 blue, 1 red, 2 yellow, 3 purple, then it repeats (index % 4). No owner = **black**
(neutral bandits). With more than four kingdoms colours repeat, so always show the owner's name too.

## Sound (CC0)

Sources are in `art-src/` (git-ignored). Copied to `apps/client/public/assets/sfx/` (20 Ogg files): `SFX` / `sfxKey` /
`loadSfx(scene)` in `ui/tsAssets.ts` (key `sfx:<name>`). **Kenney** CC0 packs (kenney.nl): interface-sounds (tap = click_001, confirm =
confirmation_001, error = error_001, back = back_001, open = open_001, close = close_001), rpg-audio (page = bookFlip1, coin = handleCoins,
buildDone = metalLatch, step = footstep00, draw = drawKnife1, slash = knifeSlice), impact-sounds (buildStart = impactWood_medium_000, hit =
impactMetal_heavy_000, hitHeavy = impactPlate_heavy_000), music-jingles (win = jingles_STEEL00, lose = jingles_HIT00).
Step 7 adds three RPG Audio cues for training (`metalClick.ogg`), march out (`footstep04.ogg`), and arrival
(`cloth4.ogg`). Step 7 plays the Ogg cues through the shared Web Audio output. Effects load when first used.

Music is from RandomMind's Medieval series under CC0. The client copies the two smallest supplied originals to
`apps/client/public/assets/music/` because ffmpeg is unavailable. The relevant MP3 starts loading on the first
tap with music enabled. Victory and defeat use short Kenney jingles.

| File                                                                         |    Size | Use                                 |
| ---------------------------------------------------------------------------- | ------: | ----------------------------------- |
| [Loop_Market_Day_0.mp3](https://opengameart.org/content/medieval-market-day) | 2.60 MB | Map, capital and other game screens |
| [battle_8.mp3](https://opengameart.org/content/medieval-battle)              | 3.16 MB | Battle replay                       |

## Season capital (2026-12-15)

- [capital-b.png](../apps/client/src/season/capital-b.png) is an original 110×110 sprite. Local ComfyUI FLUX.2 klein 4B with a project-generated 57° blockout, seed 744, followed by pixel cleanup, palette and contact shadow passes. [Angle B](visual-refs/building-angle-b.png) is the preceding perspective reference.

- Season house, barracks, fort, watchtower and storehouse PNGs in apps/client/src/season are original project art. Local FLUX.2 klein with project-generated perspective guides (seed 814 for house, watchtower and fort, 815 for barracks and storehouse), followed by a custom 40×40 palette pass and hand-coded pixel details.

- Season animated map environment sheets in `apps/client/src/season/` (`palm1.png`, `palm2.png`, `site-farmland.png`, `site-forest.png`, `site-quarry.png`, `site-iron_mine.png`, `site-gold_vein.png`, `site-pasture.png`) are original project art: 40×40 × 48-frame (12fps) pixel spritesheets matching the season building palette, dark `#25233a` stepped outlines, and 3-step lower-right contact shadows. Map trees continue using Tiny Swords `ts:tree:1`–`4`.

- 2026-12-18/19. The seven Combat V6 fighter atlases in `apps/client/public/assets/v6/characters/` (`sanad`, `haddam`, `sakhr`, `barq`, `watar`, `shoela`, `balsam`: `.webp` + `.json`) are original project art made by Codex with OpenAI image generation from our own study and the approved Barq reference, separated and aligned locally (art style approved by Hesham 2026-12-18). The 2048 px masters stay in Codex's `../Al-Mamalik-barq` lab; the game ships 1024 px WebP copies (ffmpeg area scale, quality 88) with halved frame coordinates. No third-party soldiers. The red team is a runtime recolour of the teal pixels.
- 2026-12-20. `rig.webp` + `rig.json` in the same folder hold the body and two legs of six fighters (all but Barq), cut from the same masters' `front_idle_0` and `back_idle_0` drawings by `apps/client/scripts/build-rig.py`. No new generated art.

- 2026-12-20. The Hex lab embeds `lab/cell-combat/rig.webp` and `rig.json` copied from the local V6 footwork tree. Its body and boot cutouts originate from our own V6 idle drawings above via `apps/client/scripts/build-rig.py` in that tree. The lab uses Sanad, Sakhr and Watar parts and the original Barq atlas.

## Painted replacements (2026-12-20)

Made locally with ComfyUI FLUX.2 klein 4B (4 steps) by the scripts in `tools/art/`, using our own approved capital
(`apps/client/src/season/capital-b.png`) as the style reference. Tiny Swords files are only measured (frame size,
opaque box, pixel area) so replacements sit on the same feet line; they are never fed to the model. Raw
generations go to `art-src/premium/raw/` (git-ignored); the picked seed of each piece is in the build scripts.

| Output | Script (jobs) | Replaces |
| --- | --- | --- |
| `public/assets/painted/Terrain/**` | `build_map.py` (`jobs/map.json`, `sky.json`, `edits.json`) | trees 1–4, bushes 1–4, rocks 1–4, water rocks, gold stones 1–6 + shimmer, sheep idle/move/graze, tools 1 and 4, clouds 1/2/3/5, coast foam |
| `public/assets/painted/Units/<Colour> Units/Pawn/*` | `build_units.py` (`edits.json`) | map worker idle, run, hammer in 5 colours (tunic hue-shifted) |
| `public/assets/ui/painted/*.png` | `build_ui.py` (procedural, no model) | paper, special paper, banner, wood table, big buttons, ribbons, bar, round buttons |
| `public/assets/ui/painted/icons/*` | `build_icons.py` (`jobs/icons.json`) | icons 1–10, stone/iron/horse resource icons, 4 bottom-bar tabs |
| `public/assets/arena/<terrain>.webp` | `build_arena.py` (`jobs/arena.json`, `arena-clean.json`) | flat battle ground (plain, forest, mountain, river) |
| `src/season/painted-site-*.png`, `painted-palm1/2.png` | `build_sites.py` (`jobs/sites.json`) | the 2026-12-15 pixel resource-site and date-palm sheets (same 12×96px layout, opaque mass and feet line) |
| `src/season/landmark-castle.png`, `landmark-tower.png` (2026-12-22) | `build_landmarks.py` (`jobs/landmarks.json`) | nothing: new castle and tower of landmark seasons |

The loader swaps a pack path for its painted copy through `apps/client/src/ui/paintedFiles.ts` (regenerate with
`tools/art/painted-files.cjs`). Still Tiny Swords on screen: none found in the map, card, nav or battle screens;
unused pack files stay in `public/assets/ts/`. The river (`season/mapRivers.ts`) is painted in code with smooth colour ramps, vector reeds, rocks, fields and bridge (2026-12-21). The old pixel site and palm sheets (`src/season/site-*.png`, `palm1/2.png`) are no longer loaded anywhere (map and loading screen use the painted ones).

## 2026-12-25 · Scorpion trial (`?beast=1`)

`public/assets/beast/*.webp`: body, cracked body, two claws, tail plate, stinger, small scorpion and arena, made with Codex GPT image
and cut out by `tools/art/build_beast.py`, which also joins `pose.webp` and `pose_rage.webp`. Used only on the trial page. `storm.webp`, the sandstorm over the castle, was made
the same way and cut out by `tools/art/build_storm.py`.

`public/assets/ui/painted/battle/*.webp`: ability niche, clock plate, health bar, close button, field frame, cedar panel and seven
ability icons (`skills/`), made with Codex GPT image on 2026-12-25 with our own frame and icons as references, and cut out by
`tools/art/build_battle_ui.py`. Used only by battles led by hand (`replayV6/liveHud.ts`).

## 2026-12-23 · Mobile crown

`apps/client/public/crown-*.png` and `crown-splash.webp` were generated with OpenAI ImageGen from the project's approved crown concept and exported with FFmpeg. No external art pack. The splash replaces the island and palms in the loading scene.

## 2026-12-23 · Buff and trap icons

`apps/client/public/assets/ui/painted/buffs/*.png` (horn, mirror, storm, chain, fire, pit, stakes, drum, guard, banner; 192x192) were generated by
Codex with OpenAI image generation on the owner's request and cut out with FFmpeg. No external art pack. `ambush` (prototype, trial page only) was made the same way. Raw masters stay in
`art-src/buffs/` (git-ignored). The attack sheet, the defence board and the replay load them.
- **Order and plan icons (2026-12-23, trial board only):** `ui/painted/orders/*.png` (19 icons, 112 px), one sheet made with GPT image generation through Codex in the style of the ambush icon, cut and keyed here. `right.png` is `left.png` mirrored. Used by `orderIcons.ts`.

## 2026-12-23 · Battle effects

`apps/client/public/assets/v6/battle-fx.webp` (2048x1344: flames, dust, traps, arrows, fire pots, blows) comes from two sheets
generated by Codex with OpenAI image generation on the owner's request. No external art pack. Raw sheets and prompts stay in
`art-src/battle-fx/` (git-ignored); `tools/art/build_battle_fx.py` cuts them, turns the sand pit and recolours the attacker's
arrows. `apps/client/src/replayV6/ranksFx.ts` draws them.

## 2026-12-23 · Quieter music files

`music/market-soft.mp3` and `battle-soft.mp3` replace the two originals in the client: the same tracks at 0.22 and 0.137 of their
loudness (FFmpeg `volume`, `libmp3lame -q:a 4`), about 1.2 MB each. iPhones ignore an audio element's volume, so the files carry it.

## 2026-12-23 · Battle effect sounds

18 Ogg files in `apps/client/public/assets/sfx/` (`arrows` to `clash` at the end of `SFX`, 209 KB) are built by
`tools/audio/build_battle_sfx.py` from Kenney CC0 recordings (impact-sounds, rpg-audio) layered with generated sound: fire, blast,
wind, bow, horn and chime have no recording behind them. No other source. `apps/client/src/replayV6/ranksSound.ts` times them.

## 2026-12-24 · Diwan tab icon

`apps/client/public/assets/ui/painted/icons/nav-diwan.png` (96 px, a crown on a cushion) was made by Codex with OpenAI image
generation in the style of `nav-armies.png` and `nav-news.png`, then trimmed and scaled. No external art pack.

## 2026-12-30 · Royal garden (bridge river map)

`apps/client/src/season/garden.webp` (22 pieces) and `landmark-tower-garden.webp`: made with Codex GPT image, own art, packed by
`tools/art/build_garden.py`. Raw sheets and prompts: `art-src/premium/raw-garden/` (git-ignored). On `feat/v2-bridge-river`, not merged.
