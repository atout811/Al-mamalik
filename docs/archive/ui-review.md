# UI/UX review after the visuals merge (2026-11-21)

Checked on `main` (e12cf06) in `?demo` at 390x844: home, capital, practice replay, world map. Console clean. Not checked: a real phone, 1280px desktop, real login, pinch gestures, frame rate, share page, journal, onboarding.

## Ranked improvements

1. **The replay looks like a different game.** The capital is now isometric and painted, but the battle replay (`kingdom/ReplayGrid.tsx`, `kingdom/flatFort.ts`) is a flat grid of coloured squares. The replay is the most shareable moment (WhatsApp), so it should use the same iso art, projection and fort sprites as the capital. Impact high, effort M.
2. **Capital bottom dock is crowded.** The fort summary text ("0 قطعة تحصين") wraps and is clipped next to the new "معركة تجريبية" button; four controls plus a selector compete for one row. Move the practice battle into the defence editor or a secondary row, and drop the summary text or make it a badge. Impact medium, effort S.
3. **Capital opens zoomed in.** On load the view shows the keep and two neighbours but not the walls, moat or the whole town, so the player does not see "my kingdom". Open at fit zoom (or a slightly closer fit) and let the focus button zoom in. Impact medium, effort S.
4. **Castle preview is a dev-only detour.** The "معاينة القلعة" button is a demo tool and should not sit in the main dock; keep it behind `?visuals`. Impact low, effort S.
5. **Level differences at fit zoom.** Level 1 to 2 of the keep is better after pass 2 but small buildings still rely on tiny props to be recognised. Add a short name label or icon on tap, and bigger silhouette differences. Impact medium, effort M.
6. **World map is good but static.** Terrain, borders and emblems read well. Missing for a living map: army markers with ETA and fog edges are only visible in `?demo&visuals`, not in normal demo data. Impact medium, effort M.
7. **Loading screens take about 3 seconds** (capital and map each show a spinner). Show a painted placeholder or keep scenes mounted when switching tabs. Impact low, effort S.
8. **Verify on a real phone**: pinch/pan, tap targets, frame rate, 360px width, iOS Safari. Not tested by anyone yet.

## Known gaps

- Pass 3 to 5 of `docs/art-direction.md` (connected walls and gates, campaign terrain relief, march and fog polish) are not built.
- No before/after screenshots are saved yet in `docs/visuals/`.
