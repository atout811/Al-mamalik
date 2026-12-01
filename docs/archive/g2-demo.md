# G2 · A first win on day one

The mobile click-through starts a six-player local season at 10:00 Cairo. It uses the real Phaser app with the local PGlite playtest API at **390 × 844, DPR 3**.

1. Open «ابني مزرعة», place the farm, then follow «ابني ثكنة» and place the barracks. Both orders fit in the first visit.
2. Open «خد أول أرض: ابعت جيشك على المعسكر الصغير جنبك», find the pulsing river camp, and tap «طهّر الأرض وخدها». The army leaves the capital with its founding 12 spearmen and 4 archers.
3. The battle finishes at 14:47 Cairo in the captured run. The kingdom owns four regions before 22:00. The victory toast appears and the next direction is «استوطن الأرض الفاضية».

| Capture                              | What to look for                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [Camp glow](g2/01-camp-glow.png)     | The pulsing gold ring picks out the starter camp while the quest stays on the map.                                 |
| [Camp card](g2/07-camp-card.png)     | The capture action uses the standing army and shows the march time, odds and loot.                                 |
| [First victory](g2/02-victory.png)   | «احتليت» and the new border.                                                                                       |
| [Growth hint](g2/03-growth-hint.png) | Stalled growth below the housing cap shows the reason and the low-tax shortcut. Training offers the same shortcut. |

Default tax and rations start at **+1 person/h**. The shared test carries that growth through to the housing cap. In the four-seat scripted round, the builder cleared a camp and held **4 regions at the day-one checkpoint** and **5 at the day-two checkpoint**. The builder waits for a capture before pursuing settlement, so its fourth region measures the starter battle.

## Capital-builder review fixes

| Capture                                       | What to look for                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [Tray](g2/04-tray.png)                        | The coach hand stays above the tray title. The farm and woodcutter sprites have the same painted size.           |
| [Placement](g2/05-ghost.png)                  | The percentage has its own plate above the ghost. Deposit labels yield when they would overlap it or each other. |
| [House card](g2/08-building-card.png)         | «اهدم» appears next to the existing building actions.                                                            |
| [Demolition confirmation](g2/06-demolish.png) | «متأكد؟ هترجعلك نص التكلفة» and the refund. Confirming removes the house and lowers the housing cap.             |

The server settles existing production before demolition, recomputes rates and capacity, then credits half of the build and upgrade costs. The castle, last storehouse, and last granary are protected. Tests cover duplicate demolition requests and a barracks with training in progress.

## Reproduce

Run the server and client in separate terminals, then run the browser script. It uses a temporary Chromium profile and closes it after the run.

```sh
pnpm playtest:start --players 6 --speed 1 --reset --starts-at 2026-11-23T08:00:00Z
pnpm --filter @mamalik/client playtest
pnpm --filter @mamalik/worker exec tsx scripts/g2-playtest.mjs
```

Run the scripted round separately with `pnpm playtest:round --scripted 4 --days 2 --no-media`. The runner records region counts at each checkpoint in `summary.json`.

On Windows, `pnpm -r test --configLoader native --maxWorkers 2` runs the same workspace suites when the sandbox blocks Vitest’s default config bundler.
