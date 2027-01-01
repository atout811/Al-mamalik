# Local playtest

Runs the real game on this computer with its own database (PGlite in `.playtest/`). No `.env`, no Supabase, no push.

## Play in the browser

```sh
pnpm playtest:start --players 6 --speed 1 --map islands --landmarks --eras --kit --plan --war --reset
pnpm --filter @mamalik/client playtest      # second terminal, or the playtest-client launch entry
```

Add `--assault` (here and in bot seasons) for battles over land led by hand, and `--den` with it for the bandits' dens on free
land; both are in new seasons. `--beasts` brings the scorpion on her own two days (closed in new seasons), and `--beast 1` raises her
storm a minute from now (here only): three game hours later she stands. `--powers` (closed in new
seasons) opens the corridors of the kingdom powers, and `--all-powers` gives every kingdom all four. `--skills` (closed in new
seasons) lets Sanad learn his two skills, from his second level. `--soldiers` gives every capital its first 60. `--active` (closed in new seasons) makes
resources come from playing: the camps, the expedition, the chest and half of the production.

Open `http://127.0.0.1:5180/?playtest=bot1` (`bot2`, `bot3`… for the others, one tab each). The flags above are the rules of a real new
season; without them you get older rules. `--map districts` is the next season's map. `--speed 360` makes a game day last four minutes, and is the default.

- `--reset` starts over. Without it the season, players and clock continue.
- A second run beside another: set `PLAYTEST_DIR`, `PLAYTEST_API_PORT` and `PLAYTEST_CLIENT_PORT` for both commands. Never stop or
  reset a run you did not start.
- After a crash, `.playtest/running.lock` may stay. Check that its process is gone before deleting it.

Move the clock, then reload the page:

```sh
curl -X POST http://127.0.0.1:3100/dev/clock -H 'Content-Type: application/json' -d '{"advanceHours":2}'
curl -X POST http://127.0.0.1:3100/dev/clock -H 'Content-Type: application/json' -d '{"speed":360,"paused":false}'
pnpm -s playtest:admin snapshot             # standings, regions, armies, events
```

## Bot seasons, no browser

```sh
pnpm playtest:season --players 11 --seed 1 --days 7 --map islands --landmarks --eras --kit --plan --war --keen --out .playtest/s1
```

The report lands under `apps/worker/`. `--keen` bots look in every hour, like the busiest friends; without it 2 or 3 times a day. The report covers battles, land, points and
broken rules. Same seed, one change at a time. A season does not repeat exactly, so small gaps mean nothing.

## Bot rounds with pictures and videos

```sh
pnpm playtest:round --scripted 4 --days 7 --out .playtest/round
```

Plays a fast season with scripted players and saves screenshots, battle videos and `summary.html`. `--llm bot5` leaves a seat for an
outside agent, `--no-media` skips the browser. Videos need `pnpm --filter @mamalik/worker exec playwright install ffmpeg` once.

## Good to know

- Some preview panes do not draw Phaser text or run very slowly. Say so instead of guessing, and use headless Edge or Chrome.
- Bots show balance, not whether it is fun.
