# Progress

Read this first in a new session, with `CLAUDE.md` and `docs/decisions.md`.

## Milestone 1

| Step                                                    | Status                                     | Branch              |
| ------------------------------------------------------- | ------------------------------------------ | ------------------- |
| 1. Scaffold, lint, tests, CI, first migration           | done                                       | `m1/01-scaffold`    |
| 2. Magic-link login, join a season, capital + 2 regions | done (login not yet tried by a real user)  | `m1/02-join-season` |
| 3. Lazy resources, build/upgrade, timers, queue         | done (UI not yet tried in a browser)       | `m1/03-build-queue` |
| 4. Worker + web push "building finished"                | done (not tried on a real phone yet)       | `m1/04-worker-push` |
| 5. World map (Phaser)                                   | done (not seen in a logged-in browser yet) | `m1/05-world-map`   |
| 5b. Visual overhaul (game shell + painted map)          | done (not tried on a real phone yet)       | `m1/05b-visuals`    |
| 6. Armies: train, march, arrival warning                | done (UI not yet tried in a browser)       | `m1/06-armies`      |
| 7. Battle sim + text reports, capture regions           | done (UI not yet tried in a browser)       | `m1/07-battles`     |
| 8. Daily journal                                        | done (UI not yet tried in a browser)       | `m1/08-journal`     |

**Milestone 1 is finished.** `main` points at the latest finished step. Start each step on a new `m1/0N-…` branch from `main`.

## Milestone 2

**Milestone 2 is finished** (all 7 steps; sim v2 is not yet wired into live fights). Plan and decisions: `docs/m2-plan.md`, `docs/decisions.md`. One fresh session per step, branches `m2/0N-…`.

| Step                                         | Status                                                         | Branch                 |
| -------------------------------------------- | -------------------------------------------------------------- | ---------------------- |
| 1. Kingdom scene (capital grid, visual only) | done (not tried on a real phone yet)                           | `m2/01-kingdom-scene`  |
| 2. Fortifications                            | done (not tried on a real phone yet)                           | `m2/02-fortifications` |
| 3. Garrison & rules                          | done (not tried on a real phone yet)                           | `m2/03-garrison`       |
| 4. Sim v2                                    | done (not wired into live fights)                              | `m2/04-sim-v2`         |
| 5. Replay player                             | done (sample battle; not tried on a real phone)                | `m2/05-replay`         |
| 6. Learning loop                             | done (sandbox attacks only; not tried on a phone)              | `m2/06-learning`       |
| 7. Share                                     | done (real links show M1 text report until live fights use v2) | `m2/07-share`          |

| Kingdom and World Map visual polish | implemented, merged; browser captures pending | `visuals/kingdom-and-map` |

## Milestone 3

**Closed after step 4** (2026-11-21, see `docs/m4-plan.md`). Plan: `docs/m3-plan.md` (capital + outposts, living map, drag to march/defend, region
fields, attack styles, standing orders, feedback). Answer its open decisions first. One fresh session per step,
branches `m3/0N-…`. Playtest with the group after step 2.

| Step                                          | Status                                            | Branch                |
| --------------------------------------------- | ------------------------------------------------- | --------------------- |
| 1. Live sim v2 + capital siege                | done (see docs/m3-step1-demo.md)                  | `m3/01-live-siege`    |
| 2. Living map + drag to march + region card   | done (see docs/m3-step2-demo.md)                  | `m3/02-living-map`    |
| 3. Drag to defend + draw the attack + preview | done (see docs/m3-step3-demo.md)                  | `m3/03-plans`         |
| 4. Region fields                              | done (see docs/m3-step4-demo.md)                  | `m3/04-region-fields` |
| 5. Attack types, formations, standing orders  | after the M4 playtest                             | —                     |
| 6. Doctrine + feedback + guidance             | feedback → M4 step 6; doctrine after the playtest | —                     |
| 7. Everything in the engine                   | → M4 step 5                                       | —                     |

## Milestone 4: looks and feels like a game

**Milestone 4 is finished.** The [plan](m4-plan.md) covers the eight completed steps and closes M3.
[Playtest round 1](playtest/round1.md) records the five-bot run, ranked findings, and proposed fixes.

| Step                          | Status                                                                               | Branch             |
| ----------------------------- | ------------------------------------------------------------------------------------ | ------------------ |
| 1. Art pipeline + UI kit      | done (see docs/m4-step1-demo.md; not tried on a real phone)                          | `m4/01-art`        |
| 2. World map in Tiny Swords   | done (see docs/m4-step2-demo.md; not tried on a real phone)                          | `m4/02-map`        |
| 3. One screen, no website     | done (see docs/m4-step3-demo.md; not tried on a real phone)                          | `m4/03-one-screen` |
| 4. Capital in Tiny Swords     | done (see docs/m4-step4-demo.md; not tried on a real phone)                          | `m4/04-capital`    |
| 5. Move the rest out of React | done (see docs/m4-step5-demo.md; replay moved in step 8)                             | `m4/05-engine-ui`  |
| 6. Feedback and guidance      | done (see docs/m4-step6-demo.md)                                                     | `m4/06-feedback`   |
| 7. Juice                      | done (see docs/m4-step7-demo.md)                                                     | `m4/07-juice`      |
| 8. Replay in Tiny Swords      | done (see docs/m4-step8-demo.md; browser verified with a locally resolved v2 battle) | `m4/08-replay`     |

## Environment

- **Supabase project:** `veqnaetalbqvvdzthuew` (eu-central-1). The Supabase MCP server is set up in `.mcp.json`.
- **`.env`** (git-ignored) has everything filled in. `DATABASE_URL` uses the **session pooler**
  (`aws-0-eu-central-1.pooler.supabase.com:5432`). The direct `db.…` host is IPv6-only, and this machine can't
  reach it.
- **Auth tokens are ES256, verified against the project's JWKS.** No JWT secret is needed.
- **Migrations applied to the project:** `20261120151310_init`, `20261120151318_start_slots`,
  `20261120151340_fk_indexes`, `20261120155204_push`, `20261120170212_armies`, `20261120170651_battles`, `20261120171253_journal`, `20261120174818_fortifications`, `20261120175338_garrison`, `20261120215217_battle_shares`, `20261120232639_live_siege`, `20261121001800_region_fields`, `20261121022317_kingdom_guidance`, `20261121035340_playtest_march_recall`, `20261121041522_playtest_politics`, `20261121071358_pact_renewal`, `20261121073511_late_game_catch_up`, `20261121093459_round3_defence_and_recon`, `20261121172435_capital_deposits`, `20261121190000_popularity` (run by hand in the SQL editor, so not in the migrations list), `20261121203220_resource_sites`, `20261121214305_battle_plan`, `20261121230458_live_battles`, `20261122014414_raids_repair`, `20261122051244_season_lobby`, `20261122054621_settlements`. Written but **not applied**: `20261122094422_capital_builder` (roads table, M6 batch B). When you apply a new one through MCP, rename the local file to the version
  Supabase records.
- **Test season** "موسم التجربة" (`d2f6f337-00d4-487b-a492-285d563e86c1`): 5 players, from 20 Nov 15:17 UTC to
  26 Nov 20:00 UTC.
- **Run:** `.claude/launch.json` has `server` (:3000) and `client` (:5173, which proxies `/api` to the server).
- **Look without logging in:** open `http://localhost:5173/?demo` (dev server only) for fake data on every screen.
- **pnpm 10.12.1** is installed globally. Node 25 on this machine has no corepack.

## Working agreement

- **Save tokens.** Start one fresh session per step and ask all questions in one batch at the start. Filter
  command output down to summaries. Delegate only medium, self-contained coding tasks to cheaper models.
- **A step is finished when** format, lint, typecheck and tests all pass, `docs/decisions.md` is updated, there
  is a demo note in `docs/`, the work is committed on the step branch, and `main` is fast-forwarded to it.

## 2026-11-20 — Milestone 1, step 8 (daily journal)

- `chronicle_entries` table; worker event `daily_journal` (09:00 Cairo, self-rescheduling, idempotent); pushes on publish.
- API `GET /seasons/:id/journals`; client tab الجرنال with a copy-for-WhatsApp button. Formatter in `packages/shared/src/journal`.
- The live test season has its first journal booked for 21 Nov 07:00 UTC. Details in `docs/decisions.md`.

## 2026-11-22 — M6 batch B (capital builder 2.0)

- Build mode, ghost, move, roads, drawn walls and coach marks on the capital. Demo and real-phone checklist: `docs/m6-b-demo.md`; rules and numbers: `docs/decisions.md`; click-through: `apps/worker/scripts/m6b-playtest.mjs`.
- New migration, **not applied yet**: `supabase/migrations/20261122094422_capital_builder.sql` (the `roads` table). Until it is applied, the live server answers road and capital requests with a database error. Apply it, then rename the file to the version Supabase records.

## Where we stopped (2026-11-22, resume Tuesday after the weekly limit resets)

- Merged to main: M5 steps 1–8, UI batches 1–2, mobile polish, M6 batch A (icons, digits), M6 batch B (capital builder
  2.0), and from `docs/gameplay-review.md`: G0 (taps), G1 (maps for 3–20 players, season lobby), G2 (first-day win +
  capital fixes, demolish), G3 (settle/clear expansion), G4 (war card), G5 (region defence on the card).
- **Next first (added 2026-12-01): J1 juice pass on the capital.** User felt the look and motion are weak and asked
  about moving to Unity; decision: stay on Phaser 4 and prove it on one screen first. Scope, capital scene only:
  animated Tiny Swords units (soldiers walk out of the barracks), ambient life (chimney smoke, drifting cloud
  shadows, water shimmer, birds, villagers), day/night tint by Africa/Cairo time with torches during truce hours
  (01:00–09:00), tap feedback (squash/bounce, count-up numbers, parchment unroll, seal stamp, light camera shake),
  Phaser 4 filters (glow on selected building). Done = user tries it on a real phone; if it still feels weak, we
  reopen the engine question with this as evidence. Keep 60 fps on a mid phone; respect reduced-motion.
- Then, on Codex (`gpt-6.2-sol`, briefs in `docs/gameplay-review.md` §5): **G7** one economy (user chose option 1:
  regions produce only through their site), then **G6** mid-season reasons and leader brakes, then **G8** playtest
  with 3, 8 and 20 players (media). Then M6 batch C (defence 2.0) and review 2 batches R1, R4–R12.
- Known gaps: G5 is missing two screenshots (forest ambush, region replay); the war card sheet is too tall at 390 px;
  nothing has been checked on a real phone since the last round of changes.
- All game servers were stopped. Start again with `pnpm playtest:start` / the launch configs.

## 2026-11-22 — Player experience review

- [Player experience review](player-experience-review.md) covers the current game before G7, including mobile captures, flow coverage, and proposed acceptance checks. [Rules evidence](playtest/player-experience/rules-evidence.md) contains independent checks and full scripted seasons with 3, 8, and 20 players.
- The review recommends locking the season result, fixing the catch-up display and mobile war flows, then using G7 and G6 to improve the first session and mid-season decisions. The economy decision in G7 stays recorded in `docs/decisions.md`.
