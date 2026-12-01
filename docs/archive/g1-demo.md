# G1 demo · map 2.0 and the season lobby

The real Phaser client ran against the local PGlite playtest server. Each capture uses a 390 × 844 mobile viewport at DPR 3. The overview is reached by tapping the fit seal at the top right.

| Players | Default camera               | Fitted map                     |
| ------- | ---------------------------- | ------------------------------ |
| 3       | [Default](g1/3-default.png)  | [Overview](g1/3-overview.png)  |
| 8       | [Default](g1/8-default.png)  | [Overview](g1/8-overview.png)  |
| 20      | [Default](g1/20-default.png) | [Overview](g1/20-overview.png) |

[Pending season card](g1/pending.png) after the third player joined. In the browser, the admin tapped **ابدأ الموسم**, then opened the kingdom on the newly drawn 33-region map.

## Fairness measurements

Breadth-first search checked each capital for every roster from 3 to 20, across the seeds `desert`, `river`, and `delta`. The graph was connected in every run. Each capital had two private home wilds, and the reserve starting land had one contested pasture approach from each of its two playing neighbours. In every run the nearest camp was the home river at 1 hop. Food was at 0 hops, wood, stone and iron at 1, horses at 2, and the Citadel at 4. No capital bordered another kingdom's starting land.

The counts below use the default seat limit. The draw factor uses the formula with reserve wedges included. The nearby column counts neutral regions within two hops. Citadel counts are before decay.

| Players | Reserve wedges | Regions | Closest capitals | Nearby neutral | Gold mines | Gold hops | Citadel troops | Days | Catch-up seats | Alliance cap | Daily ruins budget | Journal items | Draw factor |
| ------- | -------------- | ------- | ---------------- | -------------- | ---------- | --------- | -------------- | ---- | -------------- | ------------ | ------------------ | ------------- | ----------- |
| 3       | 1              | 33      | 4                | 6              | 1          | 3         | 205            | 14   | 1              | 2            | 1                  | 3             | 0.82        |
| 4       | 1              | 41      | 4                | 6              | 1          | 3–4       | 220            | 14   | 1              | 2            | 1                  | 4             | 0.91        |
| 5       | 1              | 49      | 4                | 6              | 2          | 3         | 235            | 21   | 1              | 2            | 1                  | 5             | 1.00        |
| 6       | 1              | 57      | 4                | 6              | 2          | 3         | 250            | 21   | 2              | 3            | 1                  | 5             | 1.08        |
| 7       | 1              | 65      | 4                | 6              | 2          | 3         | 265            | 21   | 2              | 3            | 1                  | 5             | 1.15        |
| 8       | 1              | 73      | 4                | 6              | 3          | 3         | 280            | 21   | 2              | 3            | 2                  | 5             | 1.22        |
| 9       | 1              | 81      | 4                | 6              | 3          | 3         | 295            | 21   | 3              | 3            | 2                  | 5             | 1.29        |
| 10      | 2              | 97      | 4                | 6              | 3          | 3–4       | 310            | 21   | 3              | 3            | 2                  | 5             | 1.41        |
| 11      | 2              | 105     | 4                | 6              | 4          | 3         | 325            | 21   | 3              | 3            | 2                  | 5             | 1.47        |
| 12      | 2              | 113     | 4                | 6              | 4          | 3         | 340            | 21   | 4              | 3            | 3                  | 5             | 1.53        |
| 13      | 2              | 121     | 4                | 6              | 4          | 3         | 355            | 21   | 4              | 3            | 3                  | 5             | 1.58        |
| 14      | 2              | 129     | 4                | 6              | 5          | 3         | 370            | 21   | 4              | 3            | 3                  | 5             | 1.63        |
| 15      | 2              | 137     | 4                | 6              | 5          | 3         | 385            | 21   | 5              | 4            | 3                  | 5             | 1.68        |
| 16      | 2              | 145     | 4                | 6              | 5          | 3–4       | 400            | 21   | 5              | 4            | 4                  | 5             | 1.73        |
| 17      | 2              | 153     | 4                | 6              | 6          | 3         | 415            | 21   | 5              | 4            | 4                  | 5             | 1.78        |
| 18      | 2              | 161     | 4                | 6              | 6          | 3         | 430            | 21   | 6              | 4            | 4                  | 5             | 1.83        |
| 19      | 1              | 161     | 4                | 6              | 6          | 3         | 445            | 21   | 6              | 4            | 4                  | 5             | 1.83        |
| 20      | 0              | 161     | 4                | 6              | 7          | 3         | 460            | 21   | 6              | 4            | 5                  | 5             | 1.83        |

## Reproduce

1. Run `pnpm playtest:start --players 3 --reset --speed 1` and `pnpm --filter @mamalik/client playtest`. Repeat with 8 and 20 players.
2. Open the printed `?playtest=bot1` link. Check the home view, then tap the fit seal and check that all wedges appear.
3. In a pending season, join with a kingdom name and check that the card shows the new player count. Start it once at least three players have joined. The card then offers to open the kingdom.
4. The server tests cover postponement with two players, the notification outbox, early start, cancellation, 14- and 21-day seasons, and reserve claims at hour 24 and refusal at hour 49.
