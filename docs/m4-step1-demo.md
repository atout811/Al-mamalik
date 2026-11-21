# M4 step 1: art pipeline + UI kit

Branch `m4/01-art`. Run `pnpm --filter @mamalik/client dev`, open `/?demo&kit` (add `&z=1` or `&z=2` to force the
render zoom; default is the device pixel ratio, 1–2). Drag or wheel to scroll. The first load takes a while in dev
because the scene loads all five colours (about 450 requests).

## What the scene shows

Banner titles in 5 colours, four panel types, blue/red/disabled/icon buttons (tap for the pressed state), all 12
pack icons as resource chips, list rows (Arabic and Latin), two progress bars, toast and modal buttons, an RTL text
test, the kingdom index → colour map, **every unit animation** (tap a colour chip to switch faction), buildings,
terrain, fx. Screenshots at 2× (390×844): `docs/visuals/m4-01/`.

## API for the next steps

```ts
import { loadTsAssets, registerTsAnimations, unitTexture, unitAnim, buildingTexture, factionForKingdom,
         fxKey, iconKey, ICON, PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { prepareKit, kitPanel, kitBanner, kitButton, kitIconButton, kitRow, kitChip, kitBar, kitToast,
         kitModal, kitText, setKitText } from '../ui/kit/index.ts';

new Phaser.Game({ ...PIXEL_ART_CONFIG, /* scale NONE, size = css px × zoom */ scene });
// in the scene
preload() { loadTsAssets(this, { groups: ['ui', 'units'], factions: ['blue', 'black'] }); }
create()  { this.cameras.main.setZoom(zoom).setOrigin(0, 0); prepareKit(this); registerTsAnimations(this); }
this.add.sprite(x, y, unitTexture('blue', 'warrior', 'run')).play(unitAnim('blue', 'warrior', 'run'));
kitButton(this, { x, y, label: 'ابني', color: 'blue', onTap });      // centre origin
kitPanel(this, x, y, w, h, 'paper');                                  // top-left origin
kitToast(this, 'المزرعة خلصت', 'good'); kitModal(this, { title, body, buttons: [{ label }] });
```

- Coordinates are logical px of a ~390 px view; the camera zoom (integer) makes it sharp. Use camera origin (0,0).
- Pinned HUD objects need `setScrollFactor(0)` and must not be children of a scroll-factor-0 container (see decisions).
- Keys, frame counts and files: `docs/m4-assets.md`. Cut lines of the nine-patches: `ui/kit/theme.ts`.
- `kitText` is the only way to draw Arabic (see decisions: Phaser's `rtl` is broken at zoom 2).

## Check on a real phone

- Arabic in the kit (titles, rows, modal, RTL panel) reads right-to-left, with the "؟" and numbers in the right place.
- Pixel art is sharp on your phone's pixel ratio (no blur on units and panels).
- Buttons show the pressed state and tap reliably; the modal buttons close it.
