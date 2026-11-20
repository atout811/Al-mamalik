# Al-Mamalik (الممالك) — project guide for Claude Code

An async strategy game for one friend group (10–15 players, ages 28+) who talk about it daily in a WhatsApp group.
Each player builds a kingdom on one shared map, gathers resources, raises armies and fortifications, and makes
(and breaks) treaties. Seasons last 21 days. Nobody has to be online at the same time as anyone else.

**The full game design lives in `docs/GDD.md` (Egyptian Arabic). Read it before touching game rules.**
All numbers in the GDD are first-pass values; they live in config, never hard-coded in logic.

## Design rules we check every decision against

1. People and politics matter more than numbers.
2. Every decision has weight and a cost.
3. Nobody is punished for having a job and a life (12h storage cap, 3h guaranteed warning, night truce, absence shield).
4. Whoever falls behind always has a way back (vassalage, rebellion, catch-up bonuses).

## Stack (decided)

- **Language:** TypeScript everywhere, strict mode.
- **Monorepo:** pnpm workspaces.
  - `packages/shared` — game rules, config tables, types, battle simulator. Pure functions, no I/O.
  - `apps/server` — HTTP API (Fastify) that validates commands and writes state.
  - `apps/worker` — processes due scheduled events (pg-boss on Postgres).
  - `apps/client` — Vite PWA. **The whole interface is drawn in Phaser 4** (see "Engine for everything" below).
    React is only a thin shell: boot, the Phaser canvas, and native inputs the browser must own (text/email
    fields, clipboard, push permission), styled to match the game.
- **Database:** Postgres (Supabase for hosting + auth). Migrations in SQL, checked into the repo.
- **Notifications:** Web Push via service worker. On iPhone it only works after "Add to Home Screen" (iOS 16.4+), so the client shows an install prompt.
- **Tests:** Vitest. `packages/shared` must have high test coverage; the battle sim gets golden-file tests.

## Architecture rules (do not break these)

1. **Server-authoritative.** The client sends commands (`build`, `train`, `march`, `propose_treaty`…). The server
   validates against the rules in `shared` and persists. The client never decides outcomes.
2. **Lazy resources.** Store `amount`, `rate_per_hour`, `cap`, `updated_at`. Current value =
   `min(cap, amount + rate × elapsed)`. Never tick resources on a loop. Cap = 12 hours of production.
3. **Everything timed is a scheduled event.** A `scheduled_events` row with `fires_at`, `type`, `payload`.
   The worker processes due events in `fires_at` order, idempotently (safe to retry). Truce hours (01:00–09:00
   Africa/Cairo) shift army/battle/siege times; production and building continue.
4. **Deterministic battle simulator.** `simulateBattle(attacker, plan, defender, defenceRules, seed) → { result, log }`.
   Same input + seed = same output, always. The server runs it once and stores the log; the client replays the log.
   Luck is at most ±5%, drawn from the seed. No `Math.random()` in `shared`.
5. **The map is a graph.** `regions` + `region_adjacency`. Supply lines = graph search from the capital.
   Fog of war = per-player last-seen snapshot of each region.
6. **All time is UTC in the database.** Convert to Africa/Cairo only for truce hours and display.
7. **Config, not constants.** Unit stats, build times, costs, point values live in `packages/shared/config/*.ts`
   so balance changes never touch logic.

## Core data model (first cut)

`seasons`, `players`, `kingdoms`, `regions`, `region_adjacency`, `buildings`, `build_queue`, `armies`,
`scheduled_events`, `battles` (with `log jsonb`), `treaties`, `trade_offers`, `caravans`, `heroes`, `spies`,
`chronicle_entries`, `push_subscriptions`.

## Milestone 1 — the smallest playable loop

Goal: 4–5 friends can play a one-week test season with text-only battle reports.

1. Repo scaffold, lint, tests, CI; Supabase project; first migrations.
2. Login (magic link), join a season, get a capital + 2 regions.
3. Resources grow lazily; build/upgrade farm, woodcutter, quarry, mine, houses, storage with timers and a queue.
4. Worker processes build completions; web push "building finished".
5. World map (Phaser): regions coloured by owner, neutral regions with bandits.
6. Train spearmen/archers/swordsmen; march an army along the graph; 3h minimum march; arrival warning push.
7. Battle sim (no siege, no heroes yet) + text battle report; capture neutral or enemy regions.
8. Daily journal at 09:00 with a "copy for WhatsApp" button.

Out of scope for M1: animated replays, defence grid, heroes, spies, treaties beyond non-aggression, market.

## How we work

- **Start of every session: read `docs/progress.md`** (current step, environment, working agreement).

- Small steps: one feature per branch/PR, each ending with passing tests and a short demo note.
- When a game rule is unclear, check `docs/GDD.md`; if still unclear, ask instead of guessing, and note the decision in `docs/decisions.md`.
- Keep the UI mobile-first (360–430px wide), Arabic RTL-ready from day one (`dir="rtl"`).
- Never discard uncommitted changes you didn't make (`git checkout -- <file>`, `git restore`, `git stash drop`):
  other sessions and the user may share this checkout. Ask first.

## Engine for everything (user decision, 2026-11-21)

The game must never feel like a website. Every screen, including login, settings, the journal, menus,
cards, lists, the score bar and dialogs, is a Phaser scene or in-game UI (parchment, seals, icons, motion),
not HTML panels or forms. Actions happen by touching the world (tap a plot to build, soldiers walk out of the
barracks, drag an army to march) rather than filling a form. The only DOM allowed is a native input the
browser must own (email field, clipboard copy, push permission), and it must be overlaid and styled as part of
the scene. Arabic text in Phaser uses `rtl: true` and must be checked on a real phone, because the preview
pane does not draw Phaser text.
