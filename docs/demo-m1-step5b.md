# Demo — M1 step 5b: visual overhaul

## What was built

- **Game shell** (`apps/client/src/App.tsx`, `ui/Shell.tsx`, `styles.css`): one full-screen frame that never
  scrolls as a page. A leather-and-gold top bar shows the kingdom name, population, a sound toggle and the six
  resources as chips (icon, amount/cap, a fill bar that turns red and glows when storage is full). A bottom nav
  has four medallion buttons: المملكة، الخريطة، الإشعارات، حسابي. Screens slide in when you switch tabs.
- **Manuscript style:** parchment panels with a gold border of eight-pointed stars (`border-image`), Aref Ruqaa
  for headings and map names, Cairo for body text, chunky buttons that press down, a gold progress bar with
  moving stripes in the build queue, building/resource icons everywhere.
- **Title screen** for login, profile setup and joining a season: floating citadel emblem and a gold title.
- **Sounds:** a soft knock on every button, a page turn on tab change, a chime when a build is placed or
  finishes, a buzz on errors. Synthesised with Web Audio (no files). Mute is remembered per device.
- **Painted map** (`map/WorldMap.tsx`, `map/mapStyle.ts`): a round island on a parchment page, like the old
  round world maps. Wavy inked coast, Nile-blue sea with moving swells inside a gold ring, watercolour terrain
  washes, hand-wobbled ink borders, dotted caravan roads. Terrain drawings: palms (forest), inked mountains,
  ploughed fields (plains), grass (pasture), reeds and ripples (river), a mine and ruins. Castles on capitals,
  waving banners in each owner's colour, a big citadel in the centre, bandit tents. Compass rose and title
  cartouche. Drag with momentum, pinch or wheel to zoom around your fingers, +/−, whole-map and "my capital"
  buttons. Names keep a readable size at every zoom; ordinary names appear when you zoom in.
- **Map API** now also sends `isCapital` per region.
- **Dev demo mode:** open the dev server with `?demo` to see every screen with five fake kingdoms, without
  logging in. It is stripped from production builds.
- **Art:** all images are original SVGs drawn for this project (CC0), about 57 kB in total. Sources and
  licences are in `apps/client/public/assets/CREDITS.md`.

## Try it

1. Start the `server` and `client` launch configs. Open `http://localhost:5173/?demo` at phone size (390×844).
2. Kingdom tab: watch the storehouse bar move; open «ابني أو طوّر» on the capital.
3. Map tab: drag and let go (it glides), pinch or use +/−, press the castle button to fly to your capital,
   tap a region to see the info panel, open «الممالك» for the legend.
4. Without `?demo`, a logged-in player sees the same screens with real data (checked with the test season).

## Checked

Format, lint, typecheck and 343 tests pass. Looked at the title, kingdom, map, notifications and profile
screens in the browser preview at 390×844, both with `?demo` and with a real logged-in session.
Not tried on a real phone yet (pinch was only exercised with code paths, not real fingers).
