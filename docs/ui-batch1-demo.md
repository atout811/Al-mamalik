# UI batch 1: navigation, return card, collect beat (2026-11-21)

Items from `docs/uiux-review.md` batch A/B/C/D: **D6, C1, A1–A5, B1–B4**. Screenshots are 390 px wide, DPR 1, taken from
the real client (`?demo`) in headless Edge (see "How the shots were taken"). No migration was needed: `last_seen` is
stored on the device.

## Before and after

| Before                                  | After                                 |
| --------------------------------------- | ------------------------------------- |
| ![before map](ui-batch1/before-map.png) | ![after map](ui-batch1/after-map.png) |

- **HUD (A4):** 82 px strip with six chips at 11–12 px and a score line, now a 56 px strip: bell, pull-down handle and
  three 44 px chips (food, wood, gold) with 14 px bold numbers. The other three resources, the kingdom name, score line
  and population live in the pull-down (below).
- **Tab bar (A1):** five big seals (map, capital, armies, pacts, journal) plus "more" along the bottom, thumb zone.
  The gear menu is gone; "more" holds alerts, account and sound. The back seal stays at the top right off the map.
- **Dock (A2):** the two red list buttons are gone. A thin 44 px objective strip remains ("ابني مزرعة · 2 جاهز"); the
  lists sit behind a ☰ seal in the tool column. **A5:** no +/- zoom buttons on the map (pinch still works); fit and
  "go to capital" stay.
- **Before menu** (gear, a dimmed list of six rows): `ui-batch1/before-menu.png`.

## Return card (B1, B2)

![return card](ui-batch1/after-return.png)

Opens when the app starts or comes to the front after 20 minutes away (`?demo&away` fakes a 10 h absence). It lists,
newest problems first: enemy armies still coming (red "!"), fights (tap goes to the replay), finished buildings (tap flies
the map or opens the capital), trained troops (tap opens command), and what flowed into the stores. "تحركاتي" opens
today's moves. Several results arriving at once (3 or more) now become this same card instead of a 4 to 6 s toast queue.

## Collect beat (B3)

![collect](ui-batch1/after-collect.png)

A gold ✓ crate floats over a region with a finished building you have not collected. Tap the region: a spark, a short
`coin` sound and the production the building made since it finished flies out. Resources stay lazy on the server (there
is no collect command); the crate is a client-side beat over real numbers. Collected ids are kept on the device.
Not done: crates over single plots inside the capital (kept out of `CapitalGrid.tsx` to avoid colliding with the
popularity session).

## Today's 3 moves (B4)

![moves](ui-batch1/after-moves.png)

Tap the objective strip. Up to three rows from `todaysMoves` plus the collect row: an incoming army, something to
collect, the best upgrade, the weakest bandit camp. Each row closes the card, flies the map to the place and rings it
with a pulsing gold ellipse. Day-one quests remain one tap further ("مهام أول يوم").

## HUD pull-down and "more"

| Pull-down                         | More                              |
| --------------------------------- | --------------------------------- |
| ![pull](ui-batch1/after-pull.png) | ![more](ui-batch1/after-more.png) |

## Alerts badge (A3)

The emoji bell is now a drawn bell. With enemy armies coming it turns red, shows the count and pulses; the armies tab
shows the same count and pulses too (visible in `after-return.png`). With none, it opens Notifications.

## Numerals (D6) and army names (C1)

- Western digits everywhere: `toLocaleString('ar-EG')` became `en-US`, Arabic-Indic literals in the capital (٥ رماة,
  ×٠٫٨٥, +١٥٪) became 5 / 0.85 / 15%, and "٪" became "%". New helper `formatNum` in `format.ts`.
- Armies are called "جيش <home region>" instead of `id.slice(0, 8)`. The army screen has a "غيّر الاسم" button with a
  native text field; names are kept on the device (no server field yet). Troop icons per unit were not added: the pack
  has no per-unit glyph in the icon set, so the row still lists "10 رماة · 5 مشاة" as text.

## Capital with the tab bar

![capital](ui-batch1/after-capital.png)

The capital's own panels were not restyled. Only digits and the tab bar changed.

## Phone checklist (to do on a real phone)

- Can one thumb reach all six tabs, right hand and left hand?
- Arabic: no vanished text in the pull-down, the return card rows, the tab labels and the fly-out numbers (fly-out text
  uses `textOnMap`, 30 px at the map's zoom; it looked a little crowded in headless Edge).
- Does the red pulse on the bell and armies tab feel urgent without being annoying?

## How the shots were taken

The preview pane drew a flat teal map. Headless Edge with software GL draws everything, so the shots use a small script
that drives it over the DevTools protocol at 390x844 and clicks (kept out of the repo). Run the dev server and open
`http://localhost:5173/?demo` (fresh kingdom), `?demo&visuals` (the sample world) or `?demo&away` (a 10 h absence with
finished work, a fight, and an incoming army, for the return card).
