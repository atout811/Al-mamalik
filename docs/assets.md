# Art and sound sources

Everything in the game is our own work or free to use. Raw files stay in `art-src/` (not in git). When you add a file, add its source here.

## Art: ours

All art in the game today was made for it, in two ways. If we use or adapt a ready pack, write its source and licence here.

- **Local model:** ComfyUI with FLUX.2 klein 4B, using our approved capital as the style reference. Prompts are in `tools/art/jobs/`.
- **Codex image generation** (OpenAI), from our own references, then cut out by scripts.

| Files | Built by |
| --- | --- |
| `assets/painted/Terrain`, `painted/Units`, map ground | `build_map.py`, `build_units.py` |
| `assets/painted/fx` (fire, dust, shadow, sea) | `build_map_fx.py`, cut from our battle effects |
| `assets/ui/painted` frames, buttons, icons | `build_ui.py`, `build_icons.py`, `build_sheet_frame.py` |
| `ui/painted/battle`, `beast/`, sandstorm | Codex, then `build_battle_ui.py`, `build_beast.py`, `build_storm.py` |
| `beast/dome`, `beast/reaper`, `beast/net` | Codex from approved concepts, parts cut out and packed as WebP (quality 86) by hand |
| `beast/rukh` | Codex from approved concept, parts cut out and packed as WebP (quality 86) by hand; `pose.webp` posed from those parts |
| `ui/painted/icons/power-*.png`, `skill-*.png` | Codex, then `build_powers.py` |
| `ui/painted/buffs`, `ui/painted/orders`, `icons/nav-diwan.png` | Codex, cut out with FFmpeg |
| `assets/arena` | `build_arena.py` |
| `assets/v6/soldiers`, soldier cards | `build_soldiers.py`, `build_soldier_cards.py` |
| `assets/v6/characters` | Codex; walking parts by `apps/client/scripts/build-rig.py` |
| `assets/v6/battle-fx.webp` | Codex, then `build_battle_fx.py` |
| `src/season/` sites, palms, castle, tower | `build_sites.py`, `build_landmarks.py` |
| `src/season/` capital and buildings | local model, finished by hand |
| `crown-*.png`, `crown-splash.webp` | OpenAI image generation |

Paths are under `apps/client/public/` or `apps/client/src/`; scripts are in `tools/art/`.

## Sound

- **Effects** (`assets/sfx`): Kenney packs (interface-sounds, rpg-audio, impact-sounds, music-jingles), CC0, https://kenney.nl.
  The battle sounds are mixed from them by `tools/audio/build_battle_sfx.py`, with some generated sound.
- **Music** (`assets/music`): RandomMind, CC0:
  [Medieval: Market Day](https://opengameart.org/content/medieval-market-day) and
  [Medieval: Battle](https://opengameart.org/content/medieval-battle). Saved quieter, because iPhones ignore the volume setting.

## Fonts

Lalezar, Cairo and Aref Ruqaa, SIL Open Font License, from Google Fonts.
