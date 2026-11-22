# Art credits

Every file the game ships, with its source and licence. Add a row whenever an asset is added.

## Images

All images below were drawn by hand as SVG for Al-Mamalik (step 5b). They are original work,
released as **CC0 1.0** (public domain), so they can be reused freely.

| Files                                                                                                                                        | What                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `ui/food.svg`, `ui/wood.svg`, `ui/stone.svg`, `ui/iron.svg`, `ui/gold.svg`, `ui/horses.svg`                                                  | Resource icons                                              |
| `ui/kingdom.svg`, `ui/map.svg`, `ui/bell.svg`, `ui/profile.svg`, `ui/sound-on.svg`, `ui/sound-off.svg`                                       | Bottom navigation and sound toggle                          |
| `ui/house.svg`, `ui/storehouse.svg`, `ui/sword.svg`, `ui/star.svg`                                                                           | Building and ornament icons                                 |
| `ui/frame.svg`                                                                                                                               | Gold panel border with eight-pointed stars (`border-image`) |
| `ui/pattern.svg`                                                                                                                             | Geometric background tile                                   |
| `ui/grain.svg`                                                                                                                               | Paper grain (SVG noise filter)                              |
| `map/castle.svg`, `map/citadel.svg`, `map/tent.svg`, `map/palm.svg`, `map/ruins.svg`, `map/mine.svg`, `map/compass.svg`, `map/cartouche.svg` | World map sprites                                           |

Drawn in code at runtime (no files): the parchment texture, coastline, animated sea and river water,
mountains, fields, grass, region borders, roads and owner banners on the world map.

## Fonts

Loaded from Google Fonts at runtime (not stored in the repo). Both are under the
**SIL Open Font License 1.1**.

| Font       | Designer                                         | Used for            |
| ---------- | ------------------------------------------------ | ------------------- |
| Aref Ruqaa | Abdullah Aref, Khaled Hosny                      | Headings, map names |
| Cairo      | Mohamed Gaber, Accademia di Belle Arti di Urbino | Body text, numbers  |

## Sounds

Sound files in `sfx/`: Kenney interface-sounds, rpg-audio, impact-sounds and music-jingles, CC0 (https://kenney.nl). Pick list: `docs/m4-assets.md`.

Music in `music/` is by **RandomMind** and released under CC0.

| File                    | OpenGameArt source                                                         |
| ----------------------- | -------------------------------------------------------------------------- |
| `Loop_Market_Day_0.mp3` | [Medieval Market Day](https://opengameart.org/content/medieval-market-day) |
| `battle_8.mp3`          | [Medieval Battle](https://opengameart.org/content/medieval-battle)         |

## Third-party packs

**Tiny Swords (Free Pack)** by Pixel Frog, https://pixelfrog-assets.itch.io/tiny-swords. Commercial use and edits
allowed, no credit required, **no redistribution**: keep this repo private. Only the files the game loads are
copied, with the pack's folder names, to `ts/`. Full list: `docs/m4-assets.md`.

| Folder                                           | What                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `ts/Units/<Colour> Units/`                       | Warrior, Archer, Lancer, Monk, Pawn sheets in blue, red, yellow, purple, black  |
| `ts/Buildings/<Colour> Buildings/`               | Castle, Tower, Barracks, Archery, Monastery, House 1–3 in five colours          |
| `ts/Terrain/`                                    | Tilesets, water, foam, shadow, trees, bushes, rocks, gold, sheep, clouds, tools |
| `ts/Particle FX/`                                | Dust, explosions, fire, water splash                                            |
| `ts/UI Elements/UI Elements/`                    | Papers, banners, ribbons, bars, buttons, icons, cursors, swords, wood table     |
| `ts/UI Elements/UI Banners from the store page/` | Store-page banner, slots and ribbons                                            |

Packs from Kenney.nl or OpenGameArt go below when added, each with its URL and licence (CC0 first).

## Original capital art

| Files                                              | Source and use                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `capital/buildings.webp`, `capital/buildings.json` | Generated for Al-Mamalik with built-in ImageGen. Keep, homes, storage, production and barracks sprites. |
| `capital/props.webp`, `capital/props.json`         | Generated for Al-Mamalik with built-in ImageGen. Auxiliary buildings, palms and fountain.               |

The prompts and capture notes are in [Capital and the first visit](../../../../docs/capital-first-visit.md).
