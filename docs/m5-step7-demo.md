# M5 step 7: watch battles live

Battles now take game time. When the armies meet, the server runs the sim once (same seed, same result), stores the
whole log and schedules a `battle_end` event. Attacker, defender and pact partners can open the running battle and
watch it at the game clock's pace; when it ends the same view is the replay. Shots are 390 px wide, taken with the
headless-Edge approach of `docs/ui-batch1-demo.md` (`?demo&live`, `?demo&live=over`, with the browser clock fixed at
12:00 Cairo, because the real truce hours stop a demo battle's clock).

| Return card row                          | Live pin on the map                |
| ---------------------------------------- | ---------------------------------- |
| ![return card](m5-step7/return-card.png) | ![live pin](m5-step7/live-map.png) |

| A live battle mid-way (15 of 40 min) | The replay after the end                 |
| ------------------------------------ | ---------------------------------------- |
| ![live](m5-step7/live-midway.png)    | ![replay](m5-step7/replay-after-end.png) |

## What changed

- **Duration** (`BATTLE_LIVE` in `config/battle.ts`): field fights 20–40 game minutes, a capital assault 40–90,
  scaled by how many ticks the sim needed. The end time is `addAwakeTime`, so the night truce (01:00–09:00 Cairo)
  pauses the clock. Helpers in `shared/siege/live.ts` (`battleDurationMs`, `battleEndsAt`, `liveProgress`,
  `liveTick`, `partialLog`), tested.
- **Server flow** (`services/battle.ts`): `resolveBattle` now only _starts_ the fight. It stores the battle row
  (`status = 'running'`, full log, `started_at`, `ends_at`, `pending`), schedules `battle_end`, and pushes both sides
  ("الهجوم على عاصمتك بدأ — اتفرج دلوقتي"). `finishBattle` (the `battle_end` handler) applies casualties, capture,
  vassalage, raids and the report push; it does nothing unless the battle is still running, so it is idempotent. A
  second army arriving at a region with a running fight waits for it to end (`deferForRunningBattle`).
- **Nothing leaks.** Every report reader (journal, kingdom view, scores, scouting, guidance, share, playtest
  routes) filters `status = 'done'`. `GET /battles/:id/live` serves the log up to the clock: events up to the
  current tick, no outcome, no losses, undamaged structures, and no `end` event. Only the attacker, the defender
  (or the region's owner) and kingdoms with an active pact with a side get it; everyone else gets 404.
  `KingdomView.liveBattles` lists what you may watch.
- **Client:** `LiveBattle` polls the endpoint every 8 s, `ReplayScene` follows the clock (catching up at 3× if you
  join late, "الآن" jumps to now, scrubbing is limited to what has happened), the HUD shows a pulsing "مباشر"
  badge, game minutes and a frontier mark. When the battle ends the scene swaps in the full log and becomes the
  normal replay.
- **Entry points:** a red pulsing "مباشر · اتفرج" plate on the region (replaces an older report pin), a row in the
  return card, and a "مباشر الآن" card above the tabs on the armies page.
- **Playtests:** `battle_end` is an ordinary scheduled event, so the idle skip and `/dev/next-event` jump to it. The
  playtest routes list only finished battles, so the media recorder replays the full log of each.

## Migration

`supabase/migrations/20261122090000_live_battles.sql` (not applied): `battles.status` (`running`/`done`, default
`done` so old rows stay reports), `started_at`, `ends_at`, `pending jsonb`, and two partial indexes. The coordinator
applies it and renames the file to the recorded version.

## Notes and known limits

- The attacker's army stays `marching` (arrival time in the past) until the fight ends; recall is already refused
  after arrival. The defender's stationed army can still be sent out mid-fight; the result then applies to
  whatever stays.
- A stranger sees nothing, not even the pin. Allies are pact partners at the time they ask.
- Tests: `apps/server/src/live.test.ts` (log computed at start, held until the end, partial logs by time, access
  rules, end applied once), `packages/shared/src/siege/live.test.ts`. Existing server tests wait for the fight to
  end through `test/battles.ts`.
- `apps/worker/src/playtest/bot.test.ts` fails in this worktree because `tsx` is not installed here (unrelated).
- Not tried on a real phone.
