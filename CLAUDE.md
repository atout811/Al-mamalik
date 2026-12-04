# Al-Mamalik (الممالك): project guide for Claude Code

An async strategy game for friend groups. Each group plays in its own **room**, and members talk about it daily on
WhatsApp. Each player owns land on one shared map, gathers resources, expands, raids or occupies other players'
land, sets army formations for auto-chess battles, and makes (and breaks) treaties. Seasons last 21 days. Nobody
has to be online at the same time as anyone else.

> `CLAUDE.md` (Claude Code) and `AGENTS.md` (Codex) must say the same thing. When you edit one, edit the other.

## Read these first (the only design sources)

| File                      | What it holds                                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `docs/GDD.md`             | **Game rules, v2** (Egyptian Arabic). Read it before touching any rule.                                   |
| `docs/visual-language.md` | **Binding look**: style, palette, typography, component list, motion. Read it before touching any screen. |
| `docs/progress.md`        | Where we are, what's next, environment, working agreement. Read it at the start of every session.         |
| `docs/decisions.md`       | Small decisions made while building, newest last.                                                         |
| `docs/playtest.md`        | How to run the local playtest harness.                                                                    |
| `docs/m4-assets.md`       | Where each art and sound asset came from, and its licence.                                                |

Everything in `docs/archive/` is **history**, written before the v2 reset (2026-12-01). Don't follow it, don't
cite it as current, and don't resume old step lists (M1–M6, G0–G8, J1, review batches).

## Design rules we check every decision against

1. People and politics matter more than numbers.
2. Every decision has weight and a cost.
3. Nobody is punished for having a job and a life (12h storage cap, 3h guaranteed warning, battles only at the 21:00 daily clash, absence shield).
4. Whoever falls behind always has a way back (new capital, vassalage and rebellion, catch-up bonuses).

Also decided in v2: no cap on session length or on the number of decisions per visit. Playing longer gives more
tactical options, never more resources. There is no capital city-builder: all building happens on map regions.

## Stack (decided)

- **Language:** TypeScript everywhere, strict mode.
- **Monorepo:** pnpm workspaces.
  - `packages/shared`: game rules, config tables, types, battle simulator. Pure functions, no I/O.
  - `apps/server`: HTTP API (Fastify) that validates commands and writes state.
  - `apps/worker`: processes due scheduled events (pg-boss on Postgres).
  - `apps/client`: Vite PWA. **The whole interface is drawn in Phaser 4** (see "Engine for everything" below).
    React is only a thin shell: boot, the Phaser canvas, and native inputs the browser must own.
- **Database:** Postgres (Supabase for hosting + auth). Migrations in SQL, checked into the repo.
- **Notifications:** Web Push via service worker. On iPhone it only works after "Add to Home Screen" (iOS 16.4+).
- **Tests:** Vitest. `packages/shared` must have high test coverage; the battle sim gets golden-file tests.
- **Art:** the free Tiny Swords pack only (see `docs/visual-language.md`). Missing pieces are drawn in the same
  style. No paid packs unless the user decides otherwise.

## Architecture rules (do not break these)

1. **Server-authoritative.** The client sends commands (`build`, `train`, `march`, `set_formation`,
   `propose_treaty`…). The server validates them against the rules in `shared` and persists. The client never
   decides outcomes.
2. **Lazy resources.** Store `amount`, `rate_per_hour`, `cap`, `updated_at`. Current value =
   `min(cap, amount + rate × elapsed)`. Never tick resources on a loop. One stockpile per kingdom; cap = 12 hours
   of production.
3. **Everything timed is a scheduled event.** A `scheduled_events` row with `fires_at`, `type`, `payload`.
   The worker processes due events in `fires_at` order, idempotently (safe to retry). All battles of a day resolve together
   at the daily clash (21:00 Africa/Cairo); production and building run all the time.
4. **Seeded battle simulator.** `simulateBattle(attacker, defender, arena, seed) → { result, log }`. Same input
   and seed always give the same output. The server draws a fresh secret seed when the battle fires, runs the sim
   once, and stores the seed and log. The client only replays the log. Luck comes only from the seed, in the forms
   and amounts set in `docs/GDD.md` §8. No `Math.random()` in `shared`.
5. **The map is a graph.** `regions` + `region_adjacency`. Supply lines = graph search from the capital.
   Fog of war = per-player last-seen snapshot of each region.
6. **All time is UTC in the database.** Convert to Africa/Cairo only for the clash hour, cutoffs and display.
7. **Config, not constants.** Unit stats, build times, costs, luck values and point values live in
   `packages/shared/config/*.ts`, so balance changes never touch logic.
8. **Rooms own everything.** Seasons, players, maps and the chronicle all hang off a `room`.

## Core data model (v2 target)

`rooms`, `room_members`, `seasons`, `players`, `kingdoms`, `regions`, `region_adjacency`, `region_sites`
(resource site, stars, building level), `region_slots` (free-slot buildings), `build_queue`, `garrisons`,
`armies`, `formations` and `formation_templates`, `scheduled_events`, `battles` (seed + `log jsonb`), `treaties`,
`caravans`, `scouting_reports`, `chronicle_entries`, `push_subscriptions`.
The current schema predates v2. Change it through migrations, step by step.

## How we work

- Start of every session: read `docs/progress.md`.
- Small steps: one feature per branch/PR, each ending with passing tests and a short demo note in the PR, not a
  new file in `docs/`.
- When a game rule is unclear, check `docs/GDD.md`. If it's still unclear, ask instead of guessing, and note the
  decision in `docs/decisions.md`.
- When a screen needs something `docs/visual-language.md` doesn't cover, propose the addition to the user first.
- Mobile-first (360–430px wide), Arabic RTL from day one.
- Don't create new top-level docs. Update the files in the table above.
- Never discard uncommitted changes you didn't make (`git checkout -- <file>`, `git restore`, `git stash drop`):
  other sessions and the user may share this checkout. Ask first.

## Design review team (user decision, 2026-12-04)

The user is the game director and decides. The main session is the orchestrator: it picks the reviewers a task
needs, gives each a clear scope, collects their findings and brings the user one decision brief. Reviewers live in
`.claude/agents/*.md` (Claude Code) and `.codex/agents/*.toml` (Codex); the two sets must say the same thing.

| Agent             | Covers                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `game-designer`   | Core loop, decisions, politics, comeback, boredom, emergent stories                          |
| `combat-designer` | Auto-chess depth, luck, units and counters, arena, soldier look, battle prep, replay, result |
| `art-director`    | Screens, visual identity, assets, mobile usability, game feel                                |
| `playtester`      | Plays the real client and bot CLI; screenshots, bot seasons, sims, regressions               |
| `cross-reviewer`  | Challenges the others' proposals: conflicts, evidence, complexity, decided rules             |

Flow: independent review (only the agents the task needs) → one cross-review round → decision brief to the user
(problem, evidence, proposal, alternatives, disagreements, cost, risks, playtest plan) → **stop until the user
approves** → implementation on a branch → `playtester` checks it through the real UI → record the outcome.

- Reviewers are read-only. They return findings to the main session and never edit code, config or docs.
- Findings go into the open "Design review" section of `docs/progress.md`; approved rules go into
  `docs/decisions.md` and `docs/GDD.md`. No new docs files for reviews.
- Every claim is tagged observed, simulated, hypothesis or needs real friends. Sims prove balance, not fun.
- Use the fewest agents that cover the task: a bug fix needs none, a screen needs `art-director`, a battle rule
  change needs `combat-designer` + `cross-reviewer` + `playtester`, a whole-game review needs all five.

## Engine for everything (user decision, 2026-11-21; still in force)

The game must never feel like a website. Every screen, including login, settings, the journal, menus, cards, lists,
the score bar and dialogs, is a Phaser scene or in-game UI built from the components in `docs/visual-language.md`.
It is never HTML panels or forms. Actions happen by touching the world: tap a region to open its card, drag
squads onto the formation board, drag an army along a road to march. The only DOM allowed is a native input the
browser must own (email field, clipboard copy, push permission), and it must be overlaid and styled as part of the
scene. Arabic text in Phaser uses `rtl: true` and must be checked on a real phone, because the preview pane does
not draw Phaser text.
