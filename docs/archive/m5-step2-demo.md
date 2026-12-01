# M5 step 2 demo: fast playtests that show their work

One real round, run with:

```sh
pnpm playtest:round --scripted 4 --days 21 --out docs/playtest/m5-step2-sample
```

- **Run time:** about 5 min 54 s for the full 21-day season, including four screenshot stops, 10 battle
  recordings and server/client start-up (the same round without media took about 4 min). The old LLM rounds took
  90–110 min. Four seats: builder (bot1), raider (bot2), turtle (bot3), twice-a-day (bot4).
- **Result:** bot2 (raider) 335 points, 10 regions; bot1 and bot4 140 each; bot3 120. 13 battles, 10 recorded.
- **Media:** [summary.html](playtest/m5-step2-sample/summary.html) (table, points-per-day chart, battle list,
  bot notes), [media/](playtest/m5-step2-sample/media/): map and capital of bot1 at the end of days 1, 7, 14 and 21
  (PNG), and `battle-01.webm` … `battle-10.webm` from the shared replay page. 17 MB in all.
- **Clean finish:** both ports free and `.playtest/running.lock` gone afterwards.

## How speed is reached

- Without LLM seats the clock is **paused** and the runner jumps it to the nearest of: next pending scheduled
  event, next bot visit, next media stop (`planJump` in `skip.ts`, tested). Jumps never exceed 24 game hours and
  the runner only moves to the next event, so chained events fire in `fires_at` order.
- With LLM seats the clock runs at `--speed` (default 1800) and the same jump happens once no agent seat has
  called the API for `--idle` seconds. This hybrid path is covered by unit tests but was not run end to end here.
- The in-process worker now sleeps until the next event is due in real time instead of a fixed second.

## Known gaps

- Screenshots use headless Edge/Chrome with software GL; Arabic text drew correctly in the shots I looked at
  (map day 1, capital day 7), but check on a real phone as usual.
- Replay recordings are 10 s of the shared replay page; I did not verify each one runs to the end of its fight.
- Scripted personas are crude (the raider wins by default); they exist to make rounds cheap, not to be balanced.
