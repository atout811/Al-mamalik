# Progress

## Where we are (2026-12-01): design v2 reset

- The test season (20–26 Nov) failed. None of the friends liked the game. The capital city-builder had no meaning,
  the UX was bad and the UI wasn't consistent across screens.
- The design was rewritten:
  - `docs/GDD.md` v2: rooms, building on map regions, auto-chess battles with a formation per region.
  - `docs/visual-language.md`: the free Tiny Swords "small world" diorama, wood and paper UI.
- All older docs, plans, demos and reviews are in `docs/archive/`, and they are history only. That includes the
  v1 GDD, `decisions-v1.md`, `progress-v1.md`, and the side discussions in `archive/design-v2/`.
- The code still implements v1: capital builder, old battle sim and old schema. Nothing from v2 is built yet.
- Old step lists (M6 C, G6–G8, J1, review batches) are cancelled.
- 2026-12-01: step 0 (`v2-cleanup`) is done. Deleted: capital builder and roads (incl. the unapplied migration),
  CapitalScreen/TownScene, people panel, long siege, population/popularity/taxes/festivals, guidance/quests,
  settlements, citadel hourly points and the market. Parked (files kept, routes, events and entry points off):
  treaties, caravans/trade, scouting (`previewMarch` in `scout.ts` is still used) and vassals (`battle.ts` still
  calls `beginVassalage`/`freeVassal` until step 9). Left for later steps: the `great_citadel` terrain (step 3)
  and the capital fort pieces (step 4).
- 2026-12-01: step 1 (`v2-schema`) is done on its branch. Migration `20261201120000_schema_v2` wipes the v1 game
  tables and adds rooms, room members, region sites/slots/sightings, garrisons, army units, formations and
  templates (see `docs/decisions.md`). **Not applied to the live Supabase project yet; that waits for the user.**
  All v1 game services and routes are deleted (reference: commit `bbc3931`); the server keeps auth, profile, push,
  share links and the event runner with no handlers. The playtest seeds a room + season; bots only check in and the
  bot CLI is gone until step 11. The client still calls v1 routes and shows nothing useful until steps 2–4.
- 2026-12-01: step 2 (`v2-rooms`) is done on its branch. Players create a room (6-character code), invite by
  code or `?join=CODE` link, see the lobby (members with colour flags, empty seats, copy link/code), and the owner
  starts the season, which lands everyone on a placeholder map (graph, capitals with flags and name chips). All
  screens are Phaser panels; the only DOM is the name/code input. Playtest bots now go through create/join/start.
  The v1 kingdom view (HUD, map, command) is no longer reachable until steps 3–4 rebuild it.
- 2026-12-01: step 3 (`v2-mapgen`) is done on its branch, mobile gate still open. Seeded symmetric generator
  (`generateSeasonMap`, 3–20 players, tests for 3/8/12/20), the server writes regions, roads, sites, slots and
  bandits at season start and serves the map through fog of war; the client draws the island in Phaser (borders,
  roads, sites with ★, castles, clouds, nameplates, far-zoom flags with non-overlapping chips) with a minimal
  region card sheet. Farm field and iron mine are drawn placeholders. Not yet checked in the browser (see report).
- 2026-12-01: step 4 logic half (`v2-build-logic`) is done on its branch. Shared: production per site,
  build costs/times, lazy stockpile with 12h cap + storehouse, 2+3 queue with a capital lane, supply lines (cut off
  = half), refunds. Server: `POST /rooms/:id/build/{site,slot,upgrade}`, `POST /rooms/:id/build/:entryId/cancel`,
  `GET /rooms/:id/economy`; `build_complete` events finish builds idempotently and push. The map payload adds
  owner-only site rates, region supply/production and `economy` (stockpile + queue). No UI yet.
- 2026-12-01: step 4 UI half (`v2-build-ui`) is done on its branch, **mobile gate still open** (the playtest
  servers could not be started from that session). Season map: HUD bar with the five resources (current / cap,
  rate, near-cap gold, "مليان"). Own-region card: site rows with build/upgrade, cost and time, slot picker,
  kingdom queue with live timers and cancel (confirm before a 50% refund), cut-from-capital chip; short
  resources are named in a toast. A pawn hammers on the map where an order runs; a gold ring when it ends.
- 2026-12-01: step 5 (`v2-battle-sim`) is done on its branch. `simulateBattle(attacker, defender, arena, seed)`
  in `packages/shared/src/battle/`: 3×5 halves with a 2-column gap, 5 units, ×1.5 counters, §8 luck, reserves,
  fence/wall/tower, forest/mountain/river, 30 rounds, joint attack; log `sim_version` 2. Golden files and a
  500-seed sweep pass (see `docs/decisions.md`). The v1 `simulateBattle` is gone; its log types stay for the client.
- 2026-12-01: step 6 (`v2-arena`) is done on its branch, **mobile gate still open** (no servers started from that
  session). Server: battles store seed + log (`recordBattle` for step 9), `GET /battles/:id` for the two sides,
  `GET /rooms/:id/battles`, rate-limited `POST /rooms/:id/training` (5 dummy armies), public `/s/:token` and
  `/shared/:token` now serve the v2 replay view. Client: Phaser arena scene (terrain variants, squads of 3
  figures with owner-colour badges, arrows, heal glow, crits/broken walls as moments, routs, deaths, fort pieces),
  header bars + round counter, Egyptian narration, play/pause, 1×/2×, skip, share, result card; training arena
  from a new map seal; the share link opens straight into the replay. Dev check without a server: `?arena=walled`.
- 2026-12-02: step 7 (`v2-train`) is done on its branch, **mobile gate still open** (no servers started from that session). Barracks batches (levels 1–3), garrison per region, lazy food and gold upkeep in the stockpile rate, hourly starvation event, `train`, `cancel_train` and `move_garrison` routes, worker completions with push, and a train panel, garrison card, move-troops flow, upkeep lines in the resources sheet and a food warning chip on the map. Arena narration now names the army. Migration `garrison_moves` is not applied live.
- 2026-12-02: step 8 (`v2-formations`) is done on its branch, **mobile gate still open** (no servers started from that session). Shared rules (validate, fill a template fairly, fit to the garrison, place fort pieces, sim input), region defence and army attack formation routes, up to 5 templates with link/unlink and a default, the formation read at battle time (`resolveRegionDefence`/`resolveArmyAttack` for step 9), and a full-screen Phaser formation editor from the region card: drag or tap-tap squads and fort pieces, size stepper, reserve strip, template menu, try it in the training arena, unsaved-changes guard. No migration.
- 2026-12-02: step 9 logic and server half (`v2-march-logic`) is done on its branch; the map screens come next. Shared march rules (≥3h, slowest unit, truce shift, 3h warning, loot ≤20% capped by carry, burn, occupation + 12h half output), `POST /rooms/:id/armies` and `.../armies/:armyId/recall`, events `army_warning`, `army_arrives`, `army_returns`, `region_stabilized`, battles stored with seed + log, and `armies`/`warnings` in the map payload. Migration `march_battle` is not applied live. Bots don't march yet. See `docs/decisions.md`.
- 2026-12-02: step 9 UI half (`v2-march-ui`) is done on its branch, **mobile gate still open** (no servers started from that session). From my region's card "هجوم" lights the reachable lands, then a setup sheet (units, auto / attack template / hand-made formation in the step 8 editor's new attack mode, occupy or raid with loot or burn, server-previewed arrival with the truce shift, red "ابعت الجيش"); bandit and enemy cards offer the same. Armies walk the roads as 3 small soldiers, merged per road with a count, own timer chips, red ⚠ chips for attacks on me, others dimmer, dots at far zoom; tapping one opens a sheet with recall and formation. Red warning banner under the HUD, battle toast + "شوف المعركة", recolour on capture, smoke on burned sites (24 h), "بيستقر" chip, loot sack on the way home. Server: `burned` per region, `legEndsAt` per army, `POST /rooms/:id/armies/preview`.
- 2026-12-02: step 10 (`v2-journal`) is done on its branch, **mobile gate still open** (no servers started from that session). Worker event `daily_journal` (09:00 Cairo, self-rescheduling, one entry per season and day) writes battles with replay links, region changes, a score table (`JOURNAL_SCORE`), بطل اليوم and خيبة اليوم, and pushes every member. Results inbox: `inbox_items`, `GET /rooms/:id/inbox`, `POST .../inbox/seen`, a sticky stack of result cards, a bell with the unseen count and an inbox sheet. Journal screen from the menu with the replay rows and "انسخ للواتس". Migration `journal_inbox` is not applied live. See `docs/decisions.md`.
- 2026-12-02: step 11 bot half (`v2-bot-season`) is done on its branch. `pnpm playtest:season --players 6 --seed 1` plays a whole 21-day season headless (in-process DB, no servers, 26–75 s) with builder/raider/turtle bots, checks the invariants every day and writes `.playtest/season-report/`. It found and fixed one stockpile bug (stored amount above a shrunken cap). Balance findings (attacker wins ~80%, gold always empty, no garrison outside barracks regions, swordsman/healer unused) are in the PR report and not yet tuned. The real run with friends is still to do.
- 2026-12-02: fast test seasons (on `v2-balance`, not committed yet), **mobile gate still open** (no servers started). The room owner sets length (1–21 days), speed (×1–×24) and the night truce in a new "إعدادات الموسم" card in the lobby; the server scales rates and every duration by the speed, the journal comes once per game day. No migration (`seasons.config`). See `docs/decisions.md`.

## Design review (2026-12-04): open findings, nothing approved or built yet

Independent reviewer pass on `v2-balance`: played bot1 in the playtest client at 390 px, ran fresh bot seasons
(`p6-s4`, `p12-s5` in `.playtest/season-report/`) and a sim experiment (100 seeds each, plain, equal budget 6000).
Verdict: the loop is a good-looking numbers game; "politics over numbers" and "battles by brains" are not in it yet.
Suggested order: 1 → 3 + 2 (config only) → 4 → 5.

1. **No politics in the loop.** Treaties, betrayal, scouting, vassals and messages are all out; capitals can only
   be raided. Smallest change: bring back non-aggression + a public oathbreaker mark (parked code). Test: 5 friends,
   3 days at ×4, count WhatsApp messages about the game.
2. **Numbers decide battles.** Mirror army 47% attacker wins; +10% troops → 97%, +15% → 98%. The sim follows GDD §8
   ("15% better wins 90%+"): the rule itself kills upsets, and the 3h warning shows size, so the defender knows the
   result with nothing to do. Proposal: 15% → ~70%, keep 90% for 30%+.
3. **Dominant army.** 5 swordsmen + 3 archers beats every equal-cost army 90–100% (the mixed army with a healer
   98%). Mono-unit counters are 0/100. Bots train swordsmen most (1598 / 2131). Proposal: swordsman cost ~60 or
   attack 3.5, counter ×1.3; tune until no army beats all others above 80%.
4. **Formation has one right answer and is blind.** 30 random placements of the same troops: median 18%, careless
   0%. The defender's formation is hidden and scouting is out. Proposal: the warning always shows unit types, so
   both sides adjust blind to each other's final formation during the 3h.
5. **Resources that never bind.** Wood/stone at cap 40–42% of kingdom-days, empty 2–3%; food at cap 56%; 550+
   refused upgrades. Proposal (remove, not add): merge wood and stone into one "building materials".
6. **New player.** Training is 5 scrolls down one long region card; no first-step guidance; header says day 3/21
   while the server says 4/22; level-1 builds of ~10 min reward sitting online on day 1.

Fine in the sims: no snowball (ranks move between days 7 and 21); fort lvl 3 holds 50–83%.
Needs real friends: are replays watched, is the journal pasted to WhatsApp, does the 3h warning feel tense or dreadful.

**Second pass (UI/UX + gameplay, same day).** Played map, region card, bandit card, training list, training arena
and the `?arena=walled` replay at 390 px. Compared with Neptune's Pride, Subterfuge, Diplomacy, Clash of Clans,
TFT and Polytopia (from the reviewer's knowledge, not new research).
- Observed: ~15 s black screen on load with no loader; one region card holds sites, slots, units, queue, formation
  and garrison in a single long scroll; no kingdom-wide army or economy view; the ☰ menu did not respond in 3 taps
  (journal not reached); the training-arena opponent tap did nothing; the replay takes ~25 s to reach round 1 and
  the result card says who won but not why; bandit strength "only by scouting", which is not in the loop;
  region chips are truncated ("هضبة الذ…").
- Good: the map reads well (stars, owners, roads); the bandit card points to the next step ("روح للثكنة");
  the arena looks like a game; the result card offers "اتفرج تاني / جيش تاني".
- Gameplay: about 18 systems (5 resources, sites + stars, 5 slot buildings, 5 units + counters, 3×5 formation,
  fort pieces, templates, 4 terrains, garrison + home guard, upkeep, desertion, supply, stabilisation, raid
  loot/burn, truce, warnings, 2+3 queues) while the social systems are out. Reference games that live on
  friendship and betrayal keep the economy tiny (Neptune's Pride: one currency, three upgrades; Subterfuge: one
  resource, battles you can preview) and put the depth in movement, timing and talk.
- Proposed structure (not approved): map as home; region card in 3 tabs (الأرض / الحامية / أوامر); a bottom bar
  with 4 tabs (الخريطة / الجيش / المملكة / الأخبار); a "what now?" chip with 1–3 suggestions; an economy of 3
  resources (أكل، مواد، دهب). Option to discuss: a daily order phase resolved at a fixed hour (Diplomacy style).

## Next: v2 build plan (agreed 2026-12-01)

Goal: the smallest loop 4–5 friends can play. One branch per step; each ends with passing checks and something
visible. Approach: delete dead v1 code, wipe v1 game tables, and rewrite the game services on a v2 schema.
Keep auth, worker + scheduled events, lazy resources, truce/time, push, share links, the playtest harness, the
UI kit, Tiny Swords asset loading and RTL helpers.

0. **v2-cleanup.** Delete: capital builder + roads (incl. the unapplied `capital_builder` migration), TownScene,
   CapitalScreen, peoplePanel; long siege (`siege/starvation`, `services/siege`, `sieges`); population,
   popularity, taxes, festivals; guidance/quests, settlements, citadel, market. Park treaties, caravans, scouting
   and vassal code (keep files, unwire routes). Keep the old sim until step 5. Build and tests green.
1. **schema-v2.** One migration: `rooms`, `room_members` (invite code), seasons under rooms, `region_sites`
   (kind, stars, level), `region_slots`, `formations`, `formation_templates`. Drop v1 game data tables.
2. **rooms.** Create a room, invite by code/link, lobby, start a season. Phaser scenes.
3. **mapgen-v2.** Richness tiers, 1–3★ sites, slots, terrain, balanced starts, bandits on neutral land.
   Sites and stars visible on the map.
4. **build.** Site buildings and slot buildings (barracks, fort, storehouse); 2 active builds + queue of 3,
   capital's second queue; one stockpile, 12h cap. Region card sheet.
5. **battle-sim-v2** (`shared` only). 3×5 boards, 5 units, ×1.5 counters, §8 luck, fence/wall lvl 1–2,
   terrain, reserves, 30 rounds. Golden-file tests and a seed sweep for the 90% rule.
6. **arena.** Replay reads the v2 log; public share link (`/s/:token`, no login); training arena vs a dummy army.
7. **train.** Barracks batches, garrison per region, food and gold upkeep.
8. **formations.** Defence formation per region, up to 5 templates (ratios + positions), player sets squad sizes,
   drag squads onto the board; attack formation for marches.
9. **march-battle.** ≥3h marches, 3h warning + push, truce shift; arrival fires the battle; occupy or raid
   (loot ≤20% / burn); bandits; map recolours. Capitals can only be raided in this loop.
10. **journal-v2** (done). 9:00 journal: battles with replay links, region changes, simple score, copy for WhatsApp.
11. **playtest.** Update bots to play the loop, then a real run with friends.

**Out of this loop:** treaties, betrayal, joint attack, caravans/trade, scouting (except the warning),
capital capture with vassal/free choice, supply lines, absence shield, catch-up bonuses, expansion gold cost,
titles, the great citadel, squad orders (auto only), fort lvl 3 and traps, watchtower, live watching,
private messages.

Also open: settle the balance questions in `docs/GDD.md` §15 on the simulator (from step 5).

## Environment

- **Supabase projects:** two of them.
  - **Dev:** `veqnaetalbqvvdzthuew` (eu-central-1). The local `.env` and the Supabase MCP server (`.mcp.json`) point here.
  - **Playtest (live):** `sssmxfuakzooxovzkaju`, used by https://al-mamalik-playtest.pages.dev and the Northflank
    API (`p01--mamalik-api--n64g2h6c9j4f.code.run`). The project's `.mcp.json` server cannot see it, but the claude.ai
    Supabase connector can (pass `project_id`). Its schema came from `supabase/apply-v2-live.sql`; later migrations go
    in via `supabase/apply-live-catchup.sql`. Checked 2026-12-02: up to date through `20261202140000_desertion`.
- **`.env`** (git-ignored) has everything filled in. `DATABASE_URL` uses the **session pooler**
  (`aws-0-eu-central-1.pooler.supabase.com:5432`). The direct `db.…` host is IPv6-only, and this machine can't
  reach it.
- **Auth tokens are ES256, verified against the project's JWKS.** No JWT secret is needed.
- **Migrations:** see `supabase/migrations/`. The list of applied migrations is in `docs/archive/progress-v1.md`.
  `20261122094422_capital_builder` (roads) was never applied and belongs to the v1 capital builder.
  When you apply a migration through MCP, rename the local file to the version Supabase records.
- **Run:**
  - `.claude/launch.json` has these configs:
    - `server` (:3000).
    - `client` (:5173, proxies `/api` to the server).
    - `playtest-api` (:3100, local DB in `.playtest/`, fast clock).
    - `playtest-client` (:5180).
  - Playtest players open `http://127.0.0.1:5180/?playtest=bot1` (bot2, bot3 and so on for the others).
  - Details are in `docs/playtest.md`.
- **pnpm 10.12.1** is installed globally. Node 25 on this machine has no corepack.

## Working agreement

- **Save tokens.** Use a fresh session per step and ask all questions in one batch at the start. Filter command
  output down to summaries. Delegate only medium, self-contained coding tasks to cheaper models.
- **A step is finished when:**
  - Format, lint, typecheck and tests all pass.
  - `docs/decisions.md` is updated if a rule was decided.
  - The demo note is in the PR or commit, not a new file in `docs/`.
  - The work is committed on the step branch. The main session reviews it and merges it to `main`; step
    sessions don't merge.
- **Mobile gate for any step that touches a screen. The user's top priority.**
  - Check the screen in the playtest client at **360, 390 and 430 px** wide (portrait), and also at 812 px tall
    and 640 px tall.
  - Nothing overflows, gets clipped, or scrolls sideways. Nothing hides behind the HUD or the bottom nav.
  - Every touch target is at least **44×44 px**, with at least 8 px between neighbours.
  - Text follows the minimum sizes in `docs/visual-language.md`: 12 px, or 14 px for anything you decide from.
    Text over the map sits on a chip or ribbon.
  - The layout is RTL: the start side is on the right, and numbers and arrows read correctly.
  - The screen is built only from the components in `docs/visual-language.md`. It doesn't introduce new styles,
    colours or fonts.
  - Every action gives instant feedback (pressed state, motion or toast). Every list and screen has an
    empty state. Errors show as in-game messages, never raw text.
  - Attach screenshots at 360 and 430 to the commit message or the report. If any screen has Arabic text drawn
    by Phaser, list it as "check on a real phone".

- 2026-12-02 deploy-prep: root `Dockerfile` (SERVICE=server|worker, runs via tsx), `.dockerignore`, `CORS_ORIGINS` env on the server, client `_redirects` for Pages, and `docs/deploy.md` (Northflank + Cloudflare Pages + Supabase). Not yet deployed; the Docker build was not run here (no Docker on this machine).
- 2026-12-02 balance pass (`v2-balance`): unpaid wages cause desertion (2%/h), free home guard, more gold, steeper site upgrade costs. Bot seasons (seeds 1–3, 6/12 players): attacker wins vs players ~62% (was ~82%), gold empty ~20% (was ~75%). See `docs/decisions.md`.
