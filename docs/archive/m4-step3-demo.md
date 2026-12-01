# M4 step 3: one screen, no website

Branch `m4/03-one-screen`. Run `pnpm --filter @mamalik/client dev`, open `/?demo`. Screenshots (390 wide): `docs/visuals/m4-03/`.

## What you see

- **Painted loading screen** from the first frame (sea colour, then sea/clouds/island/castle/warrior) until the map is drawn;
  it fades out. The same screen replaces every spinner. On `?demo` the map used to sit dark for seconds; now the loading
  screen covers it.
- **HUD** (Phaser, 82 px): seal button, kingdom name, `rank · points · days left`, bell (red badge = enemy armies
  coming), six resource chips. Tap name/score for the points table.
- **No tab bar.** The gear opens the menu panel: capital, command centre, journal, notifications, account and seasons,
  sound. On any other screen the same seal becomes a back arrow to the map.
- **Tap your castle on the map** to go into the capital. Switching screens fades up from dark.

## For the next steps

- `ui/hud/HudCanvas.tsx`: `HudData` / `HudActions` / `HudView`; add a view there and a page in `App.tsx`.
- Step 5 replaces the React pages (command, journal, alerts, account) and the pre-login screens; the menu rows stay.
- `LoadingScreen` (`text`, `leaving`) can be reused for any Phaser scene boot.

## Check on a real phone

- HUD text (Arabic, numbers, "٪" ordering) reads right and chips don't overflow at 360 px; the safe-area top (notch) clears.
- Bell emoji draws; menu rows tap reliably; the gear/back seal is easy to hit.
- The loading screen appears at once on a cold start and the map appears without a dark flash.
- Back from the capital to the map is instant (the map stays loaded); check the phone doesn't get warm or slow.
- Missing art: the pack has no bell, menu or hamburger icon (gear and an emoji bell are used), no stone/iron/horse icons
  (rock, tool and sheep are used).
