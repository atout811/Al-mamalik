# M6 batch B · the capital builder (I design my city)

A new player now builds, moves, roads and walls the capital with one dock, one tray and one ghost. The real Phaser client ran against the local PGlite playtest API, logged in as a bot, at 390 × 844 and DPR 3 (not the `?demo` page). The captures below come from that run.

| Screenshot                                     | What to look for                                                                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The dock](m6-b/01-dock.png)                   | One strip: «ابني» (the one red button), «الدفاع», «الشعب». The coach hand and «دوس ابني».                                                                           |
| [The coach mark](m6-b/08-coach.png)            | The same coach line before the first tap. «تخطّي» is remembered per device.                                                                                          |
| [The tray](m6-b/02-tray.png)                   | Cards: picture, name, what it gives you, cost chips, time. «اختار مزرعة» points at the farm. Swipe for the rest, ending with «طريق» and «سور».                      |
| [Ghost, green](m6-b/03-ghost-green.png)        | The farm on fertile ground: «هنا 101%», one chip for every rule that applies, cost and time, a big ✓ and ✗ in the thumb zone. Green and red ground under the ghost. |
| [Ghost, red](m6-b/03b-ghost-red.png)           | A house dragged over the castle: red, with the reason in plain words and ✓ greyed out.                                                                              |
| [Scaffolding at once](m6-b/04-scaffold.png)    | One tap after ✓: the plot is under scaffolding, a builder is working, a progress ring with the time left, a toast «بدأ بناء مزرعة · دقيقة».                         |
| [Building](m6-b/05-building.png)               | The same plot a moment later.                                                                                                                                       |
| [The building card](m6-b/06-building-card.png) | Tap a building: what it does, level, rule chips, «ارفع المستوى» (with the reason when it cannot) and «انقل». Bare ground only closes it.                            |
| [Moving a house](m6-b/07-move-ghost.png)       | Long press and drag: the house comes loose, the old spot is faint, the ghost shows the same chips. ✓ moves it for 12 wood and 4 stone.                              |
| [Drawing a road](m6-b/09-road-drawing.png)     | Drag from the woodcutter to the storehouse. The bar says «حطّاب 88% ← 124%» before you confirm.                                                                      |
| [Drawing a wall](m6-b/10-wall-drawing.png)     | Drag a ring around the house. The bar says «هيبقى جوه السور: بيوت», 16 pieces, 128 wood and the time.                                                               |
| [Inside the walls](m6-b/11-inside.png)         | After the wall is built the house card says «جوه السور: آمن» and the ground inside is tinted.                                                                       |

## The acceptance, as the click-through runs it

`apps/worker/scripts/m6b-playtest.mjs`. Everything is real touch and mouse input on the canvas; the API is only used to set up buildings that are not under test (and to advance the clock).

1. **A farm in 3 taps.** Tap «ابني», tap the farm card, tap ✓. The scaffolding and the progress ring are on the plot before the server has answered (about 80 ms from the tap in the best run, with Playwright's own round trip included), and the server has the order a moment later.
2. **A house in 2 gestures.** One press-hold-drag-lift moves the ghost to a free spot, then ✓. The same ghost turns red over the castle and returns to green. The server stores the new spot and charges 12 wood and 4 stone.
3. **A road raises the output.** Pick «طريق», drag from the woodcutter to the storehouse, ✓. The woodcutter goes from 88% to 124% (a shorter carry and 15% for the link).
4. **A wall makes a building «inside».** Pick «سور», drag a ring around the house, ✓, let the clock run until it is built. The house card goes from «برّه السور: معرّض للحرق» to «جوه السور: آمن» and `outside_walls` is false on the server.

## What changed

- **Taps mean one thing.** A building opens its card. Bare ground only closes it. The mystery yellow square and the tap-a-deposit shortcut are gone.
- **Nothing reserves ground until it exists.** A 20×20 capital had no room to design when every unbuilt building held a fixed slot. Now every capital building, not only the four that sit on deposits, can stand anywhere legal. See `docs/decisions.md`.
- **Rules** (numbers in `packages/shared/src/config/capitalCity.ts`, pure functions in `kingdom/capitalCity.ts`, `capitalLayout.ts` and `capitalSite.ts`): neighbours (houses by the square or market, workshops by the houses, granary by the farm), roads (2 stone a tile, instant, shorter carry and +15% when linked), walls you draw (the area the built pieces enclose is «جوه السور», replacing the fixed box), and moving (12 wood and 4 stone, instant).
- **Server.** `POST /kingdoms/:id/building-moves` (`move_building`), `POST /kingdoms/:id/roads`, and `POST /builds` now takes a spot for any capital building. Rates, popularity («ترتيب المدينة») and `outside_walls` (which step 8's burn and plunder read) are recomputed from the drawn walls whenever walls, roads or buildings change.
- **The scene stays in memory** between tab switches (it is hidden and stops drawing, like the map), so coming back to the capital has no loading screen.
- **Migration** (not applied): `supabase/migrations/20261122094422_capital_builder.sql`, the `roads` table.

## Tests

- Shared: 25 new rule tests in `capitalCity.test.ts` (enclosure with gaps, corners, gates and moats; roads and links; neighbours and the popularity floor; moves; the ghost's chips).
- Server: `city.test.ts` (placing any building, moves, roads, a drawn wall flipping `outside_walls` and the rate, popularity) and the changed expectations in `build.test.ts`.
- Client: `cityBuilder.test.ts` (tray cards, the reasons on them, the coach steps).
- All workspace tests, lint, format and typecheck pass.

## Not done

- **«اهدم» (demolish)** is not on the card. There is no server command and no refund rule, and it is the one way to throw a build away. It needs its own decision.
- The market is milestone 3, so the market side of the neighbour rule only starts to matter then. Until then houses near the castle square get the bonus.
- The coach hand is drawn with shapes and is plain. It points at the right thing but is not final art.

## For the user's phone

Open the capital on a real phone and check:

- [ ] The dock buttons and the ✓ and ✗ are easy to reach with one thumb. Every target is at least 44 px.
- [ ] «دوس ابني» appears once, then never again after the first farm (or after «تخطّي»).
- [ ] The scaffolding, builder, ring and toast appear the moment you press ✓, with the sound.
- [ ] Dragging the ghost follows the finger without lag, and a long press on a house picks it up.
- [ ] Drawing a road or a wall with one finger is precise enough. Two fingers still pan and zoom.
- [ ] Arabic on the cards, chips and the tool bar is readable and not clipped (the preview pane does not draw Phaser text).
- [ ] Coming back to the capital from another tab is instant.
