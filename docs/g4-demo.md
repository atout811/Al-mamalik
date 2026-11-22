# G4 war card

The Playwright script touches the real Phaser playtest client at 390 × 844, DPR 3. Its local PGlite fixture starts at 23:00 Cairo so the march crosses the night truce.

| Card                                             | What to look for                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| [Enemy region](g4/01-enemy-region.png)           | Site output, season points, the scouted garrison, three valid goals and «اللي يكفي».                                   |
| [Enemy capital](g4/02-enemy-capital.png)         | «إخضاع»، «نهب»، «حرق» and «حصار», plus «ارسم الخطة».                                                                   |
| [Unknown defenders](g4/03-unknown-defenders.png) | The garrison and odds are unknown. The scout button shows the gold price.                                              |
| [Certain loss](g4/04-certain-loss.png)           | «هتخسر لحد ما ينسحبوا» and «هاجم برضه». A short tap sends nothing. An 800 ms hold followed by release sends one order. |
| [Night truce](g4/05-truce.png)                   | Plunder is selected and «النص» sends 40 of 80 troops. The ETA includes eight hours of truce.                           |

## Reproduce

Run these commands in separate terminals. The second command launches an isolated local API and closes the browser and its temporary profile on exit.

```sh
pnpm --filter @mamalik/client playtest
pnpm --filter @mamalik/worker exec tsx scripts/g4-playtest.mjs
```

The test checks the scheduled plunder goal and exact troop subset. It then scouts a stronger target, checks that no troop share reaches «كويسة» and verifies the short tap and long press against the real march endpoint.

The Windows sandbox blocks Vitest's default config bundler from reading a parent directory. Run the same four test scripts with `pnpm -r test --configLoader native --maxWorkers 2`.
