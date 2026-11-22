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

## 2026-11-20 — Milestone 1, step 2 (login, join a season, capital + 2 regions)

### ⚠ Game-rule guesses (please confirm)

1. **The map is generated when a season is created**, sized for the number of players the admin expects
   (3–16). It has 6 regions per player plus the Great Citadel. Each player gets the same "wedge", rotated
   around the centre:
   - an inner rich region next to the citadel;
   - a middle neutral region;
   - a frontier region shared with the next player;
   - the capital, with one starting region in front of it and one behind it.

   Every capital is the same number of hops from the citadel, and 2 hops from the nearest other capital. No
   player's starting land touches another player's.

2. **Every player starts with one plains and one forest region** besides the capital (which is plains). So
   everyone can farm and cut wood from day one. Stone and iron mean taking neutral land, which is what the GDD
   wants the first days to be about.
3. **Terrain spread:**
   - Gold mines go in the inner ring, about one per 3 players.
   - Frontier regions alternate between mountain (stone, no iron) and riverbank.
   - Mountains in the middle and inner rings have iron.
   - Every edge that touches a riverbank counts as a river crossing.
4. **Joining:**
   - Players can join while a season is pending or running, until it ends.
   - Slots fill in "spread" order, so the first players to join are spaced out around the map instead of
     sitting next to each other.
   - A free slot whose land someone has already captured is skipped.
5. **Joining early earns nothing.** The production clock starts at the season start or at join time, whichever
   is later.
6. **Bandits sit on every neutral region**, with more of them towards the centre:
   - frontier: 15 spearmen and 6 archers;
   - Great Citadel: 150 spearmen, 120 swordsmen and 120 archers;
   - gold mines ×1.5, ruins ×1.25.

   Unclaimed start slots get 8 spearmen, and the bandits are cleared when a player claims the slot.

7. **Kingdom names are 2–24 characters and unique within a season.** Display names are 1–40 characters.
8. **The UI uses Latin digits** (1,234, not ١٬٢٣٤) with Arabic month and day names. It's a one-line change in
   `apps/client/src/format.ts` if the group prefers Arabic digits.

### Technical

- **Seeded RNG in `shared`:** mulberry32, with a cyrb53 hash to turn seed strings into numbers. The map seed is
  stored in `seasons.map_seed`, so a season's map can be regenerated exactly.
- **Cairo time:**
  - It's converted with `Intl`. Egypt brought back summer time in 2023, so the offset is +2 or +3, never
    hard-coded.
  - A season ends on its last local day at 22:00.
  - The admin CLI takes `--days` (7 for the test season, 21 by default).
- **Seasons are created with an admin CLI (`pnpm --filter @mamalik/server season:create`), not an API.** That
  way there's no admin role to secure yet.
- **Auth:** the client signs in with a Supabase magic link and sends the access token as a bearer token. The
  server checks it against the project's JWKS. If `SUPABASE_JWT_SECRET` is set (projects still on the legacy
  shared secret), it checks HS256 against that secret instead. The token's `sub` becomes `players.id`.
- **Profile first:**
  - Supabase knows only the email address, so `PUT /me` creates the `players` row with a display name.
  - Joining a season without a profile returns `profile_required`.
- **API errors are `{ error: code }`**, with the codes listed in `shared/commands.ts`. The client maps them to
  Egyptian Arabic messages. Another player's kingdom returns 404, not 403, so its id reveals nothing.
- **Command bodies are checked with zod schemas in `shared`.** The client uses the same schemas to validate
  forms. Names are NFC-normalised and whitespace is collapsed.
- **Joining is one transaction that locks the season row**, so simultaneous joins to the same season run one
  after another. Unique-constraint violations are mapped to `already_joined` and `name_taken` as a backstop.
- **The database adapter is a small interface** (`query` and `transaction`):
  - production uses node-postgres;
  - tests use PGlite (Postgres in WebAssembly) with every migration in `supabase/migrations` applied.

  So CI tests the real schema without a database service.

- **The server never reads the clock directly.** `now` is injected, so tests can move time. API responses
  include `serverNow`, and the client uses it to correct its own clock when it shows resources ticking up.
- **One root `.env`** serves the server, the CLI and the Vite client (`envDir: '../..'`). Only `VITE_*`
  variables reach the browser. `.env.example` lists them all.
- **In development, Vite proxies `/api` to the server on :3000**, so there's no CORS setup yet. A production
  deploy will need either CORS or the same origin.

### Supabase project setup (2026-11-20)

- **The migrations were applied through the Supabase MCP server.** The local files were renamed to the
  versions Supabase recorded (`20261120151310_init`, `20261120151318_start_slots`, `20261120151340_fk_indexes`),
  so the CLI and the project agree on history. New migrations get their version from whatever applies them
  first; rename the local file to match.
- **`fk_indexes`** adds covering indexes for the 7 foreign keys the performance advisor flagged.
- **The advisor's "RLS enabled, no policy" notes are intentional** (see the step 1 notes). Only the server's
  database connection touches the tables.
- **The project signs access tokens with ES256 keys** published at `/auth/v1/.well-known/jwks.json`. The server
  verifies against that URL, so `SUPABASE_JWT_SECRET` stays empty.
- **The client uses the modern publishable key** (`sb_publishable_…`), not the legacy anon JWT.

## 2026-11-20 — Milestone 1, step 3 (build, upgrade, timers, queue)

### ⚠ Game-rule guesses (please confirm)

1. **Costs are paid when you queue, not when the build starts.** A waiting build therefore holds its resources.
2. **Cancelling refunds 100%**, for both a waiting and a running build. The refund can push stock above the cap
   (kept, never trimmed). If this gets abused, lower it in one place (`cancelBuild`).
3. **Every building except the castle is capped at the castle's level.** A new building starts at level 1, so the
   castle must be level 1 or more (it starts at 1). Upgrading anything to level 2 needs castle 2.
4. **Only milestone-1 buildings can be built** (`ACTIVE_MILESTONE` in `shared`): castle, houses, storehouse,
   granary, farm, woodcutter, quarry, mine, barracks, archery range. The rest stay in config until their milestone.
5. **Production buildings need the right terrain:** farm on plains/river, woodcutter on forest, quarry on mountain,
   mine on an iron mountain or a gold mine. Houses, storage and military buildings go in the capital only; farms
   and the like never go in the capital.
6. **Building waits for the season to start**, and stops when it ends (`season_not_started`, `season_closed`).
7. **Build timers ignore the night truce** (GDD: production and building continue).

### Technical

- **`planBuild` (shared) is the one place that decides if a build is legal.** The server uses it to enforce, and
  the client uses it to grey out buttons and say why. Affordability is checked separately by the server after it
  settles resources.
- **`deriveEconomy` (shared) computes rates, caps and population cap** from owned regions and finished buildings.
  The server writes the result into the kingdom row when a build completes. Base capital production counts; so do
  storehouse/granary floors (+500 per level) and houses (+40 population per level).
- **Completion is processed lazily as well as by the worker.** `processDueEvents(db, now, { kingdomId? })` runs due
  `scheduled_events` in `fires_at` order. The API calls it for the kingdom before every read and build command, so
  results are right even if no worker is running. Step 4 will call the same function from the worker (and add
  the push notification).
- **Late processing is exact.** A finished build changes the economy from its `completes_at`, not from the time
  someone looked: resources are settled up to `completes_at` with the old rates, the new rates apply after, and
  the next waiting build starts at that moment. A test covers a build discovered 10 days late.
- **Idempotent handlers.** `build_complete` does nothing unless the queue entry is still `in_progress`, and the
  event row is only marked done once. No lock is taken on the event row. Every command and handler locks the
  kingdom row first, so they can't deadlock.
- **Queue positions are renumbered after every start or cancel**, and a cancelled entry's event is marked
  `cancelled`.
- **No new migration:** step 1's `build_queue` and `scheduled_events` already had everything needed.

## 2026-11-20 — Milestone 1, step 4 (worker + web push)

- **The worker polls instead of using pg-boss (for now).** `processDueEvents` already takes due
  `scheduled_events` in `fires_at` order and is idempotent, and the API runs it too before any read or command.
  A 10 s poll loop in `apps/worker` calls it. pg-boss would add its own schema and a second queue next to
  `scheduled_events`; revisit if polling load or latency becomes a problem.
- **The worker imports server code** (`@mamalik/server/events`, `/push`, `/db`, `/env`, exposed through
  `exports` in the server's `package.json`) instead of duplicating it. If that coupling hurts later, move the
  services into their own package.
- **Notifications go through an outbox** (`push_outbox`). Handlers insert a row in their own transaction; the
  worker sends afterwards. No network call inside a game transaction, and failures retry (5 attempts).
- **A dead device (HTTP 404/410 from the push service) is deleted.** A message for a player with no devices
  is marked done, not kept.
- **Push is optional.** Without the VAPID keys the worker warns and leaves the outbox waiting;
  `GET /push/key` returns `null` and the client hides the card.
- **Push text is Egyptian Arabic**: «خلص مزرعة (مستوى 1) في اسم المملكة». Tapping it opens the app.

## 2026-11-20 — Milestone 1, step 5 (world map)

- **No fog of war in M1.** Every player sees the whole map and all owners. The per-player "last seen"
  snapshot (architecture rule 5) comes with spies and vision, after M1.
- **Bandit strength is shown as one total number**, not the unit mix. Enough to judge "can I take it", and the
  exact garrison stays server-side.
- **Phaser only draws; React owns the info panel.** The scene redraws on data change (≤ 97 regions, so no
  incremental updates). The map screen is code-split because Phaser makes the bundle about 2.2 MB (534 kB gzipped).

## 2026-11-20 — Step 5b planned (visual overhaul)

- **The game must look like a mobile game, not a website.** Feedback after step 5: the map and the screens
  look plain. Visuals now get their own step (5b), done before step 6, so later screens are built in the new style.
- **Engine stays the same:** React for menus and panels, Phaser 4 for the map. Switching engines would cost
  weeks and weaken Arabic RTL text and the PWA/push setup, and wouldn't fix the real gap, which is art.
- **Art source:** free, licence-safe packs (CC0 first, e.g. Kenney.nl, OpenGameArt) plus textures and effects
  drawn in code. Every asset's source and licence goes in `apps/client/public/assets/CREDITS.md`.
- **Style: Mamluk manuscript.** Parchment, ink outlines, gold leaf, Islamic geometric frames, Nile blue.

## 2026-11-20 — Milestone 1, step 5b (visual overhaul)

- **All art is original SVG for now, no third-party packs.** Icons, map sprites, the panel frame and the
  background tile were drawn by hand as SVG (CC0, about 57 kB). Parchment, water, mountains, fields and
  banners are drawn in code. This keeps one consistent manuscript style, keeps the download small, and avoided
  pulling in packs whose look (mostly European medieval) doesn't match. Kenney/OpenGameArt packs can still be
  added later; `CREDITS.md` has a section ready for them.
- **Fonts come from Google Fonts at runtime:** Aref Ruqaa (headings, map names) and Cairo (body, numbers).
  Not self-hosted yet; if offline play matters, cache or self-host them in the service worker.
- **Sounds are synthesised with Web Audio**, no files. On by default, with a mute toggle in the top bar and
  in the profile tab, remembered per device (`localStorage`).
- **One shell, four tabs.** The app opens straight into your (first) kingdom; switching seasons moved to the
  profile tab. Kingdom data is loaded once at the shell level (`useKingdom`) so the resource bar is on every
  tab.
- **The map is a round island on a parchment page** (in the tradition of the old round world maps), with a
  wavy coast. Decorations are placed with a seeded RNG per region id, so everyone sees the same map.
- **The map API sends `isCapital`** so capitals get a castle. No migration; it comes from
  `kingdoms.capital_region_id`.
- **Dev-only demo mode (`?demo`)** answers API calls from fake data built with `generateMap`, so screens can
  be checked and screenshotted without a magic link. `DEMO` is false outside `vite dev`, and the code is not in
  the production bundle.
- **The game ignores the system dark mode.** The manuscript look is the same day and night.

## 2026-11-20 — Milestone 1, step 6 (armies)

Answers from the owner at the start of the step: army waits on arrival; full upkeep and population; march time
by terrain and slowest unit; only milestone-1 units.

- **Armies are either `stationed` (one row per kingdom per region, units merge) or `marching`** (own row with
  path, departure and arrival). Trained units appear in the capital garrison. A march splits units off the
  stationed row; arrival merges them into the target's stationed row.
- **Arrival at an enemy or neutral region does nothing yet:** the army just stands there (and pays the abroad
  upkeep). The battle on arrival is step 7.
- **March time:** cheapest route over the region graph (Dijkstra, ties by region id). Each hop is 3.5 h at speed
  1, divided by the terrain of the region entered (mountain 0.75) and the river-crossing factor (0.8). Divided
  again by the slowest unit's speed, never under 3 h. The night truce (01:00–09:00 Cairo) stops the clock, so
  an army still walking at 01:00 resumes at 09:00. The arrival time is fixed at departure.
- **⚠ Warning rule:** the owner of the target region gets a push at departure (always at least 3 h before
  arrival, since marches take at least 3 h). The kingdom view also lists `incoming` armies with arrival time and
  no size (watchtower and spies are later).
- **Population:** soldiers (trained, marching, or in a training order) count against the cap:
  `cap − civilians − soldiers`. We do not yet cut production because of lost workers.
- **Upkeep:** each unit's `upkeepPerHour` is subtracted from the net production rate, ×2 when the army is
  marching or outside the kingdom's own regions. Storage caps still follow gross production. `refreshEconomy`
  recomputes this on every training finish, march start, arrival and build finish.
- **⚠ Starvation (5 %/h army loss when food runs out) is not built yet.** A negative food rate just drains the
  stock to 0.
- **Training:** one running order per training building (barracks or archery range, capital only), up to 5 waiting
  behind it, cost paid up front and refunded on cancel. An order of N units takes N × the unit's time, shortened
  10 % per building level above 1. Max 500 units per order. Knights, diggers and siege units are blocked until M2.
- **Truce does not delay training** (GDD: it shifts army, battle and siege times only).

## 2026-11-20 — Milestone 1, step 7 (battles)

- **Simulator:** `simulateBattle(attacker, plan, defender, defenceRules, seed)` in `packages/shared/src/army/battle.ts`,
  numbers in `config/battle.ts`. Up to 10 simultaneous rounds. Each side's damage = Σ count × attack × counter
  multiplier (×1.5 when strong against the target, ÷1.5 when weak, weighted by the enemy's hp mix), spread over
  enemy types by hp pool. Defence raises effective hp. Luck is ±5 % per side per round from the seed.
  ⚠ All values are first-pass and untuned.
- **Terrain:** defender damage × the terrain's `defenceMultiplier` (mountain 1.25); defending archers also get
  the forest bonus. No walls or towers yet.
- **Result:** attacker wins only when the defence is wiped out (or there is none). Anything else, including the
  10-round limit, is a defender win. The plan only has `retreatLossShare`; the server does not set it yet.
- **Who defends:** the owner's stationed army in that region; bandits = `regions.neutral_garrison`. An empty
  region falls without a fight (still stored as a report).
- **⚠ Bandit survivors stay weakened:** a failed attack leaves the bandits with their survivors, no regrowth yet.
- **Win:** survivors station there; region changes owner (garrison cleared); buildings move to the new owner;
  the old owner's building orders in it are cancelled (⚠ no refund); both economies are recomputed.
- **⚠ A capital cannot be captured in M1** (needs sieges). Winning there only wipes the garrison; the winner's
  army then stands in the enemy capital.
- **⚠ Loss:** the attacker's survivors march home to the origin region (normal march rules, truce included);
  if no route or the origin fell, they disband.
- **Both players get a push**, and the kingdom view carries the last 20 battles with the full log; the client
  renders a text report from it (Army tab).
- **Seed:** `battle:<army id>`, so a replay of the same army always gives the same fight.

## 2026-11-20 — Milestone 1, step 8 (daily journal)

- **Storage:** `chronicle_entries` (new migration `journal`), one row per season, kind and Cairo day. `data` keeps
  the structured facts, `body` the group text. Written once; a retry inserts nothing and sends no second push.
- **Schedule:** a `daily_journal` event per season. `createSeason` books the first 09:00 Cairo after the start; each
  run books the next 09:00 (DST-safe) while it is before the season's end. Window = the 24 h before the firing.
- **Two texts:** the group text is public facts only (battles, captures, ranking, hero, loser); "ملخص مملكتي" is
  private (stock, incoming armies, own builds) and is only returned to its owner, never copied.
- **⚠ Ranking = number of regions.** Real score points are not built yet, so the order is by regions, then name.
- **⚠ بطل اليوم** = most battles won, **خيبة اليوم** = most battles lost, both in the window. Top 3 battles = most
  casualties. The GDD's replay links, treaties and betrayals wait for later milestones.
- **⚠ "Armies arrived"** in the private summary means battles (arrivals always fight in M1). Peaceful arrivals
  at your own regions are not listed.
- **Push:** every kingdom's player in the season, when the entry is first written.

## 2026-11-20 — Milestone 2, open decisions (answered before step 1)

1. **Free 20×20 grid** with snap-together pieces, plus 3 starter layouts so nobody is punished for not designing.
2. **Art:** top-down painted, same manuscript style as the world map (no isometric).
3. **Rematch cost:** free for now; tune after playtests.
4. **Timing:** the M1 sim stays for the current test season; sim v2 ships for the first real season.

## 2026-11-20 — Milestone 2, step 1 (kingdom scene)

- **Visual only.** New tab العاصمة (6th tab) opens a Phaser capital grid (20×20, 48-unit cells) drawn in code.
  Each building sits in a fixed slot of the "starter" layout (`apps/client/src/kingdom/layout.ts`), with level
  pips and an Arabic name + level label. Only buildings in the capital region are drawn.
- **⚠ Placement is not stored yet.** Free placement, the other 2 starter layouts and walls/gates/towers arrive in
  step 2 (needs a DB column for positions and server validation).
- **⚠ Art is flat code-drawn blocks** (shadow, roof, shine) as a placeholder; per-building painted sprites later.
- Pan by drag, pinch/wheel zoom, +/−/fit buttons. Works in `?demo`.

## 2026-11-20 — Milestone 2, step 2 (fortifications)

- **Pieces:** `wall_wood`, `wall_stone`, `gate`, `tower`, `moat`, `spikes`, `oil`, one per cell of the 20×20 grid. Costs, times, HP, snap rules and limits are in `packages/shared/src/config/fortify.ts`.
- **Snap-together rules** (checked on the final layout by `planFortEdit`): a gate touches a wall, a tower touches a wall or gate, boiling oil touches a gate; stone wall may replace wood (upgrade), nothing else may be built over a piece.
- **Building slots are reserved** (`BUILDING_SLOTS` moved to shared) even before the building exists, so no fortification can be planned over one. Starter layouts use only the free border ring and rows next to it.
- **Limits** per group = base + per castle level (walls 60+20/lvl, gates 1+1, towers 4+2, moat 40+20, traps 6+4).
- **Timing:** one batch per kingdom (`fort_orders`, event `fort_complete`), not in the 2-slot building queue. Time = 30 s + sum of pieces, capped at 8 h. Cost is paid up front; cancel refunds all of it. **Demolition is instant and free (no refund)** and the edit is rejected while a batch runs (`fort_busy`).
- **⚠ Starter layouts still cost resources**; they are a design, not a gift. Stone/keep layouts need a mid-game economy.
- **⚠ Not yet used by battles:** HP is stored (`fortifications.hp`) for sim v2; M1 battles ignore walls.
- Typecheck baseline fix: `payload: unknown` in two server tests did not compile; now `object`.

## 2026-11-20 — Milestone 2, step 3 (garrison & defence rules)

- **Three groups:** wall, gate, reserve. The player saves only wall + gate (table `garrisons`, jsonb unit counts); the **reserve is derived** = troops stationed in the capital − wall − gate. So the split can never contradict the real army.
- **Stale orders shrink, never fail:** `resolveGarrison` clamps saved counts to the troops really in the capital (wall first, then gate). Units trained away, sent out or killed just leave the groups.
- **Capacity** (`GARRISON_CAPACITY`, config): wall group = 4 per wall piece + 8 per tower, gate group = 30 per gate; reserve unlimited. Saving is checked against built pieces (not pending ones). ⚠ A later demolition does not invalidate saved orders; the sim should clamp to capacity too.
- **Defence rules** (`DEFENCE_RULES`, one chosen, default `reserve_to_breach`), the three GDD examples: reserve runs to a breach; archers/towers hit siege units first; cavalry sorties against siege units when the escort is thin (≤ 5 per siege unit). Each has the same `params` keys so sim v2 never branches on the id.
- **For sim v2:** `loadGarrison(db, kingdomId)` (server) / `resolveGarrison(stationed, orders)` (shared) return `{ wall, gate, reserve, rule, params }`. Only the capital has a garrison; regions use presets in step 4.
- **API:** `PUT /kingdoms/:id/garrison {wall, gate, rule}` (instant, free, allowed any time the season runs); `KingdomView.garrison` carries the resolved split. M1 battles ignore it.

## 2026-11-20 — Milestone 2, step 4 (sim v2)

- **Lives beside the M1 sim.** `simulateBattleV2(attacker, plan, layout, garrison, defenceRules, seed)` in `packages/shared/src/siege/`. The M1 `simulateBattle` is untouched and still runs live arrivals; v2 is not wired into the server or client yet (step 5 replays it, a later step switches arrivals over for the first real season).
- **Model.** 120 ticks (~0.5 s of replay each). Squads of ≤15 (siege ≤4, wall ≤5, gate ≤10) move on the 20×20 grid plus an 8-cell field around it; 4-direction moves, Dijkstra flow fields recomputed only when the battlefield changes (breach, moat filled, ladder, gate open). Squads never block each other. All maths is integer (permille/percent); luck is ±5% per side per tick from the seed; fixed iteration order, damage lands together at the end of the tick.
- **Phases:** approach → siege (first wall hit) → assault (a way in exists) → inside → result. Ends: defenders wiped, **castle taken** (attackers stand in the castle and no defender is within 8 cells for 8 ticks), attackers wiped, retreat (plan threshold), or time up (defender holds).
- **Attack plan:** `{ side N/E/S/W (default S), waves (default one), targetPriority gate | weakest_wall | towers (default gate), retreatLossShare }`. Lazy = the empty plan.
- **Siege units.** Infantry hold outside until a way in exists (breach, ladders, open gate); with no siege/digger left they chip walls themselves (slowly). Ram: gates (35% vs walls, 0 vs towers). Catapult: range 6 > tower range 5, walls/towers/gate. Ladders: prop a _wooden_ wall (stone is too high), squad must survive. Diggers: fill the first moat cell on the path. Moat costs 2.5× to cross; spikes hurt a squad once per cell (charges 2, knights ×2); oil hits everything within 3 cells of it (3 charges).
- **Defence.** Wall squads spread by farthest-point over wall/tower cells; gate squads stand behind the gate; reserve at the castle. Wall/gate/reserve counts are clamped to what the built pieces hold (overflow → reserve). Rules: reserve runs to the first breach; archers/towers shoot siege first; knights sortie through the gate (it opens for 6 ticks) at siege with thin escort. Once a way in exists, wall and gate troops also come down and fight within 16 cells.
- **Regions** use `regionDefence({ fortLevel, terrain, stationed })`: level 0 none, 1 wooden ring, 2 moat + wooden wall, 3+ stone keep; mountain turns wood to stone, forest adds spikes; archers on the wall, 30% of infantry on the wall, 20% at the gate, the rest in reserve. Terrain also multiplies defender damage (same table as M1).
- **⚠ Balance is first-pass** (`config/siege.ts`). A lazy 1.5× attack never beats the keep or fortress layouts (stone walls need siege); a smart attack (3 catapults, 2 rams, ladders, approaching the side without the gate) beats the starter keep and the wooden ring, but fails against a ring of towers on all four sides at ~0.7×. The starter `keep` is weak on the sides away from its gate; that is the lesson step 6 should surface.
- **⚠ Log size:** a full battle logs a few hundred events (every cell step is a `move`). Fine for `battles.log jsonb`; step 5 may want to thin it.
- **⚠ Not done on purpose:** heroes, spies/scouting, per-unit stats beyond ranges in config, real region fort data (needs the region's fort level from the DB when arrivals switch over).

## 2026-11-20 — Milestone 2, step 5 (replay player)

- **Client-only.** `replayAt(log, tick)` (`apps/client/src/replay/state.ts`) rebuilds squads, piece HP/breaches and the phase from the stored `SiegeLog` events; scrubbing is just calling it with another tick, so there is no hidden state. No change to the M1 sim, shared or the server.
- **Feeds.** The button "معركة تجريبية" on the capital screen runs a fixed sample army (north side, siege wave then troops) through `simulateBattleV2` against the player's own pieces and garrison (starter keep if empty). It is a sandbox, not a real result; works in `?demo`. `battles.log` is still the M1 `rounds` shape, so there is no real-battle entry point yet: `isSiegeLog` (`version === 2`) is the switch for when arrivals move to v2.
- **Playback.** 1 tick = 0.5 s (120 ticks ≈ 1 min), ×2 toggle, fractional ticks interpolate squad positions between cells. React owns time (rAF); Phaser (`ReplayGrid.tsx`) only draws the tick it is given.
- **Reuse.** The wall/gate/tower/moat/trap drawing was lifted out of `CapitalGrid` into an exported `drawFortCell` (and `CELL` is exported) so the replay shows the same art. ⚠ This touches `CapitalGrid.tsx`; expect a small merge with Codex's `visuals/kingdom-and-map` changes there.
- **⚠ Left for step 6/polish:** heat overlay, lessons, real battle entry from the army/battle list, sound, thinning the log (hundreds of `move` events were fine here).

## 2026-11-20 — Milestone 2, step 6 (learning loop)

- **Client + shared only; no server command.** `packages/shared/src/siege/lessons.ts`: `defenderLessons(log)` (≤ 3 rule-based insights, each with a `focus` cell), `attackerHints(log)` (≤ 4), `siegeHeat(log, upTo)` (per-cell wall damage, breach, tower damage/kills, trap damage) and `rematchLines(before, after)`. Pure, tested, no AI. Rules: first breach + whether a tower/archer squad covers it; no tower on the approach side; one tower doing ≥ 40% of tower damage / towers that never fired / no towers; traps that never fired; "held" fallback so a lesson is never empty.
- **Heat overlay** is a toggle (🔥) on the replay, cumulative up to the current tick (orange = wall damage, red frame = breach, blue = tower damage with dots for kills, purple = traps).
- **"Fix it"** (صلّحها) closes the replay, opens the defence editor and pulses a ring on the weak cell (camera zooms to it).
- **Rematch / practice arena (decision 3: free, nothing saved).** In the editor, pick a made-up army (4 presets in `replay/sample.ts`) and press "جرّب التعديل": the same attack + seed runs against the _draft_ layout (not yet built, no cost) and the replay opens with before/after lines. Deterministic sim ⇒ identical attack every time. The garrison used is the saved one.
- **⚠ Real attacks are not rematchable yet** — battles still run on the M1 sim and store M1 logs; only the sandbox attacks exist. When arrivals move to v2, store the attack (army, plan, seed) next to the log; `fight(attack, rematch)` in `CapitalScreen` already takes exactly that.
- **⚠ Attacker hints are generic rules**, shown on a second tab of the same card. "Scouting shows walls and towers, not traps" is only text for now (spies are out of scope).
- **Not done:** the world-map "attacked from" arrows (needs real v2 battle history).

## 2026-11-20 — Milestone 2, step 7 (share)

- **Table `battle_shares`** (migration `battle_shares`): `token` = 24 random bytes base64url (32 chars), unique, one live link per battle (partial unique index); revoking sets `revoked_at`, a new link then gets a new token. RLS on, only the server reads it.
- **API.** `POST /battles/:id/share` (idempotent, returns `{token}`) and `DELETE /battles/:id/share` need login and are allowed only to the attacker's or the defender's player (anyone else gets 404, so ids don't leak). `GET /shared/:token` is public, read-only, `cache-control: no-store`, and returns a fixed whitelist: region name, both kingdom names (or bandits), result, captured, time, `log`. No resources, buildings or player ids. `GET /s/:token` is the link people paste: an HTML page with Open Graph title/description that redirects to `${APP_URL}/?share=token` (`APP_URL` env; unset = same origin, which is right behind the dev proxy).
- **Limits.** In-memory fixed window: 60 requests/min per IP on the public routes, 20 link creations/min per user (`rate_limited`, 429). One server process only; move to a shared store if we ever run several. Tokens that don't match the 32-char pattern are rejected before touching the database.
- **Client.** `?share=<token>` is handled in `main.tsx` before auth, so the page works without login. A v2 log plays in the step 5 `ReplayPlayer` (with `placed=[]`, no buildings drawn; the structures in the log are the same layout every attacker already saw). An M1 log (what `battles.log` holds for every live fight today) has no space to replay, so the page shows the text report (units before/after, rounds, ending) instead. ⚠ Limitation: real shared replays animate only once arrivals move to sim v2. "انسخ لينك للواتس" sits on each battle report (Army tab), copies an Arabic message plus the link, and offers "الغي اللينك".
- **⚠ The v2 log shows the defender's wall/tower layout** to anyone with the link (the replay needs it). Share is the owner's choice, and revoking works at once.

## 2026-11-21 — M1 and M2 season audit

- **Economy and building.** Show the exact shortfall in the build list and label income net of army upkeep. Keep the current costs, rates and cap. The build-only simulation hit the same castle level at both cadences, and training and captures need to be included before retuning the economy.
- **Armies and marches.** Explain neutral defenders and player-owned destinations separately. Only player-owned targets get a dispatch warning. Defer first-fight balance and changes to truce, warning or season-end resolution. They alter fight availability and the cost of committing an army.
- **Defence and lessons.** Use the logged survivor count before describing a wipe and use successful breaches as practice advice. Keep spatial combat in practice pending approval of live inputs, outcomes and legacy report handling. The same army's north-versus-south results give a concrete test for a rollout.
- **Replay and shares.** Use battle-details wording for both the WhatsApp message and link preview. A live M1 report and an animated v2 replay can each fulfill that wording. Defer any expansion of public v2 layout disclosure or automatic journal links.
- **Onboarding, journal and alerts.** Let players retry a dismissed permission prompt and reserve the blocked message for an explicit denial. Explain which push events are sent and describe the warning as a dispatch event. Reserve late-join grace, absence protection, comeback rules, diplomacy, deep links and journal cutoff changes for the owner because they affect season policy or cross multiple systems.

## 2026-11-21 — Milestone 3 direction (design talk)

- **Capital = full city, regions = outposts with a small field** (4–5 terrain positions, stance, garrison or a
  stationed army). One sim and one replay player for both. Reason: playtest showed capital and map felt unrelated,
  and building had no visible effect.
- **Live fights move to sim v2 and capitals can be taken** (siege → vassalage). Reason: without it walls do nothing.
- **Interactions move into Phaser** (drag to march, drag to defend, draw the attack) instead of forms.
- ⚠ Attack types (raid, conquest, siege, feint, joint), formations, standing orders and a season doctrine are
  proposed in `docs/m3-plan.md`; the group should confirm them with the open decisions listed there.
- **Siege ends by starvation** (user, 21 Nov): food runs out → famine (defender weakens) → surrender when it ends,
  unless allies break the siege. ⚠ Famine length is a config guess (2 days).
- **Scorched earth dropped** (user, 21 Nov): not wanted.
- **Doctrine can change** (user, 21 Nov). ⚠ Guess: 48 h cooldown between changes and 24 h before a new one kicks in.

## 2026-11-21 — Milestone 3, step 1 (live sim v2 + capital siege)

- **Live fights run sim v2.** `resolveBattle` uses the defender's real layout: capital = `fortifications` + saved garrison (`loadGarrison`); owned region = `regionDefence` from its `fort` building level + terrain; neutral = open ground. Stored `battles.log` is a v2 `SiegeLog`. The attack plan is still the empty plan (inputs come in step 3).
- **Capitals can be taken.** The capital stays with its owner, who becomes a **vassal**: 20% tribute (`kingdoms.tribute_rates`, added to the overlord's rate on every economy refresh), cannot attack the overlord, and the capital is locked against everyone else (`vassal_capital_locked`). The conqueror's troops stay as the garrison; the overlord may not drop below 10 there.
- **Rebellion.** `POST /kingdoms/:id/rebellion` needs troops in the capital; it fights the garrison after 3 h (truce-aware, overlord warned) on open ground (no walls). Win → free + 48 h rebels' fury (+30% production via the economy refresh, +30% training speed); a `fury_end` event drops the rates back. Loss → still a vassal.
- **Decided by the user (21 Nov):** min attacker on a capital 40 troops; a fallen capital is protected 24 h (`CAPITAL_SIEGE` config). Protection is checked against arrival time and again on arrival (the army turns back).
- **Siege by starvation.** March with `mode: 'siege'` on a foreign region: the army settles, a `sieges` row plus events `siege_famine` (food stock / (10 + garrison upkeep) per hour, clamped 6–72 h) and `siege_surrender` (+48 h, `STARVATION.famineHours`) are booked with `addAwakeTime` (truce stops the clock). The region's food production is cut meanwhile. Famine kills 25% of the garrison; surrender takes the region (or vassalises) with a v2 log ending `surrender`. The besieger may order an assault outside truce (`POST .../sieges/:id/assault`). ⚠ The food stock is the kingdom's food at siege start (one food pool per kingdom).
- **Breaking a siege:** the defender's own army marching onto the sieged region fights the besiegers in the open; a win breaks the siege. ⚠ Allies cannot relieve yet (no treaties).
- **Left out on purpose:** third-party liberation of vassals; attack plans/types; region fields (step 4).

## 2026-11-21 — Milestone 3, step 2 (living map, drag to march, region card)

- **Kingdom tab removed.** Building moved into the region card (`BuildMenu`); builders queue, training, armies, battle reports and the rates panel moved to a "command" sheet opened from the map (`Command.tsx`). Default tab is now the map.
- **Score:** GDD table in `config/points.ts`, computed by `rankScores` in shared and returned inside the map reply (no extra endpoint). Rare = gold mine, pasture, iron. Capital counts as the 100 independent-capital points (not as a region); a vassal loses them. Great-citadel hours are **not tracked yet** (no hold-time data), so they score 0 and the how-to says so.
- **Bandit strength** is shown as a rounded range (±25%), never the exact number.
- **Supply line** is computed on the client: my regions joined to my capital through my own regions. Enemy supply and zone of control wait for step 4.
- **Drag:** long-press 420 ms to lift an army (any of my regions with a stationed army), release on a region to open the confirm sheet. No edge-pan while dragging; zoom first. Drag-to-defend is step 3.
- **Region fort** has no data yet (forts per region arrive in step 4): the card shows the `fort` building level, the map shows a small fort sprite on every owned region.
- Enemy marches are not drawn (only the "incoming" warning with target and time); only my own marches walk the road.
- Scouting button is shown disabled (spies come later).
- Production glyphs and garrison banners are Phaser text; kept the existing painted style for ground, forts and tents.
- **Engine for everything** (user, 21 Nov): the whole interface is Phaser in-game UI, not HTML panels or forms.
  DOM only for native inputs (email, clipboard, push permission), styled as part of the scene. `CLAUDE.md` updated;
  step 7 added to `docs/m3-plan.md` to move what is still React (incl. step 2's region card and score bar).

## 2026-11-21 — Milestone 3, step 3 (drag to defend, draw the attack, preview)

- **Plan travels in the march command.** `MarchCommand.plan` (side, waves, targetPriority, retreatLossShare) is cleaned with `sanitizeAttackPlan` (shared) and stored in the `army_arrive` event payload (no migration); `resolveBattle` passes it to sim v2. The client builds the plan with `buildAttackPlan(draftFromPlanner(..))`, the server runs the same sanitizer, so a drawn plan equals the served plan (test in `siege/plan.test.ts`, plus an API test in `siege.test.ts`).
- **Scout = last-seen from the player's own latest fight there** (`GET /kingdoms/:id/scout/:regionId`, `snapshotFromLog`). Spies are not built yet, so a fight is the only way to see a capital. Traps (spikes, oil) and the defence rule are never in the snapshot; defenders are the count at that time. No fight yet → "unknown layout": only the side arrow is offered, no preview. ⚠ Snapshot is never refreshed by scouting; it goes stale until the next fight.
- **Preview** (`previewAttack`) runs sim v2 in the client on the snapshot, all defenders in the reserve, default rule, fixed seed per target. Always labelled an estimate. It reuses `ReplayPlayer` (role attacker).
- **Drag to defend** is an HTML pointer-event board (wall / gate / reserve zones, squads as tokens, capacity meter, rule chips) replacing the garrison form, not drawn inside the Phaser iso scene: it needs reliable drag and text on mobile and the iso scene has no free space for squads. Long-press 380 ms lifts a squad on touch (mouse lifts at once); a short tap picks it and a tap on a zone drops it; a move size chip (5 / 10 / whole squad) sets how many move; drops clip to capacity. State logic is pure (`garrison/drag.ts`) and ends in the existing garrison command + `validateGarrison`.
- **Attack drawing** is an SVG mini grid (N top, E right) with side arrows, a wave picker (tap a unit to cycle its wave 1–3; all in wave 1 = no waves), target priority and retreat share (0/25/50/75 %).

## 2026-11-21 — Milestone 3, step 4 (region fields)

- Each non-capital terrain has four or five fixed positions. The Phaser field and sim v2 use the same coordinates.
  ⚠ Region entry takes the dominant axis of the last road, with east or west on a diagonal tie.
  A drawn attack side applies to capital sieges.
- ⚠ **Balance.** Playtest the configured post bonuses and compact fort tiers. A level 1 fort adds walls and a
  gate. Level 2 adds corner towers and ditch strips. Level 3 adds stone, which mountains get from level 1.
  Post bonuses apply while a unit occupies the cell. Unassigned troops start in camp, and an old allocation
  shrinks in north, south, west, east order when there are too few troops.
- ⚠ **Stances.** Hold fights through the sim time limit. Delay defaults to 40% losses and accepts 1–99% in the
  command. It yields the field when the defender meets the threshold and sends survivors toward the capital on
  a truce-aware march. A retreat routes around hostile forts and disbands if there is no route. In forest ambush,
  each squad is concealed until its first hit, which lands before the attacker's action. Battle replays show the
  full fight. The last-seen scout response omits ambush troop counts.
- ⚠ **Interception timing.** The first hostile outpost fort at dispatch shortens the cheapest route and forces
  an assault, with a normal warning to its owner. At the scheduled arrival, the server rechecks the saved
  route against current forts. A new blocker detected at that point diverts the army and gets a fresh warning
  window. Road crossings have no individual events. A victory ends the march at the captured fort.
- The owner-only field command stores orders on the region and clears them on capture. Siege assaults use the
  recorded last-road entry. Existing siege rows can use the origin as a fallback.

## 2026-11-21 — Direction change: look like a game, art from Tiny Swords

- **Why:** nobody has played yet (test season: 1 player, 4 builds, 0 armies, 0 battles) and the client still reads
  as a website (React screens, tabs, forms, code-drawn art). M3 closes after step 4: its step 7 and the feedback half of step 6 move into M4, and step 5
  plus the doctrine wait for the playtest after M4. Plan: `docs/m4-plan.md`.
- **Stay in the browser** (PWA). No app store or Capacitor for now.
- **Art pack: Tiny Swords free pack** by Pixel Frog (https://pixelfrog-assets.itch.io/tiny-swords). Top-down
  pixel art, animated units (warrior, lancer, archer, monk), castles/towers/barracks/houses, terrain, UI, five
  faction colours (one per kingdom). Replaces the painted isometric direction in `docs/art-direction.md`.
- **Licence:** commercial use and edits allowed, credit not required, but the files may **not be redistributed**.
  So the raw pack lives in `art-src/` (git-ignored). Only what the built game needs is copied to the client,
  and the repo must stay private, or keep those files out of any public copy.
- **Next:** one-screen game (no tabs, the map is the hub), all UI in Phaser with Tiny Swords UI, sound and
  motion on build done / army leaves / battle result. Then the "fun kit": a neighbour from day 1, events while
  away, a daily goal, in-game non-aggression pact, a victory moment.

## 2026-11-21 — Milestone 4, step 1 (art pipeline + UI kit)

- **Files:** 295 pack files (2.9 MB) are committed in `apps/client/public/assets/ts/` (private repo only; list in
  `docs/m4-assets.md`, credits in `CREDITS.md`). `art-src/` stays git-ignored. Other Lancer directions, Pawn carry
  variants and avatars are not copied until a step needs them.
- **Loader:** `ui/tsAssets.ts`. `loadTsAssets(scene, {groups, factions})` lets a scene load only what it draws;
  loading all five factions in dev takes about 15 s, so game scenes load only the colours present in the season.
  Keys are built by helpers, never typed.
- **Colours:** kingdom index 0–3 = blue, red, yellow, purple, repeating (`index % 4`); no owner = black. ⚠ The pack
  has four player colours and a season may have up to 15 players, so screens must show names beside colours.
- **Kit sizes:** Tiny Swords art is chunky (big button 96 px tall, ribbon 103, panel corners about 50). Chips, rows
  and icon buttons draw the art at exactly 0.5 scale so pixels stay square; nothing else is scaled. Kit
  components are top-level Phaser objects with no DOM.
- **Arabic text in Phaser:** do not use `rtl: true`. In Phaser 4.2.1 the rtl branch of `Text.updateText` positions
  lines by the canvas pixel width inside a context already scaled by `resolution`, so on every zoom-2 / retina
  screen the text is drawn off the canvas and disappears. `kitText` wraps Arabic itself, puts every line inside a
  Unicode RTL embedding (U+202B…U+202C) and draws a normal left-to-right Text, right-aligned for `align: 'start'`.
  Verified at zoom 1 and 2 in the preview; still to check on a real phone.
- **Pinned UI:** modal and toast set scroll factor 0, and the modal is flat (no wrapping container), because
  Phaser hit-tests children of a container against world coordinates, so a scroll-factor-0 container's buttons miss
  taps on a scrolled camera. Later HUD code must follow the same rule.
- **Demo:** `?demo&kit` (optional `&z=1|2`) mounts `ui/kit/KitDemo.tsx`; dev only, like `?demo`.

## 2026-11-21 — Milestone 4, step 2 (world map in Tiny Swords)

- **Same world, new look:** the map keeps its 1000-unit square, Voronoi regions and picking. Every pack sprite is drawn
  at 0.5 scale, so a 64 px tile is a 32-unit cell (`CELL`) and pixels stay square. The ground is baked once into one
  2048 px dynamic texture at native size (no seams at fractional zoom) and shown at 0.5. `AtlasCanvas` got
  `pixelArt` (nearest-neighbour); only the map uses it so the capital scenes keep their look until step 4.
- **Ground:** land = cells inside the wobbly coast; autotiled from the pack's 3×3 set plus its single-row, single-column
  and lone pieces (`worldGround.ts`, tested). Mountain regions get a raised plateau (inner 62 % of the region, trimmed of
  lone cells) with the pack's cliff face under its south edge. River regions are real water cells with a ford (land)
  wherever a road crosses. Foam rings animate on every shore. The plan is pure functions of the atlas and seeds, so it
  looks the same for everyone.
- **Region contents:** capital = castle, outpost = tower + house (faction colour), neutral with bandits = black hut +
  fire + two black guards, production = a pack sprite (meat, wood pile, rock, tool, gold, sheep), rare land = animated
  gold glow, my garrison = up to three idle warriors (one per 30 troops). Terrain decor (trees, rocks, gold stones,
  sheep, bushes) is seeded per region and kept off roads, water and the centre.
- **Colours:** on the map, my kingdom is blue and the other kingdoms take red, yellow, purple in id order
  (`factionMap`). Neutral = black. Borders and a faint tint still show ownership; names remain in labels (colours repeat
  past four kingdoms).
- **Marches:** one to three animated warriors (1 under 15 troops, 2 under 50, else 3; 3 when the size is unknown) run
  along the road at the real interpolated position, flipped to face their direction, with the trail and the ETA label.
  They scale up when zoomed far out so they stay visible. Reduced motion freezes the animation.
- **Siege and fights:** the pack has **no tents**, so a siege is besiegers (the opposite colour of the defender) camped
  around the walls with campfires and the keep burning (fire3). A contested region or a recent fight shows two warriors
  swinging with dust; the dust is tinted green (won) or red (lost). Fog = the pack's clouds over tinted ground; last
  seen = greyed ground and sprites.
- **Code-drawn art left:** roads, region borders/ownership tint, the supply-line overlay, the selection and drag
  highlights and the text labels. `worldArt.ts` (the painted parchment map) is deleted. `assets/map/*.svg` stays for
  the other screens that still use it.
- **Loader:** `loadTsAssets` takes `units` and `tilesets` filters; the map loads only warriors and tileset 1, about 110
  files.
- **Opening view:** the map opens flown in on my capital at zoom 1 instead of the whole island.

## 2026-11-21 — Milestone 4, step 3 (one screen, no website)

- **No tabs.** The bottom bar, `ResourceBar`, `ScoreBar` and page navigation are deleted. `App` has one `view`
  (`map | capital | command | journal | alerts | profile`); the map is the hub.
- **HUD in Phaser** (`ui/hud/HudCanvas.tsx`): its own small Phaser game in a 82 px strip above the stage (safe-area aware).
  Row 1: seal (gear = menu on the map, back arrow elsewhere), kingdom name, rank/points/days left, red bell with the
  incoming-enemy count (opens notifications). Row 2: the six resources as compact chips (icon, `formatCompact` number,
  fill meter, gold when full). Tapping name/score opens the "how points are earned" modal with the ranking. The menu is
  a kit panel in the same scene: while open the canvas grows to full screen (`.hud-host.open`) and dims the stage.
  Menu rows: capital, command centre, journal, notifications, account and seasons, sound toggle.
- **Touch the world:** tapping your own castle on the map goes straight into the capital (no region card for it); the
  back seal returns. Everything else is reachable from the menu. Screens still in React (command, journal, alerts,
  account) open as full pages under the HUD until step 5 moves them into Phaser.
- **Map stays mounted** (hidden with `visibility`) while another screen is open, so coming back is instant. Cost: its
  Phaser loop keeps running; acceptable for now, revisit in step 7 if phones get warm.
- **Loading:** `ui/LoadingScreen.tsx` is a painted Phaser screen (sea, clouds, island, castle, pacing warrior, title,
  animated dots, ~20 pack files). It replaces every spinner and blank state (`Loading` in `Shell.tsx` now renders it),
  and covers the map until the ground is baked and drawn (`MapScene.onDrawn`, fired 700 ms after the first frame so the GPU
  has the texture), with a 25 s safety timeout. It fades out (0.4 s). Scene change = a 0.42 s fade up from dark
  (`.scene-fade`); a cloud wipe was not worth the extra art.
- **Map load trimmed:** the map loads only the faction colours present in the season (mine, other owners, black) instead of
  all five. The rest of the `?demo` wait is the dev server transforming ~110 files; production serves them cached.
- **kitRow hit area:** container-level hit areas were not trusted inside the pinned HUD, so the menu puts a flat
  rectangle over each row for taps (the pattern that works for the dim layer).
- **Left for later:** the pre-login screens (login, profile, seasons picker) are still React in `TitleScreen` (step 5); the
  capital still has its HTML title and select dock (step 4/5); the dock's region select and legend on the map are still HTML.

## Local accelerated playtest

- The dedicated playtest runner opts in with `PLAYTEST=1`, binds to loopback, and opens a persistent PGlite
  database using the test adapter and migration history. The normal Fastify app and worker tick use that database
  directly. The playtest client has its own Vite launcher and proxies only to the local runner.
- One persisted game clock drives HTTP, worker ticks and browser countdowns. Orders and scheduled events use
  game timestamps. An unpaused clock includes time while the runner is stopped. `--reset` creates a new 21-day
  season and seeds the bot roster through the normal join service.
- Bot status reads private notifications from the local push outbox. Reviewer snapshots are exposed only by the
  loopback playtest runner. The CLI uses the game's existing orders and scoring, including the current API's
  availability limits for units and buildings. See [the playtest guide](playtest.md) for commands and examples.

## 2026-11-21 — Milestone 4, step 4 (capital in Tiny Swords)

- **Top-down, 64 px per cell.** The capital is a 20×20 grid of pack tiles (`kingdom/townLayout.ts`, `CELL = 64`, 2 cells of
  forest margin). Sprites are drawn at native size or a clean fraction; the opening zoom is 0.5 (12 cells wide on a phone),
  so at dpr 2 it is 1:1. Grid logic, `BUILDING_SLOTS`, fort rules and every command are unchanged. The old isometric
  scene is replaced inside `CapitalGrid.tsx` (same file and `CapitalGrid` component, new `TownData`/`TownActions` props).
- **The pack has no farm, mine, market, forge, stable or wall pieces.** Each slot is a pack building (castle, tower,
  barracks, archery, monastery, house 1–3) or a pack house plus props that say what it does: farm = house + grazing sheep,
  woodcutter = trees + stump + woodpile + pawn with an axe, quarry = rocks + pawn with a pickaxe, mine = gold stones + glow
  - pawn, forge = house + fire + tools, market = house + gold + meat, spy den = dark-tinted house, hero hall = a small
    castle. Houses grow from one to three with the level. Walls come from the ground sheet: **stone wall = the cliff
    stone-face tile, wooden wall = three stumps, gate = stone tile tinted wood + a drawn dark arch (the only code-drawn
    art), tower = the pack tower at 0.5, moat = the sea tile.** Colour = my faction (blue), as on the map.
- **Build ring.** Tapping a plot selects it, flies the camera so the ring clears the bottom dock, and draws round kit
  buttons in an arc over the plot (build/upgrade hammer, train swords on military buildings, shield = garrison and red
  swords = design defence on the castle, close) with a paper card under it (name, level, cost, time, or why not). The ring is
  drawn at a fixed screen size and hit-tested by hand, because the scene has no Phaser input (the host `div` owns pointers).
  The screen computes `PlotPlan`s from `planBuild`/`planTraining` (so rules stay in `shared`); the HTML select, the build
  button and the "castle preview" slice are gone. Training from the ring queues a batch of 5 of the building's first unit
  (the full unit/count choice stays in the command centre until step 5).
- **Motion tied to real state.** A running build order sends two pawns (one on small plots) out of the castle door to the
  plot with a hammer and dust puffs for as long as the timer runs; they walk home when it ends. A finished level pops
  the building in with a dust burst. A running training batch shows two warriors drilling outside that building.
  Stationed troops stand on the plaza (one soldier per ten troops, up to four per unit type); a new batch **walks out of its
  barracks** to the plaza. Garrison guards stand on towers and walls and walk up from the plaza when the garrison grows.
  Fortification orders send a pawn to hammer at the first pending piece.
- **Alive when nothing happens:** townsfolk stroll, carriers shuttle wood/gold/meat to the castle door, sheep graze and
  wander, chimneys puff smoke, the forge burns, trees sway. `prefers-reduced-motion` stops all of it (static scene).
- **Garrison drag** stays the React `GarrisonPanel` (step 5 moves it); the town reflects the result by moving the guards.
- **Loading:** the capital shows the painted loading screen until its first frame ("بنبني العاصمة"), 12 s safety timeout.
- **`AtlasScene.overscan`** (default 100) lets a scene show more empty margin past the world edge; the town uses 460 so a
  plot at the bottom can be raised above the dock.
- **Deleted:** `KeepSlice.tsx` (dev-only isometric preview) and `capitalLocals.ts`. **Kept for step 8:** `capitalIso`,
  `capitalArt`, `capitalBuildings`, `capitalGround`, `capitalSpecs`, `fortArt`, `keepSlice*` are still used by the replay
  (`ReplayGrid`, `replayTown`); step 8 deletes them with it.
- **Not verified:** the preview pane renders at about 1 fps (software GL), so motion was checked by reading actor positions
  and animation keys from the scene, not by eye. Check the feel on a real phone.

## M4 step 5: the rest of the interface moves into Phaser (2026-11-21)

- **One panel layer, not twelve scenes.** Screens describe themselves as a list of **blocks** (`ui/panel/blocks.ts`: title ribbon,
  heading, text, row, button(s), chips, bar, stepper, native input, tools, card, custom drawing) and `PanelScene` draws them
  with the kit. `PanelCanvas` is the thin React host. Four modes: `page` (fills the stage, scrolls), `sheet` (docked at
  the bottom, sized to its content), `modal` (sheet over a dim) and `float` (no frame; map tools, notes and the map's
  bottom buttons). The screens keep their state and API calls in React hooks and just return blocks, so every old
  behaviour and call is kept. Sheets slide up with `Back.easeOut` and the `page` sound; every tap plays `tap`.
- **Scrolling uses a second camera** (viewport = the body area), so content is clipped without masks; fixed frame, dim and
  close seal sit on the main camera. A drag over 8 px scrolls and cancels the tap; a custom block can lock scrolling.
- **Rebuilds never happen under a finger.** The model is re-sent every second (countdowns); the scene redraws only when its
  signature (the model without functions and input values) changes, and waits until the pointer is up.
- **No `<select>`, `<input type=number>` or `<details>`.** A choice from a long list is a picker page (rows + back); a count
  is a stepper (−10 −1 value +1 +10); a few options are chips; "details" is a chip that toggles text.
- **Native input overlay** is the only DOM left in panels: the scene reports each input's rect (including scroll) and the
  host lays a transparent `<input>` over the parchment field drawn in the scene (email, name, kingdom name).
- **Build rows order the work on tap.** The old per-row "ابني / طوّر" button is the row's value text; only affordable rows
  are tappable. The region card's disabled "كشّاف" button was dropped (it did nothing until scouts exist).
- **The command page's "ابعت جيش" opens the same march sheet as the map** instead of a second inline form (same source /
  target / units / ETA / battle checks, plus the attack planner for capitals).
- **Garrison board** is drawn in the scene with real drags (long-press 380 ms to lift on touch, immediate for mouse) and the
  same tap-token-then-zone fallback; `checkBoard` / `moveSquad` / `ordersFromDrag` unchanged.
- **Attack planner** map is a custom block (tap an arrow to choose the side); waves/priority/retreat are chips.
- **Not moved (step 8):** `ReplayPlayer` (the battle replay overlay, also used by "preview attack" and the shared-link
  page) is still React DOM with its own CSS, because step 8 rebuilds it in Tiny Swords. `KitDemo` is a dev page.
- **Deleted:** `ui/Shell.tsx`, `ui/Icon.tsx`, `ui/SceneTools.tsx`, `share/ShareButton.tsx` (now `share/useShare.ts`), the
  old title-screen/panel/sheet/dock/form CSS (about 700 lines).
- **Not verified:** text is drawn at zoom 2 in the preview pane and looked right, but check Arabic wrapping, the native
  input position with the phone keyboard open, and drag-to-defend on a real phone. Drag/long-press and the attack-planner
  arrows were not exercised in the preview.

## M4 step 6: feedback and guidance

- The map dock opens first-day quests, today's moves, and recent results in a Phaser sheet. Suggestions use the
  earliest incoming army, the weakest visible neighbouring bandits, and the quickest upgrade that passes the build
  planner and is affordable. Guidance opens the relevant plot or march sheet. The quest explains that spearmen
  need a barracks and can order the remaining batch with the existing training command.
- Quest progress uses completed build and training orders and a won capture of a non-capital region. Training is
  cumulative, so losses do not reset progress. Players may claim a completed step after its prerequisites are
  complete. The server checks ownership, season dates and eligibility, then awards the configured resources through
  the normal settlement path. A kingdom-row lock and an array of claimed quest IDs make retries safe.
- Completion notices and the recent results list share the same lines. Builds save their outcome at completion so
  the storage estimate uses the cap, stock and net rate at that moment. Training, battles and fortification batches
  use existing history. The resource sheet sums capital production, building output, army upkeep, siege and tribute
  against the saved net rate.
- Defence estimates use troop equivalents from terrain, known troops and completed fortifications, including damage.
  Other kingdoms' cards show the visible fortification estimate. Foreign troop counts and concealed traps stay
  private. Visible rare regions use the Tiny Swords gold glow beside their production icon.
- Plain `?demo` starts with the normal starting stock and castle. The first neutral camp is sized for the onboarding
  fight, and local timers are shortened. `?demo&visuals` keeps the populated art showcase.

## M4 step 7 — Audio and result moments

- A shared client audio output plays the Kenney samples for taps, orders and resolved results. A short touch or
  click unlocks audio. The sound setting keeps its existing device key, and the music toggle has its own key.
  Music pauses when the page is hidden. The map and capital share the smallest supplied ambient track, and
  the replay uses the next-smallest track. Both are original MP3s because ffmpeg was unavailable.
- Kingdom results carry the building and region IDs or the battle ID, region and outcome. The client compares
  confirmed snapshots and uses the existing Step 6 lines. Marches get a line with the dispatched troop count
  and destination. The map marks the source, the capital highlights the finished plot, and a successful capture
  raises the winner's colours. The existing battle share action copies a group message from the result card.
- Live battle results and replay hits use small Phaser particle bursts and camera shake. Reduced-motion mode
  shows the result and its location immediately with a static marker. The client renders these effects with
  the existing gameplay timers, simulated outcomes and API permissions.

## M4 step 8 — Replay in Tiny Swords

- The battle scene uses the capital's 64 px grass tiles, streets, stone faces, palisades, gates, towers,
  moat and rubble. The battlefield extends to the approach cells recorded in the log. Outpost battles
  show the recorded field posts. Capital reports without a building snapshot show a basic keep.
- Each visible squad uses a faction sprite and the recorded head count. Siege crews use Tiny Swords
  hammer pawns. The pack has no death sheets, so a lost squad falls and fades at its recorded cell.
  Archer and tower shots use the pack's arrow sprites, and breaches swap the wall for rubble under pack dust.
- The Phaser clock samples walk, attack and effect frames from the replay tick. Pausing freezes that
  clock. Scrubbing rebuilds the same state and poses from `replay/state.ts` without playing hit sounds.
  Reduced motion shows static poses and effect markers. The replay retains Step 7 audio and live hit effects.
- The Phaser HUD owns the timeline, speed, heat map and zoom. The report uses the existing panel kit
  for defender lessons, attacker hints, and the practice rematch comparison and repair actions.
  Public v2 links run the same scene with the names in the public report. First-generation links show their
  existing text report.

## 2026-11-21 — Playtest round 1 fixes

- The audit used the 26 real v2 logs. Camp defenders could focus volleys on an approaching squad while melee
  route-finding aimed for the camp until an attacker entered it. An empty attack plan fought to the last squad.
  The open-field preset reduces per-tick damage and terrain-wide damage bonuses, engages nearby opponents,
  and defaults to withdrawal at 52% attacker loss and 46% defender loss. Explicit attack retreats and defender
  delay thresholds take precedence. Fortified battles keep their siege tuning.
- Recon uses five-unit bands for neutral garrisons and ten-unit bands for adjacent foreign garrisons.
  The estimate runs deterministic scenarios from these ranges or a dated battle sighting. A surviving bandit
  camp gains two spearmen every 24 hours since the season start or its latest battle, up to seven increments.
  Map and battle reads apply the growth at their respective timestamps.
- The GDD specifies 5% hourly army losses while food is exhausted. Scheduled events apply this to each army
  after a full empty hour, rounding down with a minimum of one troop. Recovery cancels outstanding starvation.
  Negative gold and projected depletion produce warnings. This pass uses the GDD's food penalty for depletion.
- Lost capacity discards the excess after settling resources at the old rate. Build and training refunds
  can still exceed capacity, and the stock display labels that overflow.
- Recall reverses the travelled road, including a partial edge, using awake time. An army whose source fell
  falls back toward its capital. Recall replaces the outbound event in one transaction. New captures use hold
  with troops in camp and a border warning when exposed.
- Journals snapshot the same points leaderboard used on the map and compare it to the previous points
  snapshot. The first report compares against the starting kingdom. Earlier reports keep their stored bodies, and the API omits their old region-count leaderboard.

## 2026-11-21 — Playtest round 1 politics and market

- Non-aggression is the first treaty. Players choose 12–168 game hours, defaulting to 48, and offers
  expire after 24 hours. Each side pays 20 gold on acceptance. The GDD calls for separate ally
  defence, vision, joint attacks and safe passage, so defensive and full alliances stay deferred.
  The first pass makes pacts and market access available from the HUD, with no embassy or market
  building requirement.
- Normal exit keeps the pact in force for 12 more game hours or until its agreed end, whichever
  comes first. A player can confirm a breach when dispatching a march against the pact partner.
  The public oathbreaker mark lasts 72 game hours and doubles both parties' fees when signing a
  new pact with the oathbreaker. Satisfaction falls by 20 points, applied as a 20% reduction to
  civilian output during the mark. Pending enemy marches and sieges must be resolved before signing.
  An army unexpectedly facing a pact partner after dispatch turns back.
- Public one-shot offers have a limit of five open offers per kingdom. Posting checks funds and
  acceptance rechecks both sides and debits them together. Gifts can go to any other kingdom in the
  season. Each shipment follows the existing weighted capital-to-capital graph route at 1.5×
  base travel speed with night truce. The route's third-party owners at dispatch each give a seeded
  15% raid chance. A raid loses the cargo. Delivery fills only available storage. Both parties get
  the outcome. The journal names the participants. Events at the 09:00 cutoff go into the next issue.
- The GDD calls for a bad-rate fallback merchant and leaves its prices open. The merchant accepts
  100-food, wood or stone lots, with gross returns of 25 gold or 15 iron per lot and a 20% fee taken
  from the return. Exchanges are immediate, with full payment and storage checked in one transaction.

## 2026-11-21 — Playtest round 2 fixes (army economy, pacts, splits, trade)

- **Upkeep retune.** Round 2 showed gold at 0 for two players and −41 gold/h on a march. The GDD says taxes
  are a gold source, that soldiers have a salary, and that an army outside your land "eats double" (food only).
  Three changes, all in config: (1) the abroad multiplier now applies only to food
  (`ARMY_ABROAD_UPKEEP_RESOURCES = ['food']`), because a salary does not double on a march; (2) gold salaries
  are halved or better: swordsman 1 → 0.5, archer 0.5 → 0.25, knight 1 → 0.5, catapult 2 → 1, ram 1 → 0.5 per
  hour (food unchanged); (3) houses pay tax gold, `HOUSES_TAX_GOLD_PER_LEVEL = 5` per level (houses L3 adds
  15 gold/h to the capital's 20). Check: a kingdom with houses L3 (cap 180, 140 free places), two river farms
  L2 and a 45/30/25 spearman/archer/swordsman army of 140 has food +98 and gold +7 an hour at home, and still
  has positive gold abroad (only food doubles). Before the change the same army paid 56 gold/h against a 20 gold/h income.
  The test `keeps a full army affordable at home without selling anything` guards this.
- **Marching to your own land is not "outside your land".** Armies bound for a region you own, including the
  merge-armies and drop-a-garrison marches, pay the home price; foreign targets pay the abroad food price from
  departure. (Before, every marching army paid double, which is why merging armies made gold fall.)
- **Dismiss.** `POST /kingdoms/:id/dismissals {regionId, units}` removes standing troops, frees population,
  refunds nothing, and warns about exposure if it empties a border region. Marching columns cannot be dismissed.
- **Warnings before orders.** Training and march previews list every resource whose net income would be below
  zero afterwards, and say which are newly negative. The bot refuses a newly negative order without `--yes`;
  the app turns the button red ("train anyway"). The server stays permissive: it is a warning, not a rule.
- **March split.** `units` is what leaves the start region (troops left out stay as its garrison); optional
  `drops` take troops out of that column to stand in your own regions the road passes, each as its own short
  march. At least one soldier must keep marching. Exposure of the start region is shown before sending.
- **Pacts.** Renewal is one command, `treaty renew`: on an active pact with no notice given, the first side
  asks (new columns `renewal_by`, `renewal_hours`), the partner's `renew` completes it and adds the same
  duration, each side paying the fee again; on a pact that just ended it sends a fresh offer with the same
  terms. A push goes to both players 6 game hours before an active pact ends (`DIPLOMACY.endWarningHours`),
  and the daily journal lists pacts ending in the next 24 h. **Auto-renewal is not built.** The GDD fixes a
  pact's duration ("the duration they agreed") and requires 12 hours' notice to end it early, and says nothing
  about pacts that continue by themselves. A pact that renews silently would also hide the betrayal timing
  that rule 1 (politics) is about. Proposal for the owner: an opt-in "auto-renew until notice" flag agreed by
  both sides at signing, paying the fee on each renewal.
- **Trade and gifts check storage on arrival.** Accepting an offer, or sending a gift, is refused with
  `trade_receiver_full` when the receiver's storage, projected to the arrival time, cannot hold the whole
  cargo, because goods over the cap vanish. The whole deal is refused if either side would lose goods.
- **Ownership is named, not guessed.** Scout, march preview and the bot map say who holds a region right now
  (own, player kingdom name, bandits, empty land). The round 2 reports of "scout said bandits" were not a
  server mismatch: the data was live, but the bot printed the estimate kind ("adjacent") rather than the
  holder, and in bot5's case the target changed from bandits to bot1 while the army marched. A march now
  warns its owner if the target's holder differs from the one seen at dispatch.
- **ETA.** The same march showed 8.8 h and later 15.6 h because the night truce (01:00–09:00 Cairo) stops
  armies: 8 h of the wait are not travel. The preview and the status list now split "hours on the road" from
  "hours of night truce".

## Playtest round 2 fixes, pass 2: late game and catch-up (B, G) — 2026-11-21

What the code already had: the score table, a map generator that puts the Great Citadel (terrain
`great_citadel`, 390 bandits, +50% defence) at the centre, vassalage, and the 12 h capital protection after a
fall. What it lacked: citadel hold time (the points table said "not tracked yet"), phases, the bottom-3 help,
the x1.5 bounty, and anything to spend iron and stone on. Every number below is in
`packages/shared/src/config/lateGame.ts` (and `config/map.ts` for bandits).

**From the GDD, now built**

- **Great Citadel points.** An event `citadel_tick` fires every hour from day 8 and pays the kingdom that holds
  the citadel at that moment (1 point; 2 in the last 3 days). The row goes in `citadel_hours`, keyed by
  (season, hour), so a retried event cannot pay twice. Holding it from day 8 to the end is about 410 points,
  the GDD's "about 400". The citadel no longer scores as ordinary land (it was +20). A journal line says when
  it changes hands.
- **Catch-up.** The bottom group builds 25% faster (applied when a build starts) and trains 15% cheaper
  (applied at order time). A kingdom is "bottom" when fewer than N kingdoms have fewer points and it is not
  level with the leader; N = 3, or a third of the players in a small season (at least 1; 5 players -> 2). A tie
  for last shares the help, and a level start (everyone 140 points) helps nobody. Shown in `status`, the HUD
  score line and help, the daily journal, and the build and train prices (the server sends `bonuses`).
- **Leader bounty.** A win against the #1 kingdom counts x1.5 battle points (5 -> 8, rounded). Stored as
  `battles.vs_leader`, decided from the ranking before the fight changes it. The march preview and the region
  card say when the target is #1.

**Proposals (the GDD does not settle these; change the numbers freely)**

1. **Phases.** The GDD says "3 phases, each opens a new kind of play" and shows a chart we could not read. The
   smallest version: phase 1 (days 1-7) _Expansion_, take land from bandits, citadel sealed; phase 2 (days
   8-14) _Contest_, the citadel opens, its garrison weakens, hourly points start; phase 3 (days 15-21)
   _Endgame_, the last 3 days of it double the citadel points. Boundaries are whole days at 1/3 and 2/3 of the
   season (a 7-day test season gets days 3 and 6). A journal line and a push go out when a phase opens (events
   `season_phase`).
2. **The citadel garrison is beatable mid-season.** 390 bandits with +50% defence needs about 600 troops, which
   nobody has. From day 8 an unowned citadel loses 8% of its garrison a day, down to 35% (137 troops). About
   250 troops (two or three players together) take it from day 14. Once someone holds it, its defence is that
   kingdom's own army.
3. **Bandits level off.** The old rule added 2 spearmen a day for 7 days (+14), so a 37-man middle-ring camp
   became 51-56 and a mixed army of 50 lost. Now +1 a day for 3 days (+3), so the same camp stays at about 44.
   The sim says a mixed 50-man army (25 spearmen, 15 archers, 10 swordsmen) wins against 44 on any terrain.
   Inner-ring and gold-mine camps (80-123) stay a prize for joined armies, as bot1's best moment in round 2.
4. **Blacksmith as the surplus sink** (GDD: "weapon and armour upgrades"). It is now buildable (it was locked
   behind milestone 2). Each level adds 2% damage to all your troops, attacking and defending (the sim takes
   `attackerStrengthPermille` and `defenderStrengthPermille`; no value = unchanged golden logs). Level 6 costs
   about 1500 wood, 1050 stone, 630 iron, and levels are capped by the castle, so it eats exactly what sat at
   the cap in round 2. Not done: a second sink for wood (the other milestone-2 buildings still have no effect,
   so they stay locked), the expansion gold cost from the 7th region (a gold brake would hurt the bottom
   players this pass is for), and the 12 h plunder shield and protected-storage plunder (there is still no
   plunder).

## Playtest round 3 fixes — 2026-11-21

- **Recon proposal.** The GDD gives spies a reconnaissance mission. The first version costs 5 gold
  and immediately checks a rival region bordering your land. It reports only a 10-wide headcount
  bucket and is fresh for 6 game hours. A battle sighting is history from the instant combat began.
  Without fresh reconnaissance the range runs from zero to the publicly possible military population.
  The server withholds odds and casualty estimates in that case. A scout can count troops at a capital,
  but fort layout, orders and hidden traps can still make its odds unknowable.
- **Capital defence proposal.** A hostile capital march gives 15 elapsed game hours of notice.
  Someone who checks every 12 hours gets at least 3 hours to respond, including when there is a
  night truce. New owners or occupying garrisons get a fresh warning if the target changes. Working
  walls, gates or towers multiply capital defenders' damage by 2.5. Troop mix, fort layout, siege
  equipment and tactics still affect the result. After 48 hours without a kingdom check-in, the optional
  standing order staffs free wall places with reserve archers and gate places with reserve spearmen.
  Saved assignments and the selected defence rule still apply. The previous 24-hour protection on a
  capital fall also covers siege arrivals. Liberation guarantees at least another 12 hours of protection.
- **Vassal recovery proposal.** The occupier cannot take the vassal's other holdings. A third kingdom can
  fight the occupation garrison after protection expires and free the owner. Rebellion uses explicitly
  selected troops stationed at the occupied capital. The preview samples the same open-ground fight
  as live resolution against the garrison at the time of the preview. The protection against starvation
  covers at most 20 troops stationed in the occupied capital. They still cost food and lose protection
  if they leave. A scheduled rebellion uses the committed count and keeps newly trained troops in reserve.
  Tribute and rebels' fury are calculated on civilian production before army upkeep.
- **Food proposal.** Plains farms produce 50 food/h at L1 and river farms produce 100, with the same
  upgrade curve. Each house level adds 50 population places. The food bill on campaign is 1.35×
  instead of the GDD's first-pass 2×. The march warning projects depletion at the post-dispatch rate
  through the full ETA, including truce.
- **Merchant proposal.** Use 100-unit lots for any two different resources, with a 20% deduction from
  the quoted payout. The relative values preserve the original gold and iron quotes for food, wood and
  stone. 100 gold buys 320 food. Storage refusals show destination space and expected delivery
  separately from a shortfall in the resource the player is selling.
- **Army ID proposal.** Keep the same ID through whole-army moves and returns. A split leaves the
  original ID with the troops that stay and gives a new ID to the column. A merge uses the receiving
  garrison's ID.
- **Scoring proposal.** Keep the GDD's 60 points per vassal and the existing Citadel rate for the next
  test. If the same lead recurs, try at most 120 points from vassals and at most 24 Citadel points per
  Cairo day. This would retain the full standard daily Citadel award and soften the endgame multiplier.
  Bounties are marked in the map and journal and apply to either side winning against the leader.
- **Pact proposal.** The receiver gets a reminder 6 game hours before an unanswered offer expires.
  Each side earns up to 5 gold, limited by storage, when an agreed term ends without notice or betrayal.
  If players renew early, the original term still pays at its original end. Auto-renew is a proposal
  only: both sides opt in when signing, pay the usual fee each term, and either can opt out with the
  existing 12-hour notice.

## 2026-11-21: Milestone 5 direction (user)

- **Battles:** a plan drawn on the battle map itself (attacker: squads, side, order, siege targets,
  withdrawal; defender: placement on walls/gate/towers/reserve and rules), resolved automatically, and
  watchable live while it happens and as a replay afterwards. No mid-battle orders in M5.
- **Kingdom:** both a Stronghold-style capital (resource deposits, placement by distance, visible workers,
  inside/outside the walls, popularity from taxes, rations and festivals) and resource sites on the world
  map that you staff and enemies can raid.
- **World map:** redesign for calm reading (clear borders, faint roads, fewer decorations).
- **Playtests:** much faster rounds (about 15–20 real minutes a season) that bring back screenshots and
  battle videos.
- Plan: `docs/m5-plan.md`.

## 2026-11-21 — M5 step 4: popularity

- **Soldiers come out of the people.** `population` now counts everyone, soldiers included. Recruits are allowed while `people − soldiers − 20 workers` is above zero; houses raise the cap that people grow into when popularity is high. (Before, the cap was shared with a fixed 40 people.)
- **Lazy popularity.** Popularity and population are stored with a timestamp and replayed in 15-minute clock-aligned steps, so any split of the elapsed time gives the same answer. The worker only wakes (`popularity_watch`) at a festival end, a grace end, a forgotten defeat, or every 3 h while people are still moving.
- **Rule 3.** Harsh taxes (`high`, `harsh`) and short rations (`none`, `half`) fall back to normal 12 h after they were last set; people never fall below 40 or below the soldiers.
- **Open numbers.** All first-pass values are in `packages/shared/src/config/popularity.ts`; tune after the next playtest.

## 2026-11-21 — M5 step 6: the battle plan on the ground

- Attackers set start zones (flank / middle per unit type), the side, wave order, a tapped siege target and a withdraw
  rule on the target's own ground; defenders place wall troops on posts they mark and choose where the reserve waits.
  Both are optional: a plan that sets none of it plays exactly as before.
- Wall troops stand **only** on the player's posts when any are set (concentration is a real trade-off). No posts = the
  sim's farthest-point spread.
- Regions keep their M3 field editor; the capital got the new board. Details in `docs/m5-step6-demo.md`.

## 2026-11-22: Capital placement rules (user)

The capital builder 2.0 (M6 batch B) gets all three placement rules: neighbours (houses near the market or square raise
popularity, industry next to houses lowers it, granary next to farms carries faster), roads drawn by dragging (carriers
walk faster, so output rises), and walls the player draws (only what is inside is safe from burn and plunder). Every
effect shows on the ghost before placing. Numbers live in `packages/shared/config`.

## 2026-11-22 — M6 batch A

- The six tabs, HUD bell and back button, and world-map tools share Phaser Graphics seals at up to DPR 3.
  A filled gold seal marks the selected tab. The red count still flags an incoming army when that tab is selected.
- Use Western digits and the Western percent sign in player copy. The test scans client and shared source for
  Arabic-Indic digits and Arabic number formatting. Use spoken Egyptian Arabic for durations and the Cairo
  clock for arrival and people-sheet deadlines more than two hours away.
- Keep the existing display and body fonts. The Phaser text kit now defines named type roles, accepts a size
  multiplier and uses darker brown for muted text on parchment.
- Practice attackers are named for how they fight. Selecting one shows its description before the fight.
  Replay controls show elapsed playback time and call the overlay «الضربات».

## 2026-11-22 — M5 step 8: attack goals and repair

- Capture is the default. Plunder takes a bounded share of stored goods, and burn targets one exposed production
  building or staffed site. Both leave the region with its owner and send the survivors home. The step 5 site
  raid remains available. Siege uses the existing encampment, famine and surrender flow.
- The stored battle log decides survivors and fort damage. The battle-end transaction settles stock, writes damage,
  saves the result and marks the battle done. Plunder leaves a reserve and respects carrying and storage capacity.
  A capital's stores get 12 hours of plunder protection after a successful theft.
- Scorched and burned production stays reduced until repaired. The capital retains a configured output floor
  (rule 3). Repairs charge stone and wood up front and complete during the night truce too. The existing catch-up
  bottom group pays half and gets a shorter repair timer (rule 4).
- Cream text on dark plates and collision-aware placement keep names legible around the capital. The world map and replay
  render at up to DPR 3, and replay zoom uses the map's round seals and drawn glyphs.

## 2026-11-22 — G0 map taps and sheets

- The region polygon owns normal taps, including the capital. The capital card’s «ادخل العاصمة» button
  opens the town. An exact tap on one of your soldiers opens army controls. An exact site tap is a shortcut
  at detail zoom. Crates and fight banners respond where they’re drawn.
- Site chips live on the first page of the region card. Each chip opens its own site sheet in Phaser.
- The app holds one active overlay for map, capital and army sheets, resources, replays launched from the return
  card and HUD menus. Dismissible Phaser sheets share a 25% scrim and drag handle. HUD pull-down chips are 48 px tall.
- Each region has one name plate and its anchor stays inside its own territory when moved to avoid a collision.
  The capital’s plate has priority. The More view uses the light kit label on the dark «رجوع» button.

## 2026-11-22 — G1: Map 2.0 and the season lobby

- An admin opens a pending lobby with a UTC start time and a seat limit. The worker locks the lobby, postpones a short roster for 24 hours up to three times, and queues a push each time. The same transaction starts the season, lays out the map, founds kingdoms in join order, and schedules journals and phases. Admins with the signed `app_metadata.role = admin` claim can start early.
- Each wedge contains eight regions. The iron mountain is open to capture, the river camp has 6 spearmen and 2 archers, and the pastures sit two hops from every capital. Routing through the middle ring keeps the Citadel four edges away. Direct S1–I paths would put it three edges away, so M connects to its own inner region and the two neighbouring inner regions.
- Reserve wedges are separated by playing wedges. The lobby seat limit and the hard cap of 20 both bound the reserve count. The three founding regions carry 24 spearmen each and open to conquest once the 48-hour joining window closes. A late arrival takes the wedge in place, keeps 24 hours of capital protection, and gets 72 hours of guaranteed catch-up.
- Season length, gold, the Citadel garrison, the ruins-event budget, and journal size use the opening roster. Ranking catch-up and the alliance cap use the current roster. Full alliances and ruins events use these values when those gameplay systems land. Existing maps keep their regions and schedules.
- The atlas scales with the opening map size. The first camera view shows the home wedge and a neighbour on each side. The fit seal shows the whole map. The measured distances and mobile captures are in [the G1 demo](g1-demo.md).

## 2026-11-22 — G3 settlement and camp rewards

- Settlement has its own table and scheduled events. That kept civilian parties out of army upkeep, garrisons, battle and recall. Parties leave at infantry pace from the fastest owned edge and build on arrival. Both timers run during the Cairo truce.
- Rival parties may set out for the same land. The first to arrive can start building. A party that loses the claim or is intercepted returns its 8 people and half the goods it paid. Army arrival and claim events are processed in scheduled order even when one kingdom checks in alone.
- On completion, the 8 people join the kingdom headcount as a site crew. Crews fill the first generated site up to its capacity and use the next site for any remaining workers. The card previews that immediate output. Land without sites returns the people to the available workforce.
- The map keeps its existing ring positions, so camp rewards use the map radius and the frontier river identifies a G1 home camp. A military march to empty land can intercept settlers and then returns. A completed settlement claims empty land. The camp card sends a capture march. Loot uses the battle effect field and records what fit in storage and what was lost.
- The seventh region adds 3 gold/h in upkeep and −2 to target popularity. Each later region adds one more gold/h and another −2. These join the existing lazy economy and popularity calculations. The guidance beat points to a nearby home wild after the first farm, using completion of a settlement as its own evidence. See [the G3 demo](g3-demo.md).

## 2026-11-22: One economy per place (user, G7)

Option 1, the reviewer's pick in `docs/gameplay-review.md` G7: regions produce only through their site. Each region has
one site, set by its terrain (plains → field, forest → forest, mountain → quarry or iron mine, river → field ×2,
pasture → pasture, gold mine → gold). "Build in a region" becomes "upgrade the site" (levels 1–5 raise the crew cap and
the rate). Existing region buildings convert 1:1 to site levels in a migration. The capital keeps its deposit buildings.

## 2026-11-22 — M6 batch B: the capital builder

- **Build, move, draw.** One dock (ابني · الدفاع · الشعب) and a tray of cards. A ghost follows the finger with green and red ground and one chip for each rule. ✓ starts the work on screen at once (scaffolding, builder, ring and timer, sound, toast) and the server call follows in the background. A refusal brings the ghost back with the reason. Tapping a building opens its card; tapping bare ground only closes it. A long press picks a finished building up and moves it for a small cost (`CITY.move`, instant, not while it is being built, upgraded or repaired). The castle never moves.
- **Nothing reserves ground until it exists.** Before, every building had a fixed slot reserved from the start, which left a 20×20 capital with no room to design anything. Now only built or ordered buildings take ground. A building that does not exist yet only has a default slot where its ghost first appears. Every capital building (not only farm, woodcutter, quarry and mine) can be placed anywhere legal. A legal spot has no building, road, wall or deposit on it.
- **Neighbours** (`CITY.neighbours`). Houses within 2 cells of a market, or within 1 cell of the castle square, add 4 to the target popularity (the market is milestone 3, so the square is what counts today). Each workshop (smith, barracks, quarry, mine) touching the houses (1 cell) takes 3 away, never more than 9. A granary within 2 cells of a farm makes the farm produce 8% more. Popularity gets one new named reason, «ترتيب المدينة».
- **Roads** (`CITY.roads`). Drawn by dragging, 2 stone a tile, instant, up to 150 tiles. A building with an unbroken road from beside it to beside its stockpile (the granary for food, the storehouse for the rest) walks 45% less (shorter carry) and makes 15% more. Roads cannot cross buildings, water or walls. The effect is in the lazy rates, so the server stores nothing but the tiles (table `roads`).
- **Walls you draw.** Reuse of the existing fortifications: wall, gate and tower pieces close a line (moat and traps do not). The area the built pieces enclose (4-way flood fill from outside, so a corner touch still closes) is «جوه السور». A building is inside when the cell under its centre is. This replaces the fixed box of M5 step 3: with no wall drawn, every capital building is outside (more output, but burnable and plunderable). `buildings.outside_walls` is recomputed whenever walls, roads or buildings change, so step 8's raids need no change. Pieces still under construction protect nothing.
- **Not done.** «اهدم» (demolish) is not in the card: there is no server command and no refund rule yet, and it is the one way to throw away a build. It needs its own decision.

## 2026-11-22 — G4 war card

- The march preview returns the deterministic sample win share and the goals available on the target. The war card shows plunder on a region when the quote has loot. Capital stores can be protected after a raid. Burn needs a staffed site or an exposed production building. Siege tiles appear on unoccupied enemy capitals. Your vassals have no attack actions.
- The explicit siege goal is capital-only. The older `mode: siege` command remains available to existing region-siege callers.
- The «اللي يكفي» search runs in one optional march-preview request. It takes the stationed army in ascending 10% shares, reuses the request’s scouting snapshot and returns the first share with at least 65% sample wins. Shares round the total up, then keep the unit mix as closely as possible. The card keeps the result until the army or scouting changes.
- PvP win shares require fresh reconnaissance. A border scout reveals the troop range. Capital odds still need more information about the defences than a border scout supplies. The card uses the server march timeline for the Cairo truce and names a certain loss as a retreat.
- A certain loss or broken pact requires an 800 ms press on the attack button. The bot CLI requires `--yes` for weak odds and certain losses. «ارسم الخطة» opens the full form with the selected goal and troops when attacking a capital.

- **Demolition** was deferred to the capital-builder review fixes below.

## 2026-11-22 — G2 first day and capital-builder review

- Founding stations 12 spearmen and 4 archers at the capital in the same transaction as the starting buildings and regions. They come out of the existing population of 40, pay home upkeep from founding, and leave four immediate recruit slots. The same path serves season start and late joins. Existing kingdoms keep their armies.
- Population starts growing at popularity 45. At popularity 50 the founding population gains 1 person/h. The maximum crowding penalty is −5 so default settings with a steady food supply can fill the housing cap. The departure threshold is still 40. Capital and training show the same stalled-growth hint, and the shortcut sets low taxes and keeps the chosen rations.
- The G1 home river camp keeps its 6 spearmen and 2 archers during the first 72 hours. Its first normal recruitment interval then begins. The map and the battle resolver apply the same rule using the river on the frontier ring. The starter army uses the ordinary march, battle, capture, and loot rules.
- The first-day guide goes farm, barracks, camp, settlement. Accepted construction orders advance the directions immediately. Rewards still need completed work. A claimed legacy spearmen reward counts as the barracks reward. The camp glows until the army is on its way, and the settlement direction uses the existing G3 claim flow.
- Demolition removes a finished capital building and returns half of the cumulative build and upgrade cost, rounded down per resource. The castle and the last building of each storage type are protected. Construction, repairs, and training that use the building must finish first. The kingdom lock covers removal, the refund, and recomputation of rates and housing capacity. Lowering the cap keeps the current headcount and stops further growth until space opens.
- Capital tray thumbnails use the painted bounds of a single sprite frame. Coach hands point from outside their controls. Placement puts the production percentage on a separate plate and keeps deposit labels inside the visible map, suppressing labels where they collide with the ghost, its plate, or another label.

## 2026-11-22 — G5 region defence

- Own outpost cards put reinforcement, recall, the wall and the stance together. Each troop order uses the existing
  march command and takes up to 10 soldiers in the source army's unit mix. The steppers choose the nearest stationed
  army by road travel cost. Recall can use the capital when there is no reachable stationed army elsewhere. The card
  shows arrival on the Cairo clock and the strength estimate counts stationed troops.
- Forts are available to build and upgrade through the usual queue, at the existing configured resource costs and build
  times. Their own cap is level 3, independent of the capital. The level marks are palisade, moat and stone with moat.
  The map shows completed forts where the region is visible and adds a troop shield for owned garrisons.
- At battle time, 24 hours since the kingdom's last visit selects «انسحب». The saved stance is retained for when the
  player returns. A retreat starts at 40% losses and survivors march to the nearest reachable owned region by road cost.
  Forest and mountain can ambush. Current-owner reconnaissance from the attacker removes the first strike and applies
  the configured 10% damage penalty. Neutral garrisons keep their pre-existing retreat threshold.
- Terrain placement is deterministic by unit damage bonus, range, then post order. The stance command reads and updates
  only `stance` in the existing `field_orders` column. Old placement and percentage data are ignored during fights.
  The three round-one field snapshots changed for automatic placement on plains, forest and mountain. The north-approach
  hill golden still produces the same result. See [the G5 demo](g5-demo.md).

## 2026-11-22 — Cleanup of the Codex capital/review batch

- Kept: the original sandstone building atlases (`assets/capital/`, loader `kingdom/capitalArt.ts`). The same sprite shows in the town, the build tray and the placement ghost. Also kept: palms on forest deposits and the new water in the capital, with the outside-the-walls ring and labels unchanged. Pixel-art sprites stay crisp; only the two sandstone atlases use smooth filtering.
- Kept on the map: a two-line report plate on a region after a battle, with a "show report" sheet so a defeat with no replay doesn't dead-end. Taps reach the army, then collect icons, then sites, then the plate, then the region. The plate size lives in `REPORT_PLATE` in `regionStatus.ts`. Also kept: a "مهام البداية" row in the journal list.
- Kept: replays render in a portal on `document.body`. Before, the overlay was trapped in the screen's stacking context, so the HUD and tabs took touches above and below it.
- Dropped: the rewrite of the capital HUD, the mission banner and the capital-to-map frontier jump, the dark-green panel theme, the people-panel regrouping, the restyled replay HUD, the first-day farm step opening the capital, the hard-coded scenery and camera changes, and the `vitest --configLoader runner` workaround. The capital-pilot and formation-lab prototypes were dropped as code. Their ideas stay as undecided proposals in [capital-redesign-proposal.md](capital-redesign-proposal.md) and [battle-redesign.md](battle-redesign.md). Everything Codex wrote is saved on branch `backup/codex-dump-2026-11-22`.
