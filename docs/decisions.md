# Decisions log

Choices made while building, with the reason. Newest at the bottom of each section.
**⚠ = a game-rule guess that the group should confirm.** Everything else is technical.

## 2026-11-20 — Milestone 1, step 1 (scaffold)

### Tooling

- **Node 22 LTS** is pinned in `.nvmrc` and in CI. The dev machine has Node 25, which works, but Node 25 is a
  short-lived release.
- **pnpm 10.12.1**, pinned via `packageManager`. Node 25 no longer ships corepack, so on the dev machine it was
  installed with `npm i -g pnpm@10.12.1`. pnpm 10 blocks dependency build scripts by default; `esbuild` is
  allowed in `pnpm-workspace.yaml`.
- **Packages export TypeScript source** (`"exports": "./src/index.ts"`), with no build step for `shared`. Vite
  compiles it for the client and `tsx` runs it for server and worker. `moduleResolution: Bundler` and
  `allowImportingTsExtensions` everywhere. Bundling the server for production is a later problem.
- **Strict TS plus** `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- **ESLint 9 flat config** with `typescript-eslint` strict. In `packages/shared`, `Math.random`, `Date.now`
  and `new Date()` are lint errors, so rules stay pure and deterministic (architecture rules 4 and 7). Time is
  always passed in as `now`.
- **Vitest 3 projects** from the root config. Coverage threshold is 90% on `packages/shared`; CI runs it.
- **CI** (GitHub Actions) runs format check, lint, typecheck and tests with coverage.

### Shared code

- **Time in `shared` is `UtcMillis`** (a number: epoch milliseconds), not `Date`. Numbers are easy to compare,
  serialise and keep deterministic. Adapters convert at the database boundary.
- **`currentAmount` edge rules:**
  - Stock already above the cap (from a gift, plunder, or a lowered cap) is kept, not trimmed. It just stops
    growing.
  - A negative rate (upkeep bigger than production) drains stock to 0 and stops there. The 5%/hour army loss
    when food runs out is handled elsewhere.
  - `now` earlier than `updatedAt` counts as no time passing.
  - The result is not rounded; the UI rounds for display.
- **`settle(state, now)`** folds production into `amount`. Call it before changing a rate or cap, and before
  spending.
- **Build curves come from config parameters, not hand-typed tables.** Cost grows ×1.6 per level (rounded to 5),
  time ×1.84 per level, production ×1.3 per level. With a 120 s base, the castle takes 2 minutes at level 1 and
  about 8 hours at level 10, which matches the GDD. A hand-tuned table can replace the curve later without
  touching logic.
- **Every GDD building and unit is in config**, each tagged with the milestone where it starts to matter. That
  way the balance sheet is complete from day one.

### ⚠ Game-rule guesses (please confirm)

1. **Horses are a stockpiled resource** (a 6th one alongside food, wood, stone, iron and gold). The GDD says
   "5 resources plus population", but it also says pastures produce horses and knights cost horses.
2. **Pastures need a building, the stud farm (مربط خيل),** to produce horses, like farms on plains. The GDD
   lists no building for pastures.
3. **One "mine" building** gives iron on mountains flagged `has_iron`, and gold on gold-mine regions.
4. **Storage cap = max(floor, 12 h × production rate).** CLAUDE.md says the cap is 12 hours of production, while
   the GDD says the storehouse and granary "increase capacity". To make both true:
   - the 12-hour rule sets the cap;
   - storehouse and granary levels raise the _floor_ (+500 per level, starting from 1000), so a small kingdom
     can still save up for a big build;
   - they also raise the share of stock protected from plunder (+4% per level, up to 50%).

   The granary covers food; the storehouse covers everything else.

5. **The capital produces a little of everything on its own** (30 food, 30 wood, 15 stone, 5 iron and 20 gold
   per hour), so a new kingdom is never stuck at zero.
6. **Unit counters are copied from the GDD table as written,** even where it isn't symmetric. For example,
   rams are weak against archers, but archers aren't listed as strong against rams. The battle sim (step 7) will
   decide how to use both lists.
7. **Unit numbers** (attack, defence, HP, speed, costs, training times, upkeep) are all first guesses, sized so
   that spearmen are cheap and fast to train, swordsmen strong and slow, knights the fastest and catapults the
   slowest.
8. **Terrain modifiers:** mountains give +25% defence and −25% march speed; forests give +25% to defending
   archers; crossing a river edge gives −20% speed; the Great Citadel gives +50% defence.

### Database

- **Migrations live in `supabase/migrations/`**, named by timestamp so the Supabase CLI picks them up.
- **Resources are columns on `kingdoms`**: 6 resources × (amount, rate, cap) plus one shared
  `resources_updated_at`. The set of resources is small and fixed, and they are always settled together. Stored
  as `double precision`, so the driver returns JS numbers instead of strings.
- **`players` is per person and `kingdoms` is per person per season.** `players.id` is the Supabase
  `auth.users` id.
- **Every region belongs to a season**: each season gets a fresh map (GDD: the map resets each season).
- **`region_adjacency` stores each edge once**, with `region_a < region_b`, and has a `crosses_river` flag for
  the river slowdown. Composite foreign keys make sure both ends are in the same season.
- **Enum-like columns are `text` with a CHECK** (terrain, building type, statuses), not Postgres enums. Adding a
  value then takes one line, and the values match the `as const` arrays in `shared`.
- **`scheduled_events`:**
  - It uses a `bigint` identity id, so `(fires_at, id)` gives a stable order.
  - It has these columns: `status`, `attempts`, `last_error`, `locked_until` (a crashed worker's row can be
    retried) and a unique `idempotency_key`.
  - It has a partial index on pending rows.
  - pg-boss (step 4) will be the delivery mechanism; this table stays the source of truth for game timing.
- **`build_queue`** stores `cost_paid`, so a cancel can refund exactly. A partial unique index stops the same
  building being queued twice at once. The limit of 2 running builds plus 3 waiting is enforced by the server.
- **`seasons.config`** keeps a snapshot of the balance values a season started with, so changing config never
  rewrites a running season.
- **RLS is on with no policies.** The server and worker use the service role (server-authoritative), so
  clients can't read or write tables directly. Read policies can be added when the client needs them.
