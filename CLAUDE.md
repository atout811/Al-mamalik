# Al-Mamalik (الممالك): project guide for Claude Code

An async strategy game for friend groups. Each group plays in its own **room**, and members talk about it daily on
WhatsApp. Each player owns land on one shared map, gathers resources, expands, raids or occupies other players'
land, sets army formations for auto-chess battles, and makes (and breaks) treaties. Seasons last 7 days by default (14 or 21 optional). Nobody
has to be online at the same time as anyone else.

> `CLAUDE.md` (Claude Code) and `AGENTS.md` (Codex) must say the same thing. When you edit one, edit the other.
> Gemini reads `AGENTS.md` too (set in `.gemini/settings.json`), so it needs no instruction file of its own.

## Read these first (the only design sources)

| File                           | What it holds                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `docs/GDD.md`                  | **Game rules, v2** (Egyptian Arabic). Read it before touching any rule.                                   |
| `docs/visual-language.md`      | **Binding look**: style, palette, typography, component list, motion. Read it before touching any screen. |
| `docs/progress.md`             | Where we are, what's next, environment, working agreement. Read it at the start of every session.         |
| `docs/al-mamalik-version-2.md` | **الممالك Version 2** ideas, owners, decision status and delivery status for the next season.             |
| `docs/decisions.md`            | Small decisions made while building, newest last.                                                         |
| `docs/playtest.md`             | How to run the local playtest harness.                                                                    |
| `docs/m4-assets.md`            | Where each art and sound asset came from, and its licence.                                                |
| `docs/characters/`             | The 7 battle characters: names, roles, counters, skills, terrain modifiers, and the character art style.  |

Everything in `docs/archive/` is **history**: the v1 design, and finished work moved out of `docs/progress.md`. Don't follow it, don't
cite it as current, and don't resume old step lists (M1–M6, G0–G8, J1, review batches).

## Design rules we check every decision against

1. People and politics matter more than numbers.
2. Every decision has weight and a cost.
3. Nobody is punished for having a job and a life (12h storage cap, instant attack warning with attacks taking 1–3h, 1h protection after every battle, night truce 02:00–09:00 Cairo with no battles between players, absence shield).
4. Whoever falls behind always has a way back (protected core of capital + 2 starting regions, dynamic market pricing, catch-up bonuses; vassalage/new capital deferred).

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
- **Art:** painted Arabian Dawn style everywhere (see `docs/visual-language.md` and `docs/m4-assets.md`);
  on-screen Tiny Swords art has been replaced. No paid packs unless the user decides otherwise.

## Architecture rules (do not break these)

1. **Server-authoritative.** The client sends commands (`build`, `train`, `march`, `set_formation`,
   `propose_treaty`…). The server validates them against the rules in `shared` and persists. The client never
   decides outcomes.
2. **Lazy resources.** Store `amount`, `rate_per_hour`, `cap`, `updated_at`. Current value =
   `min(cap, amount + rate × elapsed)`. Never tick resources on a loop. One stockpile per kingdom; cap = 12 hours
   of production.
3. **Everything timed is a scheduled event.** A `scheduled_events` row with `fires_at`, `type`, `payload`.
   The worker processes due events in `fires_at` order, idempotently (safe to retry). A battle resolves when the army
   arrives; one that would land in the night truce (02:00–09:00 Africa/Cairo) is fought at 09:00. There is no daily
   clash hour (owner decision, 2026-12-18). Production and building run all the time.
4. **Seeded battle simulator (Tactical Ranks `sim_version: 15`).** `simulateCombatRanks` (`sim_version: 15`, up to
   100v100 soldiers in 1–8 squads on a 400×540 vertical field with 4 hybrid spatial terrains, owner decision
   2026-12-21) is the active combat system for all new battles, previews, bandits, and ruins — Hex
   (`sim_version: 11/12`) stays read-only for historical replays, and legacy V1–V5 / V6x (`sim_version: 10`) have
   been removed and must not be revived. Same input and seed always give the same output. The server draws a fresh
   secret seed when the battle fires, runs the sim once, and stores the seed and log. The client only replays the log.
   Luck comes only from the seed, within `docs/GDD.md` §8 limits. No `Math.random()` in `shared`.
   - **Temporary code naming note:** many active code files, types, and flags still contain `V6` in their internal
     names (e.g. `v6Units.ts`, `formationV6.ts`, `upgradeCardV6.ts`, `combatV6`). These ARE the active combat &
     season system (including kingdom-wide unit upgrades `1 → 4`, protected core, and objective scoring) —
     never treat them as deleted legacy code, and never use `V1`–`V6` labels in docs or player-facing text. Renaming
     internal `*V6*` code identifiers is deferred.
5. **The map is a graph.** `regions` + `region_adjacency`. Supply lines = graph search from the capital.
   Fog of war = per-player last-seen snapshot of each region.
6. **All time is UTC in the database.** Convert to Africa/Cairo only for the truce hours and display.
7. **Config, not constants.** Unit stats, build times, costs, luck values and point values live in
   `packages/shared/config/*.ts`, so balance changes never touch logic.
8. **Rooms own everything.** Seasons, players, maps and the chronicle all hang off a `room`.

## Core data model (v2 target)

`rooms`, `room_members`, `seasons`, `players`, `kingdoms`, `regions`, `region_adjacency`, `region_sites`
(resource site, stars, building level), `region_slots` (free-slot buildings), `build_queue`, `garrisons`,
`armies`, `formations` and `formation_templates`, `scheduled_events`, `battles` (seed + `log jsonb`), `treaties`,
`caravans`, `scouting_reports`, `chronicle_entries`, `push_subscriptions`.
Change the schema through SQL migrations in `supabase/migrations/`, step by step.

## How we work

- Start of every session: read `docs/progress.md`, especially the latest **Current handoff** at the top.
  Run `git status --short` and inspect the existing diffs before editing; assume another agent may have left
  uncommitted work. Do not restart a completed step or blindly follow historical plans.
- For **الممالك Version 2** or next-season work, every agent must then read `docs/al-mamalik-version-2.md`
  before reviewing, designing or implementing. Use the item ID to coordinate scope and ownership. Editing
  agents update only their item and its status. Read-only reviewers report back to the main session.
  Keep proposals distinct from Hesham's approvals. Keep technical checkpoints in `docs/progress.md`,
  confirmed decisions in `docs/decisions.md` and approved rules and visuals in their existing guides.
- Before pausing or handing off to another assistant, update that handoff in `docs/progress.md`: objective,
  actual implementation vs experiments, relevant paths and commands, test results, open blockers/decisions,
  exact next step, and branch/commit state. Keep it concise and current; move finished, released entries unchanged to
  `docs/archive/progress-YYYY-MM.md`.
  Record only user-approved design decisions in `docs/decisions.md` and the applicable GDD/visual-language
  section; never promote a candidate to an approved rule by documenting it. No separate handoff files.
- **Branches (owner decision, 2026-12-30):** `main` is the main branch. Start every branch and worktree from `origin/main`
  and merge finished work into `main`. `codex/deploy-playtest` is only what the hosting builds: never check it out or
  commit on it. To release, on the owner's word, run `git push origin main:codex/deploy-playtest` (fast-forward only,
  never forced). Keep the main folder on `main` with no uncommitted work, and do features in a worktree. Remove the
  worktree and its branch once they are merged.
- Small steps: one feature per branch/PR, each ending with passing tests and a short demo note in the PR, not a
  new file in `docs/`.
- **Patch notes for important changes only (owner decision, 2026-12-24, narrows 2026-12-15):** a change that matters to
  players and affects the game must add its patch note in the same branch, before it is merged to `main`.
  Small fixes (such as a scroll that counted as a tap) get no entry. Add an
  entry at the top of `PATCH_NOTES` in `apps/client/src/updates/patchNotes.ts` with a new unique `id` and the Cairo
  date. Never reuse or edit the `id` of a released entry: players would not see the new note. Say exactly what
  changed for the player, in short, plain Egyptian Arabic, with real numbers when a number changed; no internal
  names and nothing that is not in this update. Write ASCII digits (the sheet converts them). Changes players
  cannot notice (docs, tests, refactors, tooling) get no entry either; say so in the handoff.
- When a game rule is unclear, check `docs/GDD.md`. If it's still unclear, ask instead of guessing, and note the
  decision in `docs/decisions.md`.
- When a screen needs something `docs/visual-language.md` doesn't cover, propose the addition to the user first.
- One visual identity across agents (2026-12-12). Read "Shared identity across agents" in that guide before
  designing, including battle planning and replay. Reuse the shared Phaser kit. Flag cross-screen changes
  to the other owner before modifying shared defaults. The visual refresh includes shared soldiers, terrain,
  map art and motion. Defer battle and formation map assembly to the combat agent, who owns planning,
  formations, battles, replays and results.
- Mobile-first (360–430px wide), Arabic RTL from day one.
- Don't create new top-level docs. Update the files in the table above.
- Never discard uncommitted changes you didn't make (`git checkout -- <file>`, `git restore`, `git stash drop`):
  other sessions and the user may share this checkout. Ask first.

## Documentation guardrails and session checkpoints

- **Autonomous continuation (owner decision, 2026-12-04):** continue through verified checkpoints and independent
  approved work without asking the owner to say “continue”. Report results, decisions, and remaining work.
  Pause only for a material unapproved design decision, required authorization, or a concrete blocker;
  existing design approval and documentation gates remain binding.

These files are shared state across Codex, Claude Code and concurrent sessions. Treat them as protected project
records, not scratchpads. Review agents are read-only; the main session records their verified findings.

- **Mandatory checkpoint:** whenever a session completes a meaningful, verified piece of work, record it in
  `docs/progress.md` immediately, before starting the next piece or ending the session. Do not wait for a commit.
  Include the date, scope, exact behavior changed, relevant files, verification commands/results, and what is still
  open. Append a short durable milestone in the relevant history section and refresh **Current handoff**.
  A partially completed or blocked step belongs in the handoff as such, never as a completed milestone.
- **Critical self-review (owner decision, 2026-12-23).** Give every result at least two distinct critical reviews
  before presenting it. First inspect the work itself against the request and references, actively looking for
  errors and implausible details. Then test how the result works in its intended context and compare with the
  current version where relevant. Fix defects and recheck the revised result. If a check is blocked, state
  what remains unverified. For animation inspect individual poses and transitions, then watch the complete loop
  at playback speed and game scale. A successful render alone establishes only that the output was produced.
- **Evidence gate:** write durable facts only (implemented code, observed behavior, reproducible simulation,
  explicit user decision). Label proposals, hypotheses and incomplete validation clearly. A passing unit test is
  not proof of mobile usability or fun. If nothing meaningful changed, do not edit docs just to mark a session.
- **Document ownership:** `progress.md` records work and handoff; `decisions.md` is append-only for confirmed
  decisions (new entries supersede earlier ones explicitly); `GDD.md` and `visual-language.md` change only for
  explicitly approved rule/design changes; `AGENTS.md` and `CLAUDE.md` change together only for an explicit
  workflow/instruction decision; `playtest.md` and `m4-assets.md` change only for verified relevant facts.
  Archive files are immutable unless the user explicitly requests archival maintenance.
- **Small, targeted edits only:** re-read the latest target section and its diff immediately before editing.
  Preserve existing decisions, unrelated text, dates, headings and other sessions' changes. Do not regenerate,
  clear, replace, reorganize, reformat or summarize away whole core documents; do not create parallel design
  sources. Only revise the specific current handoff or section affected by a verified change.
- **Concurrent edits:** if another session changed the same section, incorporate non-conflicting facts without
  overwriting them. If facts or decisions conflict, keep both recorded and ask the director; never silently
  resolve the conflict. If the file has changed again since reading, re-read and retry the narrow edit.
- **Before ending:** inspect the documentation diff (`git diff -- docs AGENTS.md CLAUDE.md`) and
  `git diff --check`. Verify only intended changes, both instruction files still say the same thing, and
  no prior decisions or completed milestones were lost. Report the checkpoint location and any unresolved
  verification. Do not commit, merge or discard shared changes without authorization.

## Design review team (user decision, 2026-12-04)

Hesham is the human owner and final approver. The AI game-director owns the creative vision, priorities and
design recommendations; it defines review objectives and synthesizes cross-reviewed evidence. The main session
is the orchestrator: it picks the reviewers a task
needs, gives each a clear scope, collects their findings and brings the user one decision brief. Reviewers live in
`.claude/agents/*.md` (Claude Code), `.codex/agents/*.toml` (Codex) and `.gemini/agents/*.md` (Gemini, added
2026-12-09); the three sets must say the same thing. Each reviewer has a "Craft checks" section adapted from
public MIT game-dev skills (user decision, 2026-12-09); project rules override anything those skills say.

| Agent             | Covers                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| `game-director`   | Creative direction, priorities, cross-review synthesis, acceptance criteria and decision recommendations |
| `game-designer`   | Core loop, decisions, politics, comeback, boredom, emergent stories                                      |
| `combat-designer` | Auto-chess depth, luck, units and counters, arena, soldier look, battle prep, replay, result             |
| `art-director`    | Screens, visual identity, assets, mobile usability, game feel                                            |
| `playtester`      | Plays the real client and bot CLI; screenshots, bot seasons, sims, regressions                           |
| `cross-reviewer`  | Challenges the others' proposals: conflicts, evidence, complexity, decided rules                         |

Flow: AI game-director sets the objective → independent review (only the agents the task needs) → one cross-review
round → AI game-director synthesizes the recommendation → decision brief to the human owner
(problem, evidence, proposal, alternatives, disagreements, cost, risks, playtest plan) → **stop until the user
approves** → implementation on a branch → `playtester` checks it through the real UI → record the outcome.

- The AI game-director and reviewers are read-only. They return findings to the main session and never edit
  code, config or docs. The AI game-director cannot approve new rules or designs on Hesham's behalf.
- If the native Codex game-director definition is unavailable, the orchestrator may delegate a read-only
  game-director using the canonical instructions in `.claude/agents/game-director.md`.
- Findings go into the open "Design review" section of `docs/progress.md`; approved rules go into
  `docs/decisions.md` and `docs/GDD.md`. No new docs files for reviews.
- Every claim is tagged observed, simulated, hypothesis or needs real friends. Sims prove balance, not fun.
- Cheaper models per agent (user decision, 2026-12-04): reviewers run on Sonnet (game-director at high effort,
  the rest at medium), `playtester` on Haiku at low effort; Codex mirrors set the same reasoning effort;
  Gemini mirrors inherit the session model.
  Prototype code and simulation sweeps go to a Sonnet `general-purpose` agent. The main session keeps
  orchestration, final review of briefs and everything sent to the owner.
- Use the fewest agents that cover the task: a bug fix needs none, a screen needs `art-director`, a battle rule
  change needs `combat-designer` + `cross-reviewer` + `playtester`, a whole-game review needs all five.

## Engine for everything (user decision, 2026-11-21; still in force)

The game must never feel like a website. Every screen, including login, settings, the journal, menus, cards, lists,
the score bar and dialogs, is a Phaser scene or in-game UI built from the components in `docs/visual-language.md`.
It is never HTML panels or forms. Actions happen by touching the world: tap a region to open its card, drag
fighters onto the formation board, drag an army along a road to march. The only DOM allowed is a native input the
browser must own (email field, clipboard copy, push permission), and it must be overlaid and styled as part of the
scene. Arabic text in Phaser uses `rtl: true` and must be checked on a real phone, because the preview pane does
not draw Phaser text.
