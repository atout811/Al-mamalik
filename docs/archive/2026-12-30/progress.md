# Progress

Current state only. When an entry here is finished and released, move it to `docs/archive/progress-2026-12.md` (or a new file for
the month). Everything before 2026-12-29 is already there, word for word.

## Current handoff

- **Game:** Tactical Ranks (`sim_version: 15`) is the only battle system for new battles; Hex (`sim_version: 11/12`) only replays old
  logs. The look is painted Arabian Dawn.
- **Live:** `codex/deploy-playtest` at `75c780a` (2026-12-29, next-season war rules). The trial season in "تيست" keeps its own rules.
- **Next season:** ideas, owners and status are in [الممالك Version 2](al-mamalik-version-2.md).

### Branches (2026-12-30)

- `main` is the main branch and GitHub's default. Start every branch and worktree from `origin/main` and merge finished work into it.
- `codex/deploy-playtest` is what Northflank and Cloudflare Pages build. **Never check it out or commit on it.** To release, on the
  owner's word: `git push origin main:codex/deploy-playtest` (fast-forward only, never forced). Migrations go to the live DB first.
- The main folder `Al-Mamalik` stays on `main` with no uncommitted work. Uncommitted docs there, on an old branch, are what blocked
  the checkout of the deploy branch before.
- Worktrees with uncommitted work, not touched by the cleanup: `../Al-Mamalik-river` (`feat/v2-bridge-river`), `../Al-Mamalik-achievements`
  (`feat/achievements`), `../Al-Mamalik-v2sim` (`study/v2-war-rules`), `.claude/worktrees/agent-a7d38b7aedc292325` and
  `.claude/worktrees/fix-garrison-cap-stepper`. They started from the deploy branch: bring `main` in before merging them.
- Before the cleanup: tag `pre-cleanup-2026-12-30` has every deleted file. The local branch `archive/local-work-2026-12-30` also has the
  map look trial page (`look.html`) and its art scripts, which were never on GitHub.

### Active work

- **2026-12-30 · `MAP-01` 95 regions with open roads approved and in the code (Claude).** Same worktree and branch as the river map, not
  committed. `RIVER_LAYOUT` in `config/mapgenRiver.ts` replaces the 73 region layout. It adds two lands for each kingdom between its reserved lands and the bridges; the world is
  1.127 times wider, so lands keep their size. Run with `--map river`. 182 roads; castle 6 roads away, not 5; nearest tower 4 or 5.
  - **Simulated, 11 bots, `--war`, full 7 days, the same 6 seeds each, averages,** 73 / 95 with mountains between the new lands of two
    neighbours / 95 with a road there (the approved one). Keen bots: player battles 228 / 210 / 226; on day 2 15 / 6 / 8; in
    the middle 108 / 80 / 75; opponents per player 5.1 / 4.3 / 4.8; free land after day 2 15 / 25 / 26, after day 4 2 / 2 / 2; first-to-last
    gap 155 / 157 / 152 (varies too much to rank). Bots with 2 or 3 visits a day, 73 / 95 with mountains: player battles 15 / 6, free land at the
    end 24 / 39. No invariant broke.
  - **Clear:** 95 calms day 2 and gives each player more land, but free land still ends on day 4 or 5, and the middle is quieter. The size of the
    map does not make free land last. **Hypothesis:** guards or army cost would. Bots cannot show whether it feels roomier.
  - **Checked:** shared map 95, client map drawing 7 and server river 3 tests after the change, the whole client season folder (1,109) before it, types, lint, format; seen at 390 px in headless Edge, 60 frames a
    second, home, middle zoom and world. Not on a real phone. `run.ts` now prints a `river:` line with these numbers.
- **2026-12-30 · `MAP-01` map events simulated on the `arena` shape, no approval (Claude).** Hesham asked to rethink the map, with events on the
  map itself, and to try "tide" (middle under water, opens in steps, part floods again). No game code changed; `tide.ts`, `run7.ts` and
  `sum7.mjs` are in the same scratchpad and edit only the in-memory test database.
  - **Simulated, 11 keen bots, `--war`, full 7 days, 4 seeds each, averages,** in the order static / opens at 48 h and 96 h / the same plus
    a flood for the last 36 h / towers move daily / opens at 24 h and 96 h / that plus moving towers. Player battles 259 / 255 / 248 / 259 /
    250 / 257. Middle battles after hour 121: 47 / 48 / 23 / 51 / 48 / 41. Day 2 battles 23 / 39 / 35 / 24 / 24 / 24. First-to-last gap
    134 / 122 / 135 / 111 / 159 / 138. Kingdoms left with their core only 2 / 1 / 1 / 0.3 / 1.8 / 0.5. No invariant broke.
  - **Clear in every seed:** the flood halves late fighting in the middle, and opening at 48 h crowds day 2. The gaps vary too much between
    seeds to rank the rest; moving towers look best. Bots cannot show whether new land is exciting. Moving towers were not tried on `river`.
  - **Preview drawn (no approval, no game code changed):** `arena`, `river` and `passes` (the river's roads, with ridges in place of water) in the
    real `SeasonMapScene`, 11 players, 73 regions, headless Edge at 390x760 and full size. Files in the same scratchpad under `look/`
    (`preview.ts`, `capture.mjs`). Every road has a shared border or a bridge and none crosses a third region. Not checked on a phone.
  - **Hesham picked `river` on 2026-12-30** (`docs/decisions.md`). Moving towers were then simulated on it, not approved.
  - **Simulated on `river`, fixed / moving towers, 11 keen bots, `--war`, full 7 days, the same 6 seeds each, averages:** player battles
    249 / 267 (more in 5 of 6 seeds); first-to-last gap 149 / 136 (smaller in 4 of 6, not reliable); battles at a tower 44 / 40; middle
    battles after hour 121 44 / 47; different opponents 5.5 / 5.0; kingdoms with their core only 1.0 / 1.2. No invariant broke. The smaller gap
    seen on `arena` is not confirmed. A tower on outer land drew as many battles a day as one in the middle (2.0). Bots do not know
    the next place a day ahead, so preparing and bargaining are not measured.
  - **Second drawing of `river`, a proposal:** existing sand, palm, wood and mountain art in the middle, towers 1.5 times larger on a gold
    ring, a dashed ring where the tower goes next (`look/capture2.mjs`). Desktop render only.
  - **Decided 2026-12-30:** 73 regions; fixed towers, daily moving as a season option; the second drawing was rejected.
  - **Three concept pictures; Hesham chose the royal garden with touches of the ancient capital:** made by Codex image generation over the `river` drawing: royal garden, castle mountain, ancient
    capital (`look/art/garden.png`, `highland.png`, `oldcity.png` in the scratchpad). Pictures only, not game assets.
  - **Royal garden pieces previewed (2026-12-30, not approved yet):** 26 cut pieces from Codex image generation (trees, orchard, cypress,
    rocks, ruins, fountain, flowers, blossom, a new tower lit and unlit) stand in the real `SeasonMapScene` with a brighter ground, a lake
    round the castle and six bridges. Audit: 73 regions, 138 roads, 17 bridges, no road without a shared border and none through a third
    region. Seen in desktop headless Edge at phone size only; not on a real phone, frame rate not measured, no game code changed.
    Raw sheets, prompts, cut pieces, preview code and pictures: `art-src/premium/raw-garden/` (git-ignored, this computer only).
  - **Approved 2026-12-30:** Hesham approved the garden pieces; they are in the game on `feat/v2-bridge-river` (below).
- **2026-12-30 · `MAP-01` river map and `MAP-02` reserved lands built, not committed, not merged, not live (Claude).** Worktree
  `../Al-Mamalik-river`, branch `feat/v2-bridge-river` from `75c780a`.
  - **Map (73 regions, replaced the same day by 95, above):** `mapgenRiver.ts` (config and generator): 11 players, 73 regions, 138 roads, 11 river bridges, castle 5 roads from every
    capital, fixed towers on 4 banks. The nearest tower is 3 roads away for 8 capitals and 4 for the other 3. Other room sizes fall
    back to the islands map. `riverGeometry.ts` draws it.
  - **Reserved lands:** `core_of_kingdom_id` is set at the start while the land stays neutral, so no migration. The server refuses every
    other kingdom's march, redirect and preview (`region_reserved`); once taken it is core land. The guide picks it first and the
    region card says whose it is.
  - **Royal garden in the game (approved pieces, same day, same branch, not committed):** `tools/art/build_garden.py` packs 22 pieces into
    `season/garden.webp` (430 KB) and the lit tower into `landmark-tower-garden.webp`. `gardenPlan.ts` places them, each region by itself,
    off roads, sites, building slots, streams and the lake shore; unseen land shows none. `riverGeometry.ts` adds the castle's lake and six
    bridges (drawing only, the lake is the castle's land). `mapGround.ts` paints the brighter ground. A held tower's pennant takes the
    holder's colour in place of the small flag. Other maps keep their look.
    Client 1,330 tests, types, lint, production build. Headless Edge on this computer: ground painted in 1.0 to 1.4 s and about 57 frames a
    second; with the processor slowed 4 times, 2.2 s and 53. The slow opening seen before was the covered browser pane (1.5 frames a
    second), not the map. Seen at 360, 390 and 430 px: start, world, middle, castle. Not seen on a real phone.
  - **Checked:** shared 562, client 1,325 (1,122 of them, `season` and `guide`, again after the last card text), server 297, worker 14
    tests; types, lint and format of the changed files. One 4-day season of 11 keen bots (`--map river --war`): 87 battles, attackers
    63%, 0 violations. Seen at 390x844 in the browser pane: world, home, both reserved cards.
  - **Not checked:** a real phone, the guide played through to both lands. The daily moving-towers season option is not built. `LIVE_SEASON` still uses the islands map; the patch note
    goes in when it switches.
- **2026-12-30 · `MAP-01` new shapes simulated, no approval (Claude).** Hesham fears the ring will look dull and found an 11-island "necklace" idea too: players
  isolated, too little clash in the middle, islands not required. Compared one continent with an open middle (`arena`, 73 regions), the
  same with a ring river and 11 bridges (`river`, 73) and two facing rows (`valley`, 80). No game code changed. Scripts are only in the
  session scratchpad `.../368214114055/scratchpad/shapes` (`maps.ts`, `metrics.ts`, `run.ts`); they import `../Al-Mamalik-war`.
  - **Road counts, 11 seats, first 3 land steps after the core:** rivals in reach: live map 4 to 6, ring 2, necklace 2, arena 6, river 6,
    valley 5 to 10. Castle distance is equal for every seat except in the valley (3 to 5). The ring is an approximate rebuild.
  - **Simulated, 11 keen bots, `--war`, first 4 days, 3 seeds each, averages:** player battles live 123, ring 84, arena 123, river 124,
    valley 110; different opponents per player 3.4 / 3.0 / 4.1 / 3.9 / 4.4; players with at most one opponent 1.3 / 2.0 / 0.7 / 0 / 0.7;
    points gap 73 / 99 / 87 / 87 / 79; battles at castle or towers 27 / 14 / 25 / 19 / 21.
  - **Limits:** 3 seeds, so only the ring's lower fighting is clear. New maps start with the 3 core regions already owned, the live map with
    one; about 140 neutral guards were counted as the players' in all maps but the live one. The count of battles near the castle failed in
    some runs and is not used. Not drawn in the real map scene, no phone, no real people. **Next:** Hesham picks a shape to preview.
- **2026-12-29 · `WAR-01` implemented for new seasons, merged and live (Claude).** Worktree `../Al-Mamalik-war`, branch
  `feat/v2-war-rules` from 762ab4b. On Hesham's word fast-forwarded to `codex/deploy-playtest` as `75c780a`. Gate `seasons.config.warRules` (`LIVE_SEASON.warRules: true`);
  running seasons keep their rules. Numbers in `packages/shared/src/config/warRules.ts`, logic in
  `packages/shared/src/season/warRules.ts` and `apps/server/src/services/warRules.ts`.
  - **Behavior:** 100 soldiers about 4 h per barracks, orders up to 150; half the defender's own fallen return after a
    held defence; one army per kingdom and target until its battle ends; a region cut from the capital trains twice as
    slow, gets nobody from the main land, and shows a map mark, card text, inbox card and push; soldiers walk in from
    connected inner regions up to 100, leaving 50, with a switch per region.
  - **Choices made while building, not in the approval:** a region with an enemy army on its way gives nobody; the switch stops
    receiving, not giving; groups under 5 do not set out; queued training takes room under the 150 cap, so a full order
    can block a refill; an ally's fallen do not return; one army also covers bandit land.
  - **Deployed 2026-12-29:** `20261229180000_war_rules.sql` applied to the live playtest DB first (listed there as `war_rules`), then the push.
    CI, Cloudflare Pages and both Northflank services succeeded; the live client carries the new note and the live API has
    the refill route. The running season in تيست has no `warRules` flag, so it keeps its rules. Dev DB not migrated.
  - **Checks:** shared 556, client 1322, server 294, worker 14 tests passed; typecheck, format, build clean; lint 0 errors,
    7 hook warnings in `SeasonMapScreen.tsx`. Local playtest screens viewed at 360, 390 and 430 px. That pass moved the
    switch below the attack button, dropped seconds from long times, fitted the dock time and shortened the siege card.
    A 7-day bot season with `--war` (6 players, seed w1) had 164 battles, attackers won 50%, 0 invariant violations.
  - **Simulated, siege rerun (4 maps per variant, 6 bots, 4 days, other four rules on), captures / attacks by players:** no siege
    51/111, approved siege 34/106, old hard siege 46/115. No sign of snowballing; runs vary too much to claim fewer captures.
  - **Open:** a real phone, feints that pull soldiers out, real people. **Next:** watch the first season that starts with the flag.
- **2026-12-29 · Next season `WAR-01` rules, the simulations before the build (Claude).** Hesham approved siege, slow training, half of the
  wounded returning and one army per target (`decisions.md`). Study code is uncommitted in worktree `../Al-Mamalik-v2sim`,
  branch `study/v2-war-rules` from 762ab4b: switches in `apps/server/src/services/v2Study.ts` (`V2_TRAIN`, `V2_WOUNDED`,
  `V2_ONE`, `V2_SIEGE`), `apps/worker/src/season/waveStudy.ts` and `study.sh`. No game code, live write or patch note.
  - **Simulated, one region against fresh waves of 100 (600 sieges per row, level 1, no fort, no traps):** two waves held
    by 100 men 6% to 14% with half the wounded back, by 150 men 26% to 36%. Three waves 0% to 2% and 6% to 18%.
  - **Simulated, bots (6 players, kingdoms map, first 4 days, 3 maps per rule set, totals):** repeats by the same attacker
    within 3 h of a repel 31 today, 0 with the new rules. Captures 65 today, 58 / 61 / 56 with the new rules at today's
    training speed, 2 h and 4 h. Attacker wins 50% today, 67% / 64% / 63%. The attacker's gain is there without slow
    training; its cause is not established. Neutral land on day 1 27 against 31 / 31 / 26.
  - **By garrison, all four sets together:** attackers won 85 of 94 against fewer than 50 men, 134 of 229 against 50 to 99,
    21 of 78 against 100.
  - **Limits:** the same seed does not repeat exactly (captures 56 and 65 for today's rules), so gaps under about 10 mean
    nothing. Bots train far less than the busiest friends, so they cannot choose between 2 h and 4 h. Map was the
    one-protected-capital map, not the 93 ring.
  - **Read in code:** a level 1 barracks takes 25 per batch and 4 batches, so its queue is 4 h of work at the new speed; a level 3
    barracks trains 40% faster. **Proposed only:** let one order fill the queue.
  - Hesham rejected automatic training and chose soldiers walking in from inner regions. The bots above never moved
    troops between their own regions, so those runs understate the defender.
  - **Simulated, refill from inner regions (`V2_PULL`), on top of the four rules at 4 h training, 4 maps each, totals:** no refill 75
    captures in 112 fights, refill after a held defence 67 in 107, refill also when an attack leaves 48 in 109 (lower on every
    map: 19/22/22/12 to 17/9/12/10). Defenders stood at 100 in 13, 31 and 72 fights. Walkovers 3, 10 and 8. Refills to
    100, leaves 50 inside, walks 1 game hour per road. No invariant broke. Feints and the off switch are untested.

## Design review: open findings, nothing here is approved

Older findings are under "Design review" in `docs/archive/progress-2026-12.md`.

### 2026-12-28 · Live season 1 in تيست, 19:54 Cairo cutoff

- **Observed** via Supabase SQL on `battles` (march with defender kingdom, grouped by Cairo fought_at minus
  9 hours from Dec 25). Daily counts 7, 48, 60, 38 (partial) total 153. One kingdom fought in 139,
  including all 38 today. One pair fought 78 times, 39 attacks each. Six of eleven kingdoms attacked.
  Defense won 86/153 overall and 55/75 at 100 vs 100 (29/40 in the busiest pair, 26/35 elsewhere).
  Equal headcounts do not control for upgrades, terrain or formations. No balance conclusion yet.

- **Observed and simulated, same cutoff.** Read-only SQL on log squads (exclude born splits), summary and
  kit. All 153 resolved without timeout. Local Node `simulateCombatRanks` from `git archive 762ab4b`,
  reversing defender coordinates, angles and left/right, reproduced 149 winners and 119 winners with both
  loss counts. Log positions are rounded, exact divergence cause unverified. Of 75 full-size fights, 54
  matched winner and losses. Excluding 3 ambushes, repeated 51 with seeds `comparison-I-J` (I one-based
  chronological PvP index ordered by fought_at,id and J 1–4). Defense wins 144/204 baseline, 125 without
  fort, 142 without trap, 111 without defender buff, 109 without all three. Mirror subset 140/200 to 107
  without mirror. Uniform attacker/defender levels 3/4, 4/4, 4/3 gave 36, 52, 111 attacker wins respectively.
  Largest-squad substitutions across 108 sides inherit orders and positions, so no universal unit ranking.
  Repeated seeds are not independent matches. Check broader opponent coverage before balance decisions.

- **2026-12-28 · Observed, same 153 fights.** SQL lag by region ordered by fought_at,id, same attacker
  and defender less than 3h after a repel. 51 follow-ups in 34 chains, 46 exactly one hour later, 15 captures.
  38 follow-ups involved the busiest pair. At 100 vs 100 defense won 17/23 follow-ups and 38/52 others.
  Neither absence nor pre-queued attacks established. **Simulated** excluding that pair, Mirror on/off gave
  49/96 vs 38/96 defense wins (24 matchups × 4 seeds). **Proposed only** compare current Mirror, 1s,
  2s half block and Steadfast offline. Check repeated waves and garrison survivors before any rollout.
  ReplaySceneRanks, ranksFx and ranksSound at 762ab4b read current duration, so preserve old log timing.

### 2026-12-27 · Repeat attacks, training and live control

- **Reported by Hesham:** cheap replacement armies enable repeat attacks during a 2–3h absence.
  Friends want live control in both PvE and PvP. Hesham finds the scorpion mechanics too shallow.
- **Observed** in trial f373e839 via read-only Supabase SELECT. Cairo 26 Dec, training_queue done by
  completes_at, 599 batches / 12,372 troops. Sum of completes_at minus started_at per 100 troops was 58.95s
  of barracks work, excluding queue waits. Through 27 Dec 01:15, lag by region over PvP marches found 11
  repeats within 3h of a defence win with the same defender, 10 at exactly 1h and 6 captures. One repeat
  changed attacker. No proof of absence or that each wave was freshly trained.
- **Observed** around 01:50 Cairo. 36 marches due at 09:00, 11 targets, 12 attacker-target pairs,
  3,457 soldiers in army_units. Seven garrisons above 150, maximum 587. Investigate return/overflow paths
  before attributing excess to training. See aa41cb5 services/{train,formationsV6,march,armyRoster}.ts.
- **Calculated** from those target counts assuming every defence wins, no new orders or cancellations
  and all targets eligible from 09:00. Before noon 21 fights at hourly spacing, 12 keeping one wave per
  attacker/target, 11 with three-hour spacing globally. No forecast of actual outcomes.
- **Proposed only:** test one incoming offensive march per attacker/target and three hours between a repel
  and that attacker's next fight there. Compare alternating allies and friendly token raids before extending
  protection to all. Separately test cavalry choosing between exposed boss and defending archers, then a
  voluntary no-stakes live duel. No rules approved or human playtest of these variants.

### 2026-12-27 · Finding and testing a defence plan

- **Reported by Hesham:** friends enjoyed the trial and the live encounter, expressed interest in controlling
  troops, and found army setup complex. Hesham sometimes missed the trap among changing bottom controls.
  Prioritize planning UX. No new combat format approved.
- **Observed** via read-only seasons.config for f373e839 (battlePlan and battleKit enabled) and git show aa41cb5.
  FormationSceneRanks.buildLab/labTools changes ••• with selection. Return via تمام before ••• → التجهيز →
  trap below the defence buff. Attack preparation is on marchCard. No current device or clipping verification.
- **Local check** with Node, TypeScript transpile and mocked API on FormationEditorV6 save/preview callbacks
  from aa41cb5. Pending trap alone called preview only. Changing squads too called formation save, kit save,
  then preview. SeasonMapScreen → expeditions → battleKit can consume a free use or gold for a new trap.
  No actual debit observed. previewV6 simulates the player attacking without that defensive trap.
- **Proposed:** require explicit save for spending, show what preview tests, expose الميزة والفخ with trap state
  and a clear return to the plan. Test unassisted discovery, placement and cost on 360–390px and verify no
  preview writes with both changed and unchanged squads. Live control remains a separate question.

## Environment

- **Supabase projects:** two of them.
  - **Dev:** `veqnaetalbqvvdzthuew` (eu-central-1). The local `.env` and the Supabase MCP server (`.mcp.json`) point here.
  - **Playtest (live):** `sssmxfuakzooxovzkaju`, used by https://al-mamalik-playtest.pages.dev and the Northflank
    API (`p01--mamalik-api--n64g2h6c9j4f.code.run`). The project's `.mcp.json` server cannot see it, but the claude.ai
    Supabase connector can (pass `project_id`). Its schema came from `supabase/apply-v2-live.sql`; later migrations go
    in via `supabase/apply-live-catchup.sql`. Checked 2026-12-04: up to date through `20261204150000_season_end` (free_armies + season_end applied via the connector).
- **`.env`** (git-ignored) has everything filled in. `DATABASE_URL` uses the **session pooler**
  (`aws-0-eu-central-1.pooler.supabase.com:5432`). The direct `db.…` host is IPv6-only, and this machine can't
  reach it.
- **Auth tokens are ES256, verified against the project's JWKS.** No JWT secret is needed.
- **Migrations:** see `supabase/migrations/`. Old applied-migration notes: `docs/archive/progress-v1.md`.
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
