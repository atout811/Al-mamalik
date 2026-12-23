# Local playtest

## Staged daily clash (2026-12-04)

`pnpm playtest:season --players 6 --seed 7 --days 21 --daily-clash --out .playtest/season-report/daily-clash-s7`
starts a fresh isolated PGlite season with the experimental daily-clash activation flag. The harness checks
that march battles occur at 21:00 Cairo and each daily journal contains that clash's battle count, alongside
existing invariants. Verified run: 60 battles, 21 journals, zero violations. This does not enable the flag for
real or existing seasons. Real-device and Postgres concurrency gates remain open.

For a new local browser season, use `pnpm playtest:start --players 4 --speed 1 --combat-v5 --daily-clash` with a fresh PLAYTEST_DIR. Verified 2026-12-15 in a 390×844 browser. The flag is opt-in and does not convert a resumed season.

## Combat V6 local runs (2026-12-19)

Headless bot season (no ports, PGlite, never Supabase): `pnpm playtest:season --players 6 --seed 1 --days 21 --combat-v6 --out .playtest/v6-s1`
prints the usual report plus a V6 block (battles per day, occupations / core loots / shielded, walkovers, day-21
points, objective vs land share, lead changes, `v6-journal-sample.txt`). `V6_BOT_CORES=1` makes the bots hunt
protected cores first. Browser season: `pnpm playtest:start --players 4 --speed 1 --combat-v6 --reset` (use
`PLAYTEST_DIR=.playtest-v6 PLAYTEST_API_PORT=3120 PLAYTEST_CLIENT_PORT=5200` for a second run; launch entries
`playtest-v6-api` / `playtest-v6-client`), then `http://localhost:5200/?playtest=bot1`. `pnpm playtest:round --scripted 4 --days 21 --combat-v6`
starts the same V6 season (the scripted round bots only check in). Advance time with `POST /dev/clock {"advanceHours":N}`;
reload the page afterwards (the client's timers do not follow a clock jump). Verified 2026-12-19: 7 seasons, no 5xx.
The checker's "stored over cap" lines are old (also in V5 runs): a region lost after the stock filled lowers the cap.

Kingdoms map (2026-12-22): add `--map kingdoms` to `playtest:start` or `playtest:season`; `--landmarks` works on both too.

Landmark trial (2026-12-22): add `--landmarks` to `playtest:season` for the castle and towers instead of the old key
sites; the report then lists nights paid and landmark battles. Run the same seed without it to compare.

Season eras (2026-12-23): add `--eras` to `playtest:start` or `playtest:season` for the land, pact and castle eras, as
real rooms have. `--keen` makes the season bots look in every hour from 09:00 to 23:00 instead of 2 or 3 times a day.

Battle kit (2026-12-23): add `--kit` to `playtest:start` or `playtest:season` for buffs, paid traps and preparations, as new
real seasons have. The season report then lists how often each was brought and who won.

Battle plan (2026-12-23): add `--plan` beside `--kit` for the side ambush, squad targets, the two extra cues and the scout
report in words, as new real seasons have. The season report then has one line per ambushing unit.

> **Schema v2 (step 1, 2026-12-01):** the v1 game routes and the bot CLI (`pnpm bot`) are gone. `playtest:start`
> seeds a room + active season with one capital per bot, and scripted bots only check in. Use `--reset` once to
> drop an old v1 run. The bot sections below describe v1 and come back in step 11. The v1 bot is at commit `bbc3931`.

```sh
pnpm playtest:start --players 6 --speed 360 --reset
```

A second run beside a running one: set `PLAYTEST_DIR=.playtest-<name>`, `PLAYTEST_API_PORT` and
`PLAYTEST_CLIENT_PORT` for both the API and the client; it keeps its own DB and Vite cache.

Keep that process running. It prints the season ID and a URL for each player, `bot1` through `bot6`.
The API listens on `127.0.0.1:3100`. Use the `playtest-client` launch entry or run
`pnpm --filter @mamalik/client playtest` in a second terminal for the optional browser on
`http://127.0.0.1:5180`. Open a printed URL in each tab. Each tab keeps its own login in session storage.

At 360×, four real minutes pass per game day. The season ends at 22:00 Cairo on day 14 for 3–4 players or day 21 for 5–20 players. `PLAYTEST_SPEED` sets the initial rate if `--speed` is omitted.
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

## Fast rounds with scripted bots and media (M5 step 2)

```sh
pnpm playtest:round --scripted 4 --days 21
pnpm playtest:round --scripted 3 --llm bot4 --llm bot5 --days 21 --speed 1800 --idle 20
```

One command starts the server and the client, plays the season, saves media and stops everything (the server
shuts down through `POST /dev/shutdown`, the client is killed, `.playtest/running.lock` goes). Ports 3100 and
5180 must be free; a stale lock stops the run.

- **Scripted seats** are cheap deterministic personas in `apps/worker/src/playtest/scripted.ts`. They use the
  same HTTP API as the CLI: _builder_, _raider_ (bandits, then the weakest neighbour), _turtle_ (forts and pacts),
  _twice-a-day_ (visits at 06:00 and 18:00 UTC only). They take the seats that are not `--llm`, in that order.
  A refused order is normal play and is not logged.
- **LLM seats** (`--llm botK`, repeatable) are left for an outside agent using `pnpm -s bot botK …`. With
  at least one, the clock runs at `--speed` (default 1800, about 17 real minutes for 21 days) and **idle skip**
  jumps to the next scheduled event or bot wake time whenever no agent seat has touched the API for `--idle`
  seconds (default 20). Without LLM seats the clock is paused and jumps from one due thing to the next:
  a 21-day season takes a few minutes.
- The in-process worker wakes when the next event is due in real time (not every second), so events fire in
  `fires_at` order at any speed.
- **Media** goes to `docs/playtest/roundN/media/` (or `--out <dir>`, relative to the repository root): map and
  capital screenshots of one seat (`--shots botK`) at the end of days 1, 7, 14 and 21, and up to
  `--max-battles` (10) battle recordings as WebM from the client's shared replay page. `summary.html` (final
  table, points-per-day chart, battle list with links, bot notes) and `summary.json` sit beside `media/`.
  Use `--no-media` to skip the browser. Video needs Playwright's small ffmpeg once: `pnpm --filter @mamalik/worker exec playwright install ffmpeg`. The browser is the machine's Edge or Chrome through Playwright (a
  dev dependency of the worker, nothing is downloaded); its profile lives in the OS temp directory.
  Keep a round's media under about 30 MB.
- Helper endpoints: `GET /dev/next-event`, `GET /dev/activity`, `GET /dev/battles`. The client opens the
  capital directly with `?playtest=bot1&view=capital`.

## Bot commands

Run `pnpm -s bot <name> <command> [args]`. Use full IDs or the unique prefixes shown in the output.
`capital` also works as a region argument. Bot names can use letters `A–Z` and `a–z`, digits, `_` and `-`.
Quote JSON arguments for your shell.

| Command                                                                                           | What it does                                                                                                         |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `status`                                                                                          | Show Cairo time, truce, day, rank, resources, buildings, queues, armies, regions and unread alerts                   |
| `map`                                                                                             | List terrain, ownership, defenders where known, adjacency (`~` means river crossing) and your supply line            |
| `scout <region> [--send]`                                                                         | Read sighting age and estimated defenders. Buy fresh border reconnaissance with `--send`                             |
| `build <building> [plot]`                                                                         | Build in an owned region. The plot is a region ID and defaults to the capital                                        |
| `upgrade <building> [plot]`                                                                       | Upgrade an existing building. Supply its region if several match                                                     |
| `cancel <queueId>`                                                                                | Cancel a build or training order and get a refund                                                                    |
| `train <unit> <count>`                                                                            | Queue troops at the corresponding military building                                                                  |
| `march <army> <region> [mode] [plan-json] [units-json] [--leave u:n] [--drop region:u:n] [--yes]` | Show owner, odds, travel and truce time, upkeep and what stays behind, then send the army (all its units by default) |
| `dismiss <army> <unit> <count>`                                                                   | Send standing troops home for good: frees population and upkeep, no refund                                           |
| `settle <region>`                                                                                 | Send settlers to empty neighbouring land. Builder and turtle bots look for home wilds first.                         |
| `recall <army>`                                                                                   | Turn around a marching army                                                                                          |
| `costs [building\|unit] [level]`                                                                  | Show config prices, timing, upkeep and allowed plots                                                                 |
| `garrison <rule> [wall-json] [gate-json]`                                                         | Assign stationed capital troops to the wall and gate, with the rest in reserve                                       |
| `fortify <kind> <col> <row>` or `fortify <edit-json>`                                             | Add one piece or submit a batch with `place` and `remove` lists                                                      |
| `cancel-fort`                                                                                     | Cancel the active fortification order                                                                                |
| `field <region> <stance>`                                                                         | Set `hold`, `delay` or `ambush` at an outpost. Legacy orders JSON is accepted.                                       |
| `assault <siege>`                                                                                 | Storm a region you are besieging                                                                                     |
| `rebellion <army> [unit:n,...] [--preview\|--yes]`                                                | Pick troops in your occupied capital. Preview the fight. Use `--yes` to declare rebellion                            |
| `treaty list`                                                                                     | List kingdom IDs, public oathbreaker marks and your pacts                                                            |
| `treaty propose <kingdom> [hours]`                                                                | Propose non-aggression. Supply a kingdom name or ID; the default duration is 48 game hours                           |
| `treaty renew <pact>`                                                                             | Ask to renew an active pact (the partner answers with the same command) or re-offer a lapsed one                     |
| `treaty accept\|reject\|break <pact>`                                                             | Accept, reject or give notice to end a pact                                                                          |
| `gift <kingdom> <resource> <amount>`                                                              | Send a gift caravan to another kingdom                                                                               |
| `trade offer <give-resource> <give-amount> <want-resource> <want-amount>`                         | Post a public exchange offer                                                                                         |
| `trade accept\|cancel <offer>`, `trade list`                                                      | Accept an offer, cancel your own offer, or list offers and shipment status                                           |
| `market [<sell-resource> <buy-resource> <lots>]`                                                  | Show merchant rates or convert surplus using those rates                                                             |
| `reports`                                                                                         | Show recent fights, outcomes and losses                                                                              |
| `journal`                                                                                         | Read the latest group journal and your private summary                                                               |
| `read-alerts`                                                                                     | Mark current notifications read                                                                                      |
| `seasons`, `join <season> <kingdom-name>`, `profile <display-name>`                               | List open seasons, take a free slot, or change your display name                                                     |
| `share <battle>`, `unshare <battle>`                                                              | Create or revoke a local replay link                                                                                 |
| `push-key`, `push-subscribe <subscription-json>`, `push-unsubscribe <endpoint>`                   | Inspect or manage browser push subscriptions                                                                         |
| `help`                                                                                            | List commands and the currently playable buildings, units, fort pieces and garrison rules                            |

Example opening while the clock runs or after a manual advance:

```sh
pnpm -s bot bot1 build barracks
pnpm -s bot bot1 status
pnpm -s bot bot1 train spearman 10
pnpm -s bot bot1 map
pnpm -s bot bot1 march <army-id> <region-id>
```

Add `--preview` to `march` to get its estimate and ETA without sending the army. Normal marches print the estimate too.
A preview warns when the march would break a pact. Add `--betray` to confirm and send the army.
The barracks must finish before training, and the troops must finish before marching. An optional march
plan can set `side` (`N`, `E`, `S`, `W`), `waves` (arrays of unit names), `targetPriority` (`gate`,
`weakest_wall`, `towers`) and `retreatLossShare` (0–1). Pass `{}` as the plan if you only want to set
`units-json`, for example `{"spearman":5}`. Use `field <region> delay` to withdraw at 40% losses to the nearest
reachable friendly region. `hold` fights to the last. `ambush` works in forest and mountain, with a stronger first
strike that fresh reconnaissance can expose. Troops take the best terrain posts for their unit automatically.
Legacy orders JSON only uses `stance`. After 24 hours without a check-in, battles use `delay` until the next visit.

## How to play

Finish the season with the highest score. An independent capital earns 100 points, each vassal 60, an
owned rare region (gold, horses or iron) 40, an ordinary region 20, and a won battle 5. The GDD also
awards hourly points for holding the Great Citadel. The live scoreboard currently counts the other
five sources. You start with a capital, two outposts and a stockpile. Check the map before expanding.
Connected friendly regions form your supply line and forts can intercept hostile marches.

- **Outpost defence.** Open one of your regions to reinforce it or send troops back in groups of up to 10, order a wall
  upgrade, or set the defence stance. The card shows each column's arrival in Cairo time. Completed walls add a ring
  around the tower, and your stationed troops appear on a shield.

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
  and training continue. Incoming hostile marches give at least three game hours of warning, or at least 15 for a capital. The
  journal publishes at 09:00 Cairo.
- **Diplomacy.** Each party pays 20 gold on accepting a non-aggression pact. Give 12 game hours'
  notice to end it early. Attacking before the pact ends requires explicit confirmation and gives
  the attacker a public oathbreaker mark for 72 game hours, with lower satisfaction and doubled
  fees on new pacts involving that kingdom. Use **العهود والسوق** in the HUD menu or open **عهود وتجارة**
  on a rival's region or capital card.
- **Trade.** A gift books one caravan. Accepting a public offer debits both sides and sends two
  caravans. Caravans follow the map roads, pause during truce, and risk raids in third-party
  territory. Destination stock caps apply on arrival. Keep enough stock on hand if you have posted
  an open offer. The 09:00 journal records pacts, betrayals, trades and caravan outcomes.
- **Game merchant.** Exchange 100-unit lots of any resource for another, with a 20% fee on the payout. For example, 100 gold buys 320 food.
  Open **تاجر اللعبة** under **العهود والسوق** or run `market`. The merchant checks that you have
  sufficient stock and room for the full payout before charging you.
- **Other GDD features.** Stud farms raise horses in pasture and forts add permanent outpost defenses.
  Stables train fast knights that counter archers and siege equipment.
  Siege workshops train ditch-filling diggers, wall-breaking catapults, gate-breaking rams and wall-scaling
  ladders. Blacksmiths upgrade units, healers recover wounded troops, and watchtowers improve warnings.
  Market and embassy buildings, defensive and full alliances, spy dens, and hero halls are reserved for later milestones.

## Two-bot politics smoke test

Start a fresh playtest with three slots, the map generator's minimum, and play as `bot1` and `bot2`.
Pause the clock while swapping commands. Copy the short IDs printed by the CLI into the next commands.

```sh
pnpm -s bot bot1 treaty propose bot2 48
pnpm -s bot bot2 treaty accept <pact>
pnpm -s bot bot1 market food gold 1
pnpm -s bot bot1 gift bot2 gold 25
pnpm -s bot bot1 trade offer wood 100 iron 12
pnpm -s bot bot2 trade accept <offer>
pnpm -s bot bot2 trade list
pnpm -s bot bot1 treaty break <pact>
```

Advance the clock past the caravan ETAs and the end of the notice period. Check `trade list`,
`treaty list`, and `status` on both sides. Advance past 09:00 Cairo for `journal`.
