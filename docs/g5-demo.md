# G5 region defence

Open an owned outpost on the world map. Tap «زوّد +10» to split a column from your nearest stationed army, then tap
«طوّر» on the wall row and choose «انسحب». The card shows the arrival on the Cairo clock. The completed wall adds a
ring around the tower, and the troop shield shows the number stationed there. Forest and mountain also offer «كمين».

| Real game capture                          | What to look for                                          |
| ------------------------------------------ | --------------------------------------------------------- |
| [Empty garrison](g5/01-empty-garrison.png) | The palisade, +10 and «مفيش حامية: أي جيش ياخده».         |
| [12 troops](g5/02-garrison-12.png)         | The finished moat, «انسحب» and «يصمد قدام حوالي … جندي».  |
| [Forest ambush](g5/03-forest-ambush.png)   | Three stance tiles and the first-strike description.      |
| [World map](g5/04-map-fort.png)            | A fort ring around the tower and a shield with 12 troops. |
| [Region replay](g5/05-region-replay.png)   | The fort and both sides in view with 14 px squad counts.  |

Run the commands in separate terminals. The second starts a local PGlite API, advances its game clock through the
orders, and opens a replay of a server-resolved battle from the map. Playwright uses a 390 × 844 touch viewport at DPR 3
and closes its browser and OS temporary profile on exit.

```sh
pnpm --filter @mamalik/client playtest
pnpm --filter @mamalik/worker exec tsx scripts/g5-playtest.mjs
```

The three `round1.test.ts` field goldens changed on plains, forest and mountain because actual defenders now use their
best terrain positions. The forest north-approach hill golden is unchanged. The blacksmith test uses a 42-spearman
attacker to keep testing a fight whose result changes with the upgrade. No migration is needed.

The Windows sandbox blocks the default Vitest config bundler from enumerating a parent directory. The unmodified
workspace scripts run with `pnpm -r test --configLoader native --maxWorkers 2`.
