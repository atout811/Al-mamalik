# G3 settlement and clearing camps

The click-through uses the real Phaser client and the local PGlite playtest API at 390 × 844, DPR 3. It taps adjacent empty land as bot1, checks the price and output, sends a settlement party, and advances the dev clock through travel and building. The finished region has the kingdom’s border colour and an 8-person mine crew. As bot2 it taps the home camp, sends a capture march, watches the same border animation and opens the battle report.

| Screenshot                                     | What to look for                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [Settle card](g3/01-settle-card.png)           | The iron output and end-of-season points, food and wood cost, 8 people, and the travel and build times. |
| [Settlers walking](g3/02-settlers-walking.png) | The cart is halfway to the dotted claim border and the flag.                                            |
| [Border growth](g3/03-border-grow.png)         | The new border and banner use the kingdom colour. The toast reads «حدودك كبرت».                         |
| [Bandit camp](g3/04-bandit-card.png)           | The garrison estimate, 60 food in loot, and «طهّر الأرض وخدها».                                          |
| [Battle report](g3/05-loot-report.png)         | The report lists the bandit loot. If storage is short, it also lists what was lost.                     |

## Reproduce

Start a fresh six-player local playtest. Run the first two commands in separate terminals. The script pauses the clock, advances it through the orders, and closes Chromium and its temporary profile when it finishes.

```sh
pnpm playtest:start --players 6 --speed 1 --reset
pnpm --filter @mamalik/client playtest
pnpm --filter @mamalik/worker exec tsx scripts/g3-playtest.mjs
```

Server tests cover charges at departure, the two event phases in truce, neighbouring pushes, the journal, claim order, occupation, army interception, administration and lost loot overflow. The migration was exercised in local PGlite.

All workspace tests passed with `pnpm -r test --configLoader native --maxWorkers 2`. The Windows sandbox denied the default Vitest config bundler access to a parent directory.
