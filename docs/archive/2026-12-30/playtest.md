# Local playtest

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
regular game. The playtest uses no `.env` file or Supabase connection. Browser push is disabled.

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
- **LLM seats** (`--llm botK`, repeatable) are left for an outside agent playing through the client (the old `pnpm bot` CLI is gone). With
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
