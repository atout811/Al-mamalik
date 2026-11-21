# Local playtest

```sh
pnpm playtest:start --players 6 --speed 360 --reset
```

Keep that process running. It prints the season ID and a URL for each player, `bot1` through `bot6`.
The API listens on `127.0.0.1:3100`. Use the `playtest-client` launch entry or run
`pnpm --filter @mamalik/client playtest` in a second terminal for the optional browser on
`http://127.0.0.1:5180`. Open a printed URL in each tab. Each tab keeps its own login in session storage.

At 360×, four real minutes pass per game day. The season ends at 22:00 Cairo on day 21, roughly
84 real minutes after a fresh start. `PLAYTEST_SPEED` sets the initial rate if `--speed` is omitted.
The dedicated launch commands set `PLAYTEST=1` and use local PGlite with the same schema and services as the
regular game. The playtest uses no `.env` file or Supabase connection. Browser push is disabled. The bot CLI
can read the local notification outbox.

Use Ctrl+C and restart without `--reset` to keep the database, players, and clock. A running clock includes
real time spent offline. Pause before stopping if you want to hold game time. `--reset` starts over with a
fresh map and wipes `.playtest/db`. If the process was terminated abruptly and left `.playtest/running.lock`,
confirm the process ID in that file has stopped before removing the lock.

```sh
curl http://127.0.0.1:3100/dev/clock
curl -X POST http://127.0.0.1:3100/dev/clock -H 'Content-Type: application/json' -d '{"paused":true}'
curl -X POST http://127.0.0.1:3100/dev/clock -H 'Content-Type: application/json' -d '{"advanceHours":2}'
curl -X POST http://127.0.0.1:3100/dev/clock -H 'Content-Type: application/json' -d '{"speed":360,"paused":false}'
pnpm -s playtest:admin snapshot
```

The clock replies with `gameNow` (UTC epoch milliseconds), `speed`, and `paused`. Updates accept any
combination of a nonnegative `advanceHours`, a positive `speed`, and a boolean `paused`. Advancing
works while paused. The worker processes due events automatically. Snapshot prints the standings,
every kingdom’s regions, armies and resources, recent battles and queued or failed events.

## Bot commands

Run `pnpm -s bot <name> <command> [args]`. Use full IDs or the unique prefixes shown in the output.
`capital` also works as a region argument. Bot names can use letters `A–Z` and `a–z`, digits, `_` and `-`.
Quote JSON arguments for your shell.

| Command                                                                         | What it does                                                                                              |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `status`                                                                        | Show Cairo time, truce, day, rank, resources, buildings, queues, armies, regions and unread alerts        |
| `map`                                                                           | List terrain, ownership, defenders where known, adjacency (`~` means river crossing) and your supply line |
| `scout <region>`                                                                | Show a bandit range, last-seen enemy defenses, or a rough adjacent estimate                               |
| `build <building> [plot]`                                                       | Build in an owned region. The plot is a region ID and defaults to the capital                             |
| `upgrade <building> [plot]`                                                     | Upgrade an existing building. Supply its region if several match                                          |
| `cancel <queueId>`                                                              | Cancel a build or training order and get a refund                                                         |
| `train <unit> <count>`                                                          | Queue troops at the corresponding military building                                                       |
| `march <army> <region> [assault\|siege] [plan-json] [units-json]`               | Send a stationed army. Default is all its units in a direct assault                                       |
| `recall <army>`                                                                 | Turn around a marching army                                                                               |
| `costs [building\|unit] [level]`                                                | Show config prices, timing, upkeep and allowed plots                                                      |
| `garrison <rule> [wall-json] [gate-json]`                                       | Assign stationed capital troops to the wall and gate, with the rest in reserve                            |
| `fortify <kind> <col> <row>` or `fortify <edit-json>`                           | Add one piece or submit a batch with `place` and `remove` lists                                           |
| `cancel-fort`                                                                   | Cancel the active fortification order                                                                     |
| `field <region> <orders-json>`                                                  | Set an outpost stance and troop placements by post                                                        |
| `assault <siege>`                                                               | Storm a region you are besieging                                                                          |
| `rebellion`                                                                     | Declare rebellion if your capital has fallen and you are a vassal                                         |
| `reports`                                                                       | Show recent fights, outcomes and losses                                                                   |
| `journal`                                                                       | Read the latest group journal and your private summary                                                    |
| `read-alerts`                                                                   | Mark current notifications read                                                                           |
| `seasons`, `join <season> <kingdom-name>`, `profile <display-name>`             | List open seasons, take a free slot, or change your display name                                          |
| `share <battle>`, `unshare <battle>`                                            | Create or revoke a local replay link                                                                      |
| `push-key`, `push-subscribe <subscription-json>`, `push-unsubscribe <endpoint>` | Inspect or manage browser push subscriptions                                                              |
| `help`                                                                          | List commands and the currently playable buildings, units, fort pieces and garrison rules                 |

Example opening while the clock runs or after a manual advance:

```sh
pnpm -s bot bot1 build barracks
pnpm -s bot bot1 status
pnpm -s bot bot1 train spearman 10
pnpm -s bot bot1 map
pnpm -s bot bot1 march <army-id> <region-id>
```

Add `--preview` to `march` to get its estimate and ETA without sending the army. Normal marches print the estimate too.
The barracks must finish before training, and the troops must finish before marching. An optional march
plan can set `side` (`N`, `E`, `S`, `W`), `waves` (arrays of unit names), `targetPriority` (`gate`,
`weakest_wall`, `towers`) and `retreatLossShare` (0–1). Pass `{}` as the plan if you only want to set
`units-json`, for example `{"spearman":5}`. A field order such as `{"stance":"hold","placements":{}}`
keeps troops in camp. The map shows terrain-specific posts. The other stances are `delay` (with
`fallbackLossPct`) and `ambush` (forest).

## How to play

Finish day 21 with the highest score. An independent capital earns 100 points, each vassal 60, an
owned rare region (gold, horses or iron) 40, an ordinary region 20, and a won battle 5. The GDD also
awards hourly points for holding the Great Citadel. The live scoreboard currently counts the other
five sources. You start with a capital, two outposts and a stockpile. Check the map before expanding.
Connected friendly regions form your supply line and forts can intercept hostile marches.

- **Economy.** Resources grow while you are away, up to 12 hours of production with a minimum
  storage floor. Spend before stocks cap. Two builds can run at once and three can wait. The castle
  sets the level limit for most buildings. Houses expand population, including room for soldiers.
- **Production.** Farms produce food on plains and rivers, woodcutters harvest forest wood, quarries
  extract mountain stone, and mines produce gold or iron where the deposit exists. The granary stores
  and protects food. The storehouse stores and protects other resources.
- **Military buildings.** Barracks train spearmen and swordsmen, and archery ranges train archers.
  Capital walls stop troops, gates control entry, towers support ranged
  defense, moats slow attacks, and spikes and oil add traps. Commit some troops to the wall and
  gate and keep a reserve if you expect a siege.
- **Units.** Spearmen are cheap infantry that counter knights. Swordsmen beat infantry and are suited
  to assaults. Archers hurt infantry at range and gain from walls and towers. Marches travel at the
  slowest unit’s speed. Armies eat more outside your land, and larger armies require more food and
  population. Capturing a capital creates a vassal who can rebel.
- **Time.** Cairo’s 01:00–09:00 truce halts armies and postpones fights, while production, construction
  and training continue. Incoming hostile marches have at least three game hours of warning. The
  journal publishes at 09:00 Cairo.
- **Diplomacy.** The GDD defines non-aggression pacts, defensive alliances, full alliances (at most
  three players), recurring trade and temporary armistices. It specifies 12 hours' notice to exit a
  treaty and a 72-hour public penalty for betrayal. Treaty and trade routes are planned. Coordinate
  bot diplomacy outside the API during this playtest.
- **Other GDD features.** Stud farms raise horses in pasture and forts add permanent outpost defenses.
  Stables train fast knights that counter archers and siege equipment.
  Siege workshops train ditch-filling diggers, wall-breaking catapults, gate-breaking rams and wall-scaling
  ladders. Blacksmiths upgrade units, healers recover wounded troops, and watchtowers improve warnings.
  Markets support trade, embassies manage diplomacy, spy dens handle covert actions, and hero halls support
  heroes and secondary commanders. These buildings and trainable units are reserved for later milestones.
