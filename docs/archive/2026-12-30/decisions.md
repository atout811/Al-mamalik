# Decisions (v2)

Small decisions made while building v2, newest last. The big rules live in `docs/GDD.md`, and this file only adds
detail. Decisions from before the 2026-12-01 reset are in `docs/archive/decisions-v1.md`. Code comments that say
"see docs/decisions.md" without a date point there.

## 2026-12-01: design reset

- The v1 test season failed. The design was rewritten as GDD v2 and the visual language was locked.
- We stay on Phaser 4 (no Unity). Art comes from the free Tiny Swords pack only.
- No caps on session length or decisions per visit. Fairness rules stay.
- **Long siege: postponed.** Remove all siege code (live siege, siege config, siege events) in the v2 cleanup.
- **Joint attack, first version:** two allied armies that hit the same target within 1 hour each get +10%
  strength in their battle. First-pass; to be revisited.
- **Population, satisfaction (popularity) and taxes: removed.** The economy is resources only. Remove their code in
  the v2 cleanup.
- **Capital taken = the loser chooses** (GDD §11), with first-pass numbers.
  - **Vassal:** pays 20% of production, can't attack the overlord, gets the overlord's protection, and the
    overlord earns 60 points per vassal. A rebellion that beats the garrison frees the vassal and gives +30%
    production and training for 48h.
  - **Free:** the conqueror keeps the old capital as a normal region. The loser picks a new capital after 24h, with
    no free wall, and has 24h of chaos at half production. The conqueror gets no vassal points.
  - **Forced vassal:** if the capital was the player's last region, vassalage is forced.

## 2026-12-01: v2 build plan

- **Rewrite, don't untangle.** v1 game services (`army.ts`, `kingdoms.ts` and friends) are rewritten on a v2
  schema; v1 game tables are wiped. Infrastructure is kept. Steps are in `docs/progress.md`.
- **First loop: capitals can only be raided**, not occupied. Capture with the vassal/free choice comes later.
- **Replay links open for anyone with the link** (read-only token, no login). Answers GDD §15.
- **Squad size is set by the player** (within config min/max). Templates fill squads from the garrison by
  ratio; the player can adjust sizes by hand. Answers GDD §15.

## 2026-12-01: schema v2 (step 1)

- **One migration wipes and recreates the game tables** (`20261201120000_schema_v2.sql`). Kept as is: `players`,
  `push_subscriptions`, `push_outbox`. Recreated in v2 shape: `seasons` (now under `rooms`), `kingdoms`, `regions`,
  `region_adjacency`, `scheduled_events`, `armies`, `build_queue`, `training_queue`, `garrisons`, `battles`,
  `battle_shares`, `chronicle_entries`. Dropped: buildings, site staffing, fortifications, fort orders, sieges,
  settlements, citadel hours, border scouts, start slots, treaties, caravans, trade offers, politics journal lines.
  Parked features (treaties, caravans, scouting, vassals) get new tables when they return.
- **The invite code lives on the room**, not on each member: one 6-character code per room, from an alphabet
  without 0/O/1/I/L. Members have a role (exactly one owner) and a `left_at` instead of being deleted.
- **A room plays one season at a time.** Seasons are numbered within the room and go `lobby` (no dates or map seed
  yet) → `active` → `ended`.
- **No horses in v2.** Five resources: food, wood, stone, iron, gold. Pasture stays a site kind; what it produces
  is settled in step 4 (config).
- **Site kinds:** farmland, forest, quarry, iron_mine, pasture, gold_vein. The site's building is implied by its
  kind; level 0 means not built. **Slot buildings:** barracks, fort, watchtower, houses, storehouse; one fort per
  region. Up to 5 sites and 4 slots per region (the capital's 2 extra slots included).
- **Troops are rows, not jsonb:** `garrisons` (region, unit type, count) and `army_units`. Garrison troops belong
  to the region's owner; on neutral land they are the bandits.
- **Formations store cells as jsonb:** `{unit, size, col, row}`, with null `col`/`row` for a reserve squad; at most
  8 squads; fort pieces placed by hand go in `fort_pieces`. Templates store `{unit, share, col, row}`. The cap of 5
  templates per kingdom is a `slot` 1–5, unique per kingdom; at most one default (defence) template. The DB checks
  shape only (unit names, board bounds, size and share ranges); the full rules live in `shared`.
- **Battles:** `result` is `attacker` or `defender`; `effect` jsonb records the occupation, loot or burned
  building; `sim_version` tags the log format; `kind = 'training'` rows are the training arena (no region).
- **Fog of war** is `region_sightings` (kingdom, region, seen_at, snapshot).

## 2026-12-01: rooms (step 2)

- **A room holds at most 12 members**, one per player colour in `docs/visual-language.md`. The owner can start a
  season once **3** members are in the lobby (GDD §2's lower bound). Values in `packages/shared/config/rooms.ts`.
- **Creating a room also opens season 1 in `lobby`.** Starting it draws the map, gives every member a kingdom
  (named after the player, colour = join order) and a capital, and sets the season to 21 days from now.
- **Joining is closed while a season runs**; joining again a room you're in just opens it. Late joining mid-season
  is not in this loop.
- **Leaving is allowed only while no season runs.** An owner who leaves hands the room to the member who joined
  earliest. A member who left can rejoin with the code.
- **The invite link is the app with `?join=CODE`.** It shows the room (name, who invited you, how full) before
  joining, and survives the email sign-in round trip. A typed code ignores case, spaces and dashes; a pasted link
  works too. Anything that isn't a valid code gets the same "no room with this code" answer.
- **Map seam:** `apps/server/src/services/seasonMap.ts` (`placeholderMap` → `insertSeasonMap`). Step 2 uses the
  v1 generator's graph and layout only, with terrains folded into the four v2 terrains; step 3 swaps in mapgen-v2.
- **Digits and title font follow `docs/visual-language.md`** (step 2 review): v2 screens show Arabic-Indic digits
  via `arDigits` at display time (source stays ASCII; v1's Western-digits rule is archived), and the kit's
  display font is Lalezar. Invite codes and player names keep their own characters.
- **Back gesture stays in the game:** home is the base history entry; any other room screen is one step above it,
  so back returns home, and back at home stays.

## 2026-12-01: mapgen-v2 (step 3)

- **The map is rotationally symmetric.** One wedge of 6 regions is laid out (seeded, relaxed) and copied once per
  player around **one shared middle region** (so a map has 6·players + 1 regions). Every kingdom has the same
  roads, hop distances, site kinds, stars and slots around it; only terrain, names and site order differ. A random
  fill could not keep 3–20 players evenly spaced and balanced. Rooms of 13+ pin the capital and three neighbours
  so capitals stay apart. Numbers in `packages/shared/src/config/mapgen.ts`.
- **Day one:** each player owns the capital plus two neighbouring regions (GDD §4), from two different wedge
  regions, never next to another capital. Neighbouring capitals are at least 2 roads apart (3–4 on small maps).
- **Start area sites are fixed** (capital: farmland 2★, forest 2★, quarry 1★, gold vein 1★; extras: three 1★
  sites each), 12★ for everyone. Every player gets one small gold vein at home; elsewhere gold veins appear only
  as the rare 3★ site of a rich region.
- **Rich regions have 4–5 sites including the rare 3★** (the schema allows 5). Per wedge: 1 rich (the region
  most evenly between two neighbouring capitals), 1 poor (furthest out), the rest normal; the middle is rich.
- **Bandits** hold every neutral region: a base force per tier plus extra levy/archers per star above the
  tier's floor.
- **Roads** are the Delaunay graph of the region centres (zero-length Voronoi borders dropped, overlong roads
  dropped a whole symmetric set at a time), so the client's Voronoi borders always match them.
- **Fog of war (GDD §4):** visible = own regions and their neighbours; seen-before regions show their
  `region_sightings` snapshot; unseen land is position only. **Every capital's place and owner is public** (the
  far zoom is the politics view). Building levels and garrisons are shown only for your own regions. Sightings
  are written at season start; step 9 refreshes them when land changes hands.

## 2026-12-01: build (step 4, logic half)

- **Production per site = per-star rate × stars × level multiplier** (levels 1–5 in this loop: ×1, 1.8, 2.6,
  3.4, 4.2). Per star at level 1: farm 12 food, woodcutter 10 wood, quarry 8 stone, iron mine 5 iron, gold
  mine 4 gold. Level 0 (nothing built) makes nothing. Numbers in `packages/shared/src/config/economy.ts`.
- **Pasture makes food at half a farm's rate** (6 per star). v2 has no horses and no cavalry, so this keeps
  pastures worth a build without a sixth resource.
- **Houses are dropped.** v2 has no population (GDD §5); the slot buildings are barracks (1–3), fort (1–3),
  watchtower (1, no effect yet) and storehouse (1–3). The schema still allows `houses`; the API refuses it.
- **One of each slot building per region** (the schema already had one fort per region).
- **Stockpile cap** = max(floor, 12 h of production), per resource. Floor 800. Each storehouse level in the
  kingdom adds 2 h and +250 to the floor. Refunds may go over the cap (production then waits).
- **Day one:** the capital's sites start at level 1, the capital's first slot holds the free fort level 1
  (GDD §4.2), and the stockpile starts at food 400, wood 500, stone 400, iron 150, gold 200.
- **Queue:** the main lane runs 2 builds and holds 3 waiting. The capital lane runs 1 and holds 3; capital
  builds use it first and spill into the main lane. One open order per site or slot (no stacked upgrades).
  Cost is paid when ordering, so a waiting order never stalls for lack of resources.
- **Cancel refund:** 100% while waiting, 50% (rounded down) once started. The next waiting order starts then.
- **Supply:** a region not connected to the capital through own land produces half (GDD §4). Building there
  is still allowed.
- **Commands address a site or slot by region id + position** in the region card, so the map payload needs
  no extra ids.

## 2026-12-01: battle sim v2 (step 5)

- **Board:** each half is 3 columns (depth, col 0 = front) × 5 rows (lanes); the halves face each other across
  x with **2 empty columns** between them (no-man's land; `board.gap` in config). Terrain lives there: forest
  trees on both flanks (gap + defender front corners), mountain rocks on lanes 1 and 3 of the gap, a river in the
  gap column nearest the defender. Distances are Chebyshev (diagonals count 1).
- **A squad is an hp pool:** soldiers = ceil(hp ÷ soldier hp); damage scales with soldiers left. Healers restore
  hp to their most wounded neighbour, up to the squad's starting size. Routed soldiers survive (`fled`).
- **A round:** reserves step into the formation cells of last round's fallen; whoever has a target in reach at
  the round's start strikes (or heals); the rest move one cell, the seed picking which side moves first; strikes
  land together. Moving first had given a ~20-point edge, so the seed now decides it.
- **Targets:** nearest enemy in reach; archers shoot healers first; ties go to the seed. Orders: `hold` and
  `focus` already work in the sim, `advance` = `auto` for now.
- **Fort pieces:** level 1 = 3 fences (front line only); level 2 = 3 walls + 1 tower; level 3 = 3 walls + 2 towers
  (the trap comes later). A hit on a squad standing on a fence or wall hits the piece (× the attacker's siege
  share: swordsmen and levy 1, spearmen 0.35, archers 0.03) and only a share reaches the squad (fence 60%, wall
  35%) until the piece falls. A wall also halves arrows at friends behind it in the same row and stops rout. Empty
  pieces block attackers, who strike them when they have no other way. Auto defenders on any piece hold.
- **Both sides wiped in the same round → defender wins.** Joint attack (GDD §10) = attacker damage × 1.1.
- **Seed sweep (500 seeds):** mirror 48%; +15% attacker 99%, +15% defender 1.4%; +5% attacker 87%; smart vs
  careless formation 100%; each counter pair ≥98% and ~50% without the ×1.5. Fence: even attacker 11%, +15% 86%.
  Wall + tower: +30% attacker 11%, +50% 98%. Luck decides only near-ties, as GDD §8 asks.

## 2026-12-01: arena (step 6)

- **Replays carry no seed and no stores.** `GET /battles/:id` (the two sides only) and the public `/shared/:token`
  return the same view: names, colours, winner, goal, the outcome effect (occupied, loot taken, burned building,
  training dummy) and the log. Any other `effect` field is dropped by `publicEffect`.
- **Training arena:** `POST /rooms/:roomId/training` runs the player's formation (attacking) against one of 5
  dummy armies (`config/arena.ts`: horde, archer line, balanced, behind a fence, behind wall + tower) on a chosen
  terrain, with a fresh secret seed, and stores it as `kind = 'training'` (no region, no defender). Nothing is
  lost or gained. Until formations exist (step 8) the body's `squads` is optional and defaults to the sample army;
  training squads are not checked against the garrison. 6 runs per player per minute; the latest 20 training
  battles per kingdom are kept.
- **Map terrain → arena:** forest, river and mountain keep their arena; gold mine fights on the mountain; plains,
  pasture, ruins and the great citadel fight on the plain (`ARENA_TERRAIN`).
- **Arena look:** attacker on the left, defender on the right (side-view sprites), no grid. The pack has 4 player
  colours of sprites, so squads use the nearest base sprite and the **count badge carries the exact player
  colour**; if both sides would get the same sprite colour, the defender's shifts. Neutral (bandits, dummy) = black.
- **Participants' share links are made when a replay opens** (idempotent), so "ابعتها للجروب" can call the phone's
  share sheet inside the tap; without the Web Share API it copies the message.
- **Arena moments (follow-up):** crits get no ribbon (gold number, white flash, tiny shake); narration names a crit
  only when it wipes a squad. The big ribbon is kept for at most 2 moments per battle, chosen by importance (wall
  or tower falls 3, crit wipe 2.5, fence falls 2), never two within 3 rounds (`pickMoments`).

## Step 7: train, garrisons, upkeep (2026-12-02)

- **Barracks levels** (`BARRACKS_LEVELS`): level 1/2/3 = batch up to 20/40/80, training time ×1 / ×0.8 / ×0.6.
  Levy, spearman, swordsman and archer unlock at level 1 (so the rock-paper-scissors is complete at once); the
  healer needs level 2. One barracks = one running batch + 3 waiting (`TRAIN_QUEUE_WAITING`). Cost is paid when
  ordering; cancel refunds all while waiting, half once running. An unfinished barracks does not train.
- **Upkeep is lazy.** Soldiers (garrisons, troops walking, marching armies) cost food and gold per hour
  (`TRAIN_UNITS[u].upkeep`, levy pays no gold). The stored stockpile rate is **production − upkeep**; the cap
  still follows production. Every change (batch done, move done, build done, starvation) goes through
  `recomputeEconomy`. Soldiers in training don't eat until they join. Abroad = armies on the march: food ×2
  (`TRAIN_ABROAD_FOOD_MULTIPLIER`), salary the same; wired for step 9.
- **Starvation is an event, not lazy.** `recomputeEconomy` keeps one pending `starvation` event per kingdom at the
  moment food is projected to reach 0, never sooner than 1h after `kingdoms.last_starved_at`. The handler checks
  food is really 0, trims every garrison stack by 5% (at least 1), and repeats hourly. Troops in transit and
  marching armies are not trimmed yet (step 9 decides for armies).
- **move_garrison:** own regions joined by a road, 30 minutes (`GARRISON_MOVE_MINUTES`), at most 6 groups on the
  road. Troops leave the source garrison at once (table `garrison_moves`), eat while walking, and land by a
  `garrison_arrive` event; if the destination was lost they go back, if both were lost they are gone.
- **Migration `20261201150000_garrison_moves`** (not applied live, waits for the user like schema v2).
- **Narration:** arena lines put the army as subject ("جيش سارة بيضغط جامد"), so gender never matters.

## Step 8: formations (2026-12-02)

- **Squad size 5–60**, a new squad gets 20 (or what is left of that unit). 5 stops one-soldier decoys; 60 is the
  training arena's cap, so any formation can be tried there (`config/formation.ts`).
- **Squads on the board:** defender 6 at fort level 0–1, 7 at level 2, 8 at level 3; attacker 8. All squads,
  reserves included, stay ≤ 8. Squads past the board cap wait in reserve (GDD §8).
- **Fort pieces:** fences only on the front column; walls and towers on any column of my half; one piece per
  cell; a squad may stand on a piece. **Every piece the fort gives is always on the board**: the player only
  chooses where. Pieces never placed go to home cells (front middle for fences and walls, behind the middle for
  towers); a fort that drops a level loses the extra pieces at the next read.
- **Template share = part of the garrison's soldiers of that unit** that go into the squad (shares per unit sum
  to ≤ 1). Filling rounds by largest remainder; template order is priority (first squads get the board). When a
  unit has too few soldiers for all its squads, the squads farthest from the front middle merge into the rest.
  **The board fills first**: leftovers become squads on free cells (front column, middle rows first), largest
  stack first; only squads past the board cap wait in reserve, up to 8 squads. The built-in formation also slides
  squads toward the middle rows of their column, so 5 levy stand on the front middle. Soldiers beyond that
  don't fight (what happens to them when the region falls is step 9). A template holds board squads only; reserves
  always come from leftovers.
- **No early snapshot.** The defence that fights is read when the battle fires: a linked region is filled again
  from its template and the garrison then; a hand-set one is fitted to the garrison (reserves shrink first, then
  the last board squads); a region with no formation uses the kingdom's default template, else a built-in
  formation (`AUTO_TEMPLATE`: melee in front, archers behind, the healer in the middle). So a new region gets the
  default template without any write. Step 9 calls `resolveRegionDefence` / `resolveArmyAttack`.
- **Saving by hand unlinks** the region from its template (GDD: "تقدر تفكّه من القالب وتظبطه بإيدك"). Linking
  can carry the region's fort pieces (pieces are per region, not in templates). Editing a template re-fills every
  linked region. Deleting one leaves its regions with their last squads, set by hand.
- **Templates:** up to 5 per kingdom (slots 1–5), unique names (≤ 24 chars), one default; the first template a
  player saves becomes the default. Attack templates can be stored; linking them to armies comes with step 9.
- **Attack formation:** set on a marching army only (until it arrives), checked against `army_units`, no fort
  pieces. With none set, the army fights in the built-in formation.

## 2026-12-02 — arena readability (step 6 follow-up)

- **Squads stand inside their log cell, never elsewhere.** The replay only nudges a squad within its own cell:
  it steps back from the edge when a foe or a standing fence/wall is right in front (so two lines keep a strip
  of grass between them), and presses forward when the friend in front falls. Filling the gap for real is still
  the sim's job (reserves step into the cells of the fallen); the replay never invents a move.
- **Bigger figures:** a squad's 3 figures stand one behind the other in its cell (the 8 columns leave ~44 px
  per cell on a 360 px phone), so figures are ~1.6× the step 6 size. The arena footer is one row of round seals
  plus a slim share button (116 px).

## Step 9: march and battle, logic and server (2026-12-02)

- **Speed and time** (`config/march.ts`): unit pace levy 1, swordsman 1, archer 1, spearman 0.9, healer 0.8; the
  slowest sets the army's pace; every march takes at least 3 h. The clock stops 01:00–09:00 Cairo, so an arrival
  never lands in the truce (an arrival exactly at 01:00 moves to 09:00). Leaving during the truce starts at 09:00.
- **Road:** target adjacent to the start region, or reached through own regions only (the target is the only
  foreign stop). No fort diversions in this loop. Up to 6 armies on the road per kingdom (`too_many_armies`).
- **Warning:** `army_warning` fires 3 h before arrival (at departure if the march is shorter). The push shows the
  size rounded to 5 and the Cairo arrival time; unit types only with a watchtower level ≥ 2 in the target region.
  Bandits get none. The army appears on the defender's map, and in `warnings`, only after it fired.
- **Goals:** capitals can only be raided (`capital_raid_only`); bandit land only occupied; own land refused.
  A raid says `raidAction: loot | burn`; a burn names `burnTarget {type: site|slot, position}` (checked to exist,
  not that it is built: levels are hidden). Burning an unbuilt target does nothing.
- **The fight:** at `army_arrives` the server reads the defence as it stands then (`resolveRegionDefence`, bandits =
  built-in formation) and the army's attack formation (`resolveArmyAttack`), draws a fresh seed, stores seed + log.
  Survivors = standing + routed. The defender's garrison becomes: soldiers who did not fight + survivors.
- **Occupation (attacker wins, goal occupy):** owner changes, every site and slot drops 1 level (a slot at 0 becomes
  empty), the loser's queued and running builds there are cancelled and refunded (full / half), the region's
  formation is deleted (the new owner's default applies), `stabilizing_until` = +12 h at half output, and the
  attacker's survivors become the garrison (the loser's soldiers there are gone). A `region_stabilized` event
  reprices the economy when the 12 h end.
- **Raid loot:** 20% of each resource of the defender's stockpile, scaled down by one factor if the army's carry
  (levy 8, swordsman/spearman 12, archer 8, healer 4 per head) is lower. Loot rides home as `armies.cargo` and
  joins the stockpile at `army_returns`. A burn loots nothing. Failed raids and failed occupations just send
  survivors home; the way back takes as long as the way out.
- **Recall:** an army on its outbound road turns around, retraces its path and needs as long as it already
  walked (at least 1 min). Pending arrival and warning events are cancelled. Home gone → the capital.
- **Push:** both sides get "معركة خلصت" with url `/?battle=<id>` (the client opens the replay from it).
- **Migration `20261202100000_march_battle`** (not applied live): `armies.warned_at`, `start_fraction`,
  `raid_target`, `finished_at`.
- **Not done:** playtest bots do not march yet (step 11); no fort diversion, no army starvation, no treaties.

## Step 9: march and battle, map screens (2026-12-02)

- **Army markers stay calm:** one marker per road segment (both directions merge) with a count badge; the
  marker takes the look of its most important army: an attack on me (red ⚠ chip with the time left), then my own
  (paper timer chip, "راجع" on the way home, a sack with loot), then anyone else's (60% alpha, no chip). Far zoom
  shows only a dot with an arrow. Markers are placed every frame from progress (no tweens).
- **Walking between reloads:** the map payload gives each army `legEndsAt` (truce-aware); the client walks the
  marker from the server's progress to the end of the leg, and reloads at each leg end, arrival and every minute.
- **Arrival before sending:** `POST /rooms/:id/armies/preview` returns the path, the arrival and the truce hours;
  nothing is written. The sheet says how long the truce delays the army.
- **Smoke:** a burned site or slot smokes on the map for `MARCH_RULES.smokeHours` (24 h); the map payload carries
  the latest burn per visible region (`burned`).
- **Battle results:** the client remembers the newest march battle it has seen per room (localStorage); newer
  ones show a toast and a "شوف المعركة" bar under the HUD. The first visit on a phone shows nothing old.
- **Attack formation:** planned in the step 8 editor's attack mode (8 squads, no fort, attack templates: use one,
  or save the board as one). Before sending it rides in the march command; after, it is saved on the army.

## Terrain in the battle sim (2026-12-02)

User-approved: terrain must be a decision, not scenery. Sim version 3. All numbers in `config/battleSim.ts`
(`terrainRules`, `waterDelay`, `terrain`); first-pass, tuned against the seed sweep.

- **River:** the river runs down board x 3 (the attacker's side of the gap), so the attacker wades first and the
  defender waits on dry ground. Water cell = `waterDelay` 2 lost rounds (was 1) and ×0.75 damage while standing in
  it. One lane is the **ford** (no water: no delay, no penalty). `arena.fordKey` (the region id; server passes it)
  picks the lane with a hash (`fordRow`), so a region always has the same ford; no key = middle lane. Movement ties
  prefer dry cells, so squads next to the ford slide into it.
- **Forest:** trees on rows 0 and 4 at x 2..5 (symmetric; before, only the defender touched them). Any squad on a
  tree takes arrows ×0.5 (kept); an archer on or next to a tree also takes ×0.5 and gets +1 range.
- **Mountain:** rocks unchanged (3 lanes). Defender archers in col 2 (the back column) deal ×1.2 (high ground).
  Col 1 was tried: a 15% stronger attacker then won only ~74% of seeds, so only the back column counts.
- **Plain:** nothing.
- **Log (sim_version 3, additive):** `log.ford` (river only); events `wade {s,x,y,delay}`, `ford {s,x,y}`, `dry {s}`;
  `hit` flags `wet` (striker in water), `cover` (tree cover on the target), `high` (high-ground archer).
  Version 2 logs just lack those fields (every river lane was water): the same renderer plays them, all new
  fields are optional.
- **`terrainCellEffects(terrain, fordKey?)`** (`battle/terrain.ts`) lists every cell terrain changes: kind
  (`water`, `ford`, `tree`, `tree_near`, `rock`, `high_ground`), side, col and a short Arabic hint, for the editor.
- **Seed sweep (500 seeds, 1.15× army / smarter formation):** every terrain and every ford lane keeps a clearly
  better army above 90% (lowest: river 93%). River mirror matches lean to the defender (31–38% attacker): the
  attacker crosses first.

## Season navigation (2026-12-02)

- **One navigation stack** (`apps/client/src/season/seasonNav.ts`) for everything over the season map: region
  card, menu, march, army sheet, resources, formation editor, training arena, replay. Each overlay owns the one
  history entry it pushed; closing (X, tap outside, done) goes back over its own entries only; the back gesture
  closes the top overlay (the editor may refuse with unsaved changes). Rooms undoes any back that would leave a
  running season. The only way out is "غرفك" in the ☰ menu.
- **Foreign and bandit cards always say what you can do:** "هاجم الأرض دي" from the reaching region with the
  most soldiers (changeable in the march sheet), or the reason: no soldiers (with "روح للثكنة") or no land of
  yours next to it. During the night truce a note says the army waits until 9.

## Terrain visuals (2026-12-02)

- **Arena:** the river's ford is a lane of light shallow water with flat stones. Wading walks are 1.4× slower,
  with a splash at the bank, a ripple ring every 0.85 s while the squad stands in water (one still ring under
  reduced motion), and drips as it climbs out. Hits struck from the water (`wet`) show a smaller, water-tinted
  number; `cover` pops a leaf-and-shield over the target; `high` shows a gold "↑" over the archer.
- **Narration:** the four terrain lines (crossing under arrows, the ford, trees shielding, archers on the
  mountain) are told each at most once per battle, at least 3 rounds apart, and never over a round with a big
  moment (a piece falling, a crit wipe, a rout, a squad wiped).
- **Formation editor:** marks come from the sim's `terrainCellEffects`, so the editor and the battle never
  disagree. The attacker sees the board mirrored (its front column next to the gap), and the ford key is the
  defended region's id (the attack editor passes its target region). Tapping a mark (with nothing picked) or an
  empty marked cell shows its line; the ford lane is labelled "المخاضة هنا".

## 2026-12-02: journal and results inbox (step 10, `v2-journal`)

- **Daily journal event:** `daily_journal` (payload `{ seasonId }`) fires at 09:00 Africa/Cairo. Idempotency key
  `daily_journal:<season>:<Cairo day>`, so scheduling twice is one event. The season's first one is scheduled in
  `startSeason`; each run schedules the next one while it is before `ends_at`; `GET /rooms/:id/journals` schedules
  one for a season that has none pending (a season started before this step). The entry is
  `chronicle_entries (season, 'daily', day)`; a retried run finds it and writes and pushes nothing.
- **Window and content:** battles of the last 24 h (`kind = 'march'` only, training never counts). The top 5 by
  casualties (both sides' `lost` from the log summary) get a public share link (`battle_shares`, created for the
  attacker), the rest is "وفيه N معارك تانية". Region changes = the window's occupations. Hero = most wins in the
  window, flop = most losses; bandit fights count for the player only, and one kingdom never takes both titles.
- **Score (`JOURNAL_SCORE` in `config/points.ts`):** season to date, a first pass of GDD §12 with what exists
  in the loop: 20 per region held, 40 per rich region (instead of 20), 5 per battle won (as attacker or
  defender). Capital bonus, vassals and the citadel are out, as in the build plan. Ties share a rank; order by
  points, wins, name.
- **Text:** built from the stored `data` with a link base, so the server rebuilds it with `APP_URL` and the
  client with its own API base (`shareUrl`). Links are `<base>/s/<token>`. Public facts only: nothing about
  anyone's stock or plans.
- **Push:** every member gets "جرنال الممالك طلع" with url `/?journal=1`, which opens the journal sheet.
- **Inbox (`inbox_items`, migration `journal_inbox`, not applied live):** one row per event, unique
  `(kingdom, kind, ref)` so retried worker events never double a card. Kinds: `battle` (both sides, written in
  `completeArrival` with result, region gained/lost, loot, burned building), `returned` (written in
  `completeReturn`, with loot), `warning` (written in `completeWarning`, closed automatically when the army
  arrives and the battle card replaces it). `GET /rooms/:id/inbox` lists unseen (newest first, max 50, with
  the true count); `POST /rooms/:id/inbox/seen` marks `ids` or all, only this kingdom's own rows.
- **Client:** the 2.5 s toast and the localStorage "seen battle" key are gone. Unseen battles are a sticky stack
  (2 cards at most, then a "+N" chip) under the HUD with "شوف المعركة" / "تمام"; the bell in the tools column
  shows the unseen count and opens the inbox sheet (all kinds, "تمام على الكل"). Watching does not mark a
  card seen; "تمام" does. A card that arrives while the map is open also gets one toast.

## 2026-12-02: balance pass (`v2-balance`)

Rules decided by the main session, values are first-pass and live in `packages/shared/src/config/`:

- **Unpaid wages → desertion.** Gold at 0 with net gold rate < 0: every garrison stack and every marching/returning
  army stack loses 2%/h (min 1), by a `desertion` event (idempotent via the stock check, `kingdoms.last_deserted_at`,
  at most once an hour, like starvation). A `gold_low` event warns 3 h before gold runs out. Both write a `wages`
  inbox card and push (once per 6 h). An army that deserts to zero is closed without a battle.
- **Home guard.** Region garrison smaller than `HOME_GUARD` (40 + 12 × fort level) is topped up with free levy for
  the battle only: never stored, no upkeep, never marches; survivors of it are not added to the garrison. Formation
  view has `homeGuard`; the editor title and the garrison card show "حرس". Bandits unchanged.
- **Gold.** Vein output 4 → 14 per star, soldier gold salary 0.5 → 0.25 (healer 1 → 0.5). Bots never planned for gold, so
  the first step (+50%, −25%) was not enough: gold was empty in 55–66% of kingdom-days.
- **Sinks.** `SITE_COST_GROWTH` 1.7 → 2.6 (upgrades at level 3+ now cost far more); forest 10 → 8, quarry 8 → 5 per star.
- Measured with the bot season runner, seeds 1–3, 6 and 12 players: see the report in `docs/progress.md`.

## 2026-12-02: bot season runner (step 11 bot half, `v2-bot-season`)

- **Runner:** `pnpm playtest:season [--players 6..12] [--seed S] [--days 21] [--out dir]` (`apps/worker/src/season/`).
  In-process PGlite + the real Fastify app via `inject`, a fake clock stepped 1 h, no ports. Bots (builder, raider,
  turtle) use the same HTTP commands as the client. Map seed, battle seeds and bot choices all come from `--seed`,
  so a run reproduces. A 21-day season takes 26–75 s (6–12 players). Reports go to `.playtest/season-report/`.
- **Stockpile cap (bug fix):** `retuneStock` now trims the stored amount to a smaller cap (land lost, storehouse
  lost). Reads already clamped, so nothing changed for players, but the stored value sat above its cap for days.
  Refunds may still go over the cap, as before.
- **Not changed, recommended (balance, needs the user):** see the step 11 report in `docs/progress.md`.

## 2026-12-02: fast test seasons (room owner's season settings)

The owner sets three things in the lobby before starting (`POST /rooms/:id/settings`, stored in `seasons.config`):

- **Length:** 1–21 game days (`SEASON_SETTINGS.days`). Default 21.
- **Speed:** ×1, ×2, ×4, ×8 or ×24 game hours per real hour (`SEASON_SETTINGS.speeds`). Every rule stays in game
  time; the server scales at the edges (`time/clock.ts`): production rates × speed (stored that way, so the
  client's lazy stockpile just works), every duration ÷ speed (builds, training, garrison moves, marches, the 3 h
  warning, stabilizing, smoke, starvation/desertion intervals). Caps stay in units, so the 12 h cap fills in
  12/speed real hours. The season ends after `days × 24 / speed` real hours.
- **Night truce:** on or off. Not scaled: it is a real-world rule (people sleep). The lobby turns it off when the
  owner first picks a speed above ×1; they can turn it back on.
- **Journal:** at speed ×1 it stays at 09:00 Cairo. Faster seasons publish at the end of every game day
  (`nextJournalAtFor`), keyed by the start date plus game days gone, so day numbers read the same.
- Late joining and bandit recruiting are outside this pass. Politics batch 4 below scales pacts and the absence shield.
- Suggested for a test with friends: 7 days at ×8 with the truce off, about 21 real hours.

## 2026-12-02 — politics batch 4

- **Absence shield.** Each kingdom gets 48 game hours per season in 24-hour blocks. Ending early spends the full block. An outbound army or hostile march targeting the kingdom's land prevents activation. Returning armies are allowed. Active shields block outgoing and incoming marches. The map shows a tent and the region card shows the end time. The journal lists shielded kingdoms, and the owner gets an inbox card when the shield starts and ends.
- **Scout.** A scout costs 40 gold and can visit foreign or bandit land adjacent to the kingdom's land. The same kingdom can scout that region again after six game hours. The private report shows garrison rounded to the nearest ten, most common unit, fort level, and age. The formation forecast uses the approximate count and fort level. The target sees the region in the inbox alert.
- **Non-aggression pact.** Offers last 12 game hours and propose 24, 48, or 72 game hours. The recipient decides from the inbox. Each pair can have one active pact, shown on both kingdoms' map chips and cards. The journal logs new pacts. Normal cancellation sends both sides notice and takes effect after 12 game hours or at natural expiry if sooner. The march sheet warns before a march against a partner. Sending the army ends the pact instantly, alerts the victim by push and inbox, and puts a public mark on the attacker for 72 game hours. The journal names both sides of the betrayal. The mark shows on new offers. V2 pacts have no base cost, so the GDD's double-cost penalty is skipped.
- **Daily decree.** The season seed and the game day counted from season start choose one of eight modifiers. Consecutive game days have different decrees. The journal announces tomorrow's decree, and the map shows today's. Day changes settle stock at the previous rates before retuning production, caps, or food upkeep. Orders keep the duration multiplier from placement.

## 2026-12-04: v2.1 free armies and building on the map (user, after the first season's feedback)

Feedback: players were lost. Building and upgrading were menu rows with no feedback, and attacking needed a
barracks and a garrison next to the target. The user chose:

- **Free armies** (GDD §7–8). Soldiers belong to armies, not to regions. The royal army starts in the capital; at
  most 3 armies (`ARMY_RULES.maxArmies`). A standing army is in one region; tap it, then a region, to move.
  Split and merge in the same region. Moving inside own land: 1 game hour per road at the slowest unit's speed,
  no warning. Attacking foreign land (player or bandits): the existing march rules (≥3 h, 3 h warning, truce shift).
  After a won occupation the army stands in the taken region; after a raid or a loss it walks back to where it left.
- **Training:** barracks in any region. A finished batch joins an army standing in that region, or founds a new
  army if fewer than 3, else waits there as **reserve**. Defenders of a region = armies standing in it + its
  reserve + the free home guard top-up, laid out by the region's defence formation. An army keeps its own attack
  formation.
- **No barracks needed near the front.** An army attacks from wherever it stands, through own land.
- **Build on the map.** The build sheet rows give way to the ring menu, build markers, cost pips, the work dock and
  level looks (added to `docs/visual-language.md`). Production numbers and rules do not change.

- **Army roster details.** Capitals start with an empty royal army because the existing start gives only
  free home guard. Training goes to the oldest standing army in the region. A split keeps the original
  formation with the original army, and a merge keeps the receiving army's name and formation. Empty armies
  cannot march or move. Names accept up to 32 letters, marks, numbers, spaces, hyphens or underscores.
- **Arrivals and defence.** An own-land move whose destination changed hands ends at its origin if still
  owned, otherwise the capital. Regular arrivals absorb local reserves. Defence allocates surviving
  soldiers of each unit type by largest remainder, with ties going to reserve first, then oldest army.
  Surviving defenders retreat to their capital after an occupation. Hostile trips charge double food
  on the road into and out of foreign land. Pre-v2.1 detachments above the new cap finish their journeys
  and join local troops or reserve on arrival.
- **March compatibility.** The old region-and-counts march endpoint can detach the selected troops from
  one standing army when a roster slot is free. The army-specific endpoint sends the entire named army.
- **Build on the map, client side (`v2-build-map`).** `mapBuild.ts` draws the ring menu, build markers, cost pips,
  level looks and the work dock inside the map scene; `buildRing.ts` and `workDock.ts` are the pure logic. The
  region sheet's build rows are gone (one hint row "دوس على المبنى على الخريطة"; `buildCard.ts` deleted). The ring
  offers no watchtower while it has no effect (`WATCHTOWER_ACTIVE`). Slots sit in a row under the region centre
  (38 world units apart). The dock shows running orders only; a finished one keeps a gold ✓ until tapped (held in
  the scene, so a reload clears it; the away card still tells what finished). No rules or routes changed.
- **Armies on the map, client side (`v2-army-ui`).** `armyView.ts`, `armyCard.ts` and `workDock.ts` are the pure
  logic; `mapArmyUi.ts` draws the banners, the ring and the name chip. A standing army has a banner (pole,
  pennant, three soldiers, count chip with a state icon) beside the house of its region: left, right, then
  below, in the order the server lists the armies. The ring offers move, attack, split, merge (only with a
  second standing army in the region) and formation; empty armies get the buttons off with a reason. A move
  has no server preview route, so the chip computes the time with the shared `ownLandPath` and
  `ownLandMoveMs` (the same rule the server runs). Target-pick mode dims every region that is not a target.
  Attack reuses `marchCard.ts` with `MarchDraft.armyId`: the whole army goes, no unit steppers, and the army
  preview and attack routes are used. The "Move troops" flow and `api.moveGarrison` are gone; a region card
  now shows reserve soldiers and the armies standing there. The dock shows own-land moves; the start of a walk
  seen after a reload is a guess (the current leg), exact when the order was sent in this visit. The "جيوشي"
  seal cycles the camera through my armies and shows a name chip for 3.5 s. Dragging a banner onto a region
  is not built (tap, tap only). Arabic text to check on a real phone: ring labels (تحريك، هجوم، تقسيم، دمج،
  تشكيلة), the name chip, split/merge/rename sheets, the move panel and the army attack sheet.

## 2026-12-04: season end

- The worker finishes events due before `ends_at`, then finalizes the season at the cutoff and cancels its
  remaining events. Commands close and stockpiles stop accruing at the cutoff. The worker also finds overdue
  active seasons that started before this change.
- For overdue seasons, the first later occupation of a region identifies its owner at the cutoff for scoring.
- The final journal stores the full journal-score ranking for the next season's reversed start picks. Shared
  point ranks stay tied. Journal order breaks ties for the crown and the two battle titles, which count
  player-vs-player kills and defences. Members get an inbox card and a push.
- The owner opens the next lobby with the previous season's length, speed and truce settings from the final
  standings card.

## Everyone counted fights (2026-12-04, user decision)

Players saw bandit camps fight with more men than they hold, and soldiers vanish from battles.

- **Bandits have no home guard.** The free levy (GDD §8) is for players' land only; a bandit camp fights with
  exactly its garrison.
- **The last few of a unit fight.** A unit with fewer soldiers than `squadMin` (5) left over is no longer
  dropped: the few join a squad of their unit with room, or stand as a small squad while there is room for
  squads. A squad under 5 is valid only when every other squad of that unit is full (`squadMax`); the formation
  editor allows the same.
- **Attackers who did not fight are not lost.** Soldiers left out of the attack formation march on (home, or
  into the conquered region) instead of disappearing.

## Daily clash: battles at one fixed hour (2026-12-04, user decision)

From the design review in `docs/progress.md`. Agreed direction:

- **The economy stays continuous.** Production, building and training run all the time, so every visit has
  something to do.
- **Battles happen once a day at a fixed hour.** Players send armies and edit formations whenever they like; every
  battle of the day resolves together at the clash hour. Both sides can edit until then, blind to the other's
  final formation.
- Why: nobody is caught out at work (GDD rule 3), the whole group waits for the same moment and talks before and
  after it on WhatsApp, and the formation becomes a real bet.

Details (all approved by the user the same day; GDD §3, §7, §8, §13 updated):

- Clash at 21:00 Cairo; the journal comes right after it (not at 09:00).
- An attack must be ordered by 18:00 to fight that night (keeps the 3h guaranteed warning); later orders fight the
  next night. The defender sees the incoming army (size and unit types) from the moment it is ordered.
- Armies move one road per day: only adjacent regions can be attacked in one clash. Unit speed and arrival-time
  maths go away.
- Several attacks on one region the same night fight in the order they were sent, each against what is left.
- The army comes home by the next morning; loot lands when it does.
- The night truce is no longer needed for battles and goes away.
- **Warning contents (user decision):** every warning shows the approximate size and the main unit type
  ("about 90, mostly swordsmen"); a watchtower at level 2 shows the exact count per unit type. The defender is
  never fully blind, the tower keeps a real job, and an attacker can hide archers in a sword-heavy army.
- Fast test seasons: one clash per game day. The clash hour, the 18:00 cutoff and the morning return all follow
  the game clock (user decision, 2026-12-04).
- Latin digits in the journal text are fine; no change needed (user decision, 2026-12-04).

## Combat V2 direction (2026-12-04, user decision)

- The director approved an overhaul of combat, not a small balance patch: meaningful tactical decisions,
  a coherent preparation/replay/result experience, and battlefield spectacle in the existing Tiny Swords
  visual identity.
- Correct the foundational simulation first; then deepen movement and positioning, then improve the
  formation UI, battlefield, animation, replay and factual battle report. These workstreams may be reviewed
  in parallel, but implementation must preserve the project's design and architecture constraints.
- Do not treat normalization size, board parity, casualty/retreat mechanics, timeout changes, luck targets
  or new visual components as approved rules yet. Candidate experiments and evidence are in
  `docs/progress.md`; final rule changes require the director's approval and GDD update.
- The user specifically authorized continuing on `v2-balance` without commit/merge when this session could
  not create a branch. Preserve the existing uncommitted work; this does not replace the normal branch policy.
- Codex and Claude Code share a current handoff at the top of `docs/progress.md`; both update it before
  pausing so the next assistant continues rather than restarting.

## AI Game Director (2026-12-04, user decision)

The user requested that game direction itself be an AI agent, distinct from the implementation orchestrator
and game-designer reviewer. It defines the vision, review objectives, priorities and acceptance criteria and
synthesizes cross-reviewed recommendations. Hesham remains the human owner and final approver of new game
rules, visual components and major scope changes. The director is read-only and cannot authorize itself.

## Combat V2 tactical advantage (2026-12-04, user decision)

- Hesham chose option B: modest numerical superiority must remain tactically contestable. Supersedes the
  earlier GDD §8 blanket 90%+ target at +15% strength. Target 65–80% wins at +15% troops under comparable
  conditions in experiments; retain 90%+ as a target for substantially larger advantages, not a guarantee
  across terrain or forts. Test formation quality separately. Do not increase luck to meet these goals.
- Specific reserve, casualty, movement and timeout rules remain experimental until separately approved.

## Autonomous continuation (2026-12-04, owner decision)

Continue approved work across verified checkpoints without waiting for another “continue” message. Report
results, decisions and blockers; pause only for material unapproved changes or required authorization.
Existing design approval, review, testing and documentation gates remain unchanged.

## Daily clash home guard (2026-12-04, owner decision)

The free home guard fights from one remaining pool per region during the daily clash. Surviving guard
continues into subsequent battles; no refill between attacks. Occupation clears the old guard, with no
fresh guard in that region during the same clash. Real garrison is tracked separately; the normal guard
allowance is recalculated at the next clash. Supersedes the prior unresolved same-night refresh question.

## Cheaper models for review agents (2026-12-04, owner decision)

To save tokens, reviewer agents run on Sonnet (game-director at high effort, others at medium) and the
playtester on Haiku at low effort; Codex mirrors carry the same reasoning effort. Prototype code and
simulation sweeps go to a Sonnet general-purpose agent. The main session keeps orchestration, final review
and everything sent to the owner. The review flow and approval gates are unchanged.

## Combat V2 targets and fort placement (2026-12-05, owner decision)

- The 65–80% win band at +15% applies to comparable armies of **different compositions** (counters in play).
  Same composition and same plan: the larger side may win about 85–90%.
- If side cohesion (M2) is adopted, tune it to battle feel: equal fights end in 8–12 rounds by a break and the
  loser keeps at least 40% of its troops. Do not tune it to a win-rate target.
- An equal (+0%) attack into a level 2 or 3 fort should be near impossible; a level 1 fort can fall to a smart
  plan; a +50% attack into a level 2 fort should win a majority.
- Only archers may stand on a tower; no squad may stand on a wall cell. Enforce in the sim and in server
  formation validation. M1/M2 are still experiments, not approved rules. Recorded in GDD §8.

## Squads man a wall from behind (2026-12-05, owner decision)

Nobody stands on a wall cell or steps onto a standing wall during battle. The defender squad directly behind a
standing wall mans it: it fights across the wall as if from the wall cell, the wall takes most of each blow
aimed at it (its existing shield) until it breaks, and it never routs while the wall stands. Supersedes "defenders
on the wall never rout". Recorded in GDD §8.

## Hybrid battlefield visual direction (2026-12-05, owner decision)

Hesham approved concept 01 + 02: Living Diorama as the normal replay and selective Battle Film
cinematic focus on actual decisive log events. Implement as a DEV visual track with existing Tiny
Swords, fixed HUD and preserved combat rules. Supersedes the prior pending choice in the concept
review; does not authorize new combat mechanics, paid packs or production rollout.

## Combat V2 direction after arms A–F (2026-12-05, owner decision)

- M2 feel target relaxed: the loser of an equal fight keeps about 35% of its troops (was 40%); 8–12 rounds stays.
  Supersedes the 40% figure in "Combat V2 targets and fort placement".
- The +15% gap (81–85% vs 65–80% for different compositions) is to be worked on now, through formation and
  composition levers, not by tuning cohesion. The shared-denominator family (B/D) is rejected.
- Mountain forts: do not change the rocks (candidate E rejected). Explore a new siege weapon that helps the attacker
  break mountain defences instead. Its design is not yet approved.
- M2 stays experimental until it has been playtested with friends.

## Siege weapon: simulation-only first (2026-12-05, owner decision)

- Siege equipment (deferred in GDD §7) is un-deferred **as a simulation-only experiment**: config and sim behind
  opt-in flags; no art, UI, schema or live rule until the sweep passes and the owner approves.
- Minimal first version: an ordinary barracks unit with the existing food/gold upkeep and no per-army cap;
  long range, slow, fragile, heavy damage to walls and towers; archers target it.
- It beats mountain forts by breaking walls and out-ranging archers; rocks still block movement and placement
  (no shooting over rocks, no high-ground bonus override). If that fails the sweep, ask the owner again.
- If it passes, the first weapon drawn is the catapult (منجنيق / عرّادة), hand-drawn in the Tiny Swords style.

## Catapult approved (2026-12-05, owner decision)

The owner approved the catapult as simulated (supersedes "siege weapon: simulation-only first" for the catapult):
5 men, range 5, minimum range 2, moves every other round, attack ×0.5 vs squads, siege 1.4, targets the archer on a
tower else the squad manning a wall; archers target it after the healer; rocks and water block it as usual;
trained in the barracks with ordinary food/gold cost and upkeep, no cap. Accepted that it strengthens +50% fort
assaults on every terrain (plain 83 → 92%), not only mountain (40 → 65%). Next: GDD, art (catapult, drawn in
the Tiny Swords style, no AI image model), economy, formation and replay wiring, phone check. Other siege
equipment stays deferred.

## Combat V2 ruleset for test rooms (2026-12-05, owner decision)

The catapult only works with M2 cohesion (live-rules gate failed: mountain +50 vs fort2 33%, river worse, open
field 37%). Ship them together as an opt-in "Combat V2" battle ruleset that a room owner turns on for a test
season (like the staged daily clash). Rooms without it keep the current battle rules and cannot train
catapults. M2 + catapult stay subject to the friends playtest before becoming the default.

## Catapult numbers and Combat V2 to live (2026-12-05, owner decision)

The owner approved the agent-picked catapult economy as is: barracks level 2 unlock, march speed 0.6, carry 2
(with the food 60 / wood 100 / iron 30 / gold 15 per man, 150 s, upkeep food 3 + gold 0.75, squad max 5 already
in `training.ts`). The owner also authorized applying the catapult migration to the live playtest database and
deploying Combat V2 so a friends' room can turn it on. The catapult visual-language entry is still open.

## Squads always move toward enemies in Combat V2 (2026-12-05, owner decision)

The owner rejected the M2 empty-lane push toward the enemy back corner (a squad whose lane cleared marched to the
empty corner instead of turning to fight). Removed that branch in `packages/shared/src/battle/sim.ts`
(`moveOrBreak`); squads always move toward the nearest enemy (`stepTowards(s, foe.x, foe.y, ...)`).
`COHESION.backColumnLoss` still triggers naturally when a squad fights its way into the enemy back column.

## Catapult visual-language approved & breakable Combat V2 fort towers (2026-12-05, owner decision)

- **Catapult visual-language entry:** approved and added to `docs/visual-language.md` (Components table: Catapult
  (Combat V2) + Cohesion bar (Combat V2); Battle look note).
- **Fort towers (Combat V2):** towers remain archer-only perches (useless when empty or once the archers die).
  In the arena, archers stand visibly on top of the tower roof (`↑` cue on fire), empty standing towers dim, and
  the floating grey ellipse under the tower is removed. In `BATTLE_SIM_V2`, towers are breakable (`hp: 90,
bleed: 0.75`, v4 `BATTLE_SIM` unchanged); when a tower breaks, surviving archers drop to the ground and lose
  the tower range/damage bonus and auto-hold. Recorded in `docs/GDD.md` §8.

## 2026-12-05: Unified Region Sheet, Zero-Scroll Training, Bottom Nav & Next-Step Advisor (owner decision)

Hesham approved the UI/UX overhaul across `apps/client` (no server, shared rule, or balance changes):

1. **Unified 3-tab Region Sheet (Option A):** Replace the split between the paged Spotlight Wood Tray (`mapBuild` tray) and the long scrolling own-region modal with one unified 3-tab sheet (`الأرض والبناء` · `التدريب` · `الجيش`). Slot buildings sit at the top of `الأرض والبناء` with a 2×2 empty-slot picker (zero pagination) and direct 1-tap `ابني ثكنة هنا` when missing; `التدريب` uses a zero-scroll layout with the first unlocked unit auto-selected so quantity presets, cost pips, the primary `درّب` CTA, and the barracks queue stay immediately visible. Tapping a built barracks on the map opens `التدريب` directly; tapping an empty slot opens `الأرض والبناء` with that slot expanded.
2. **Fixed 4-button labeled bottom nav bar:** Replace the 3 unlabeled side tool seals (`map-tools-host`) with a 4-tab labeled bottom bar (`الخريطة` / `العالم` · `جيوشي` · `الأخبار` · `المزيد`), plus a dedicated `جيوشي` summary sheet (with direct training shortcut when empty) and combined `الأخبار` (التقارير + الجرنال) switcher.
3. **Optional Next-Step Advisor Pill:** Non-blocking, dismissible floating pill above the bottom nav bar guiding new players through the opening 3 steps (build barracks → train first squad → attack adjacent bandits) and reminding returning players about near-full stockpiles or idle builders.

## 2026-12-06: Combat V3 (simVersion 6), Heavy Cavalry & Arena Diorama Redesign (overnight owner delegation)

Hesham authorized the review team (`game-director` + `combat-designer` + `art-director` + `cross-reviewer`) on `2026-12-06` to finalize the remaining combat and art decisions autonomously (`"خلي التيم يقرر كل حاجة ويخلص ويطلعلي Screenshots ويعمل push على deploy branch"`) so he can review and tune any numbers after waking up. Locked decisions:

1. **Track & R3 Isolation:** `BATTLE_SIM` (`simVersion: 4`) and `BATTLE_SIM_V2` (`simVersion: 5`) remain frozen byte-for-byte for old replays. New rules live in `BATTLE_SIM_V3` (`simVersion: 6`, `COHESION_V3` `{ casualtyK: 1.6, pursuit: 0.02, wallStart: 0 }`, season flag `combatV3`, mutually exclusive with `combatV2` in `setSeasonSettings`). `POST /api/rooms` keeps server default `v4` for API compatibility while `CreateRoom` applies `{ combatV3: true }` via `api.roomSettings`; `supabase/migrations/20261206120000_combat_v3_cavalry.sql` and `supabase/apply-live-catchup.sql` add `'cavalry'` checks and enable `combatV3` on active running seasons.
2. **Charged Abilities (4 active, 3 passive):** Size-neutral charge (`0..100`, `canonicalSquadSize: 15`, action `+35` attack/heal/wall, `+15` move, `+12` healer adjacent-ally feed capped at `24`/round, damage-taken charge capped at `22`/round). Active casts at `100` (resets to `0`, no `+35` action charge on cast round):
   - `swordsman` (`cleave` / `شق الصف`): primary `×1.4` vs squad + `40%` splash to `1` adjacent enemy (`dist <= 1`, `splashCapMen: 15`), **zero siege bonus**.
   - `spearman` (`brace` / `حائط الرماح`): `×0.65` incoming damage for 1 round + `25%` melee reflect (`reflectCapMen: 15`, non-stacking).
   - `archer` (`volley` / `وابل سهام`): `×0.85` primary + `×0.65` secondary (`dist <= 1`), both suppressed `×0.85` next round.
   - `healer` (`massMend` / `دعاء الجماعة`): AoE heal (`dist <= 1`, `×1.15`) + `+4` side cohesion capped at `100`.
   - `levy`, `catapult`, `cavalry` remain passive.
3. **3 Spatial Synergies (evaluated per round):** `phalanx` (`spearman`/`swordsman` vertical buddy `×0.88` dmg taken), `guardedBackline` (`archer`/`catapult` behind friendly melee `×1.15` dmg dealt, excluded when on standing tower or mountain high ground), and `healerSanctuary` (`healer` with `>= 2` orthogonal non-healer allies: `rout ×0.5`, `+15%` heal received). `Flank Pincer` dropped (duplicates `flankMultiplier: 1.3`).
4. **Tactical Orders:** Remain **deferred** (squads continue using auto movement).
5. **Heavy Cavalry (`cavalry` · `فارس` / `فرسان`, `combatV3` only):** Procedural warhorse (`cavalryArt.ts`, `52×38`) + pack `Lancer` rider (`2` figures/squad). Barracks L2 (`food 45 / iron 25 / gold 20`, `100 s`, upkeep `food 2 / gold 0.75`), `squadMax: 10`, march speed `1.2`, carry `16`. Sim stats: `hp 44, attack 6.5, range 1, siege 0.4`, `moveSteps: 2` on dry open land (stops on water), passive `Charge ×1.5` on first strike after `>= 2` steps. Multi-target counters (`COUNTERS_V3`): `spearman` beats `swordsman` & `cavalry`; `cavalry` beats `archer` & `catapult`.
6. **Arena Redesign & Why Card:** Default Living War-Front Diorama (`hybridStage` cutaway + `T_FOAM` river exit + dirt clash-road + flank camps/banners + subtle cloud shadows + wall torches) + capped Persistent Battle Scars (`MAX_SCARS = 24`); `whyBullets` remains **100% factual** from `SimLog` (`decisions.md` 2026-12-04); charge cue (`2 px` gold bar inside `30×16` badge + `0xf2c14e` ready aura); `4+3` 2-row reflow in formation tray & training strip (`>= 44×44 px` touch targets at `360 px`).
7. **R3 Guard Pursuit Fix:** `apps/server/src/services/march.ts` tracks per-guard-squad `{ alive, active }` across `hit`/`heal`/`die`/`rout`/`break` pursuit, and `apps/server/src/services/formations.ts` `capSquadsForGuard` keeps total defender squads `<= 8`.

## 2026-12-06: resource cost redistribution

- Owner approved economy rebalance and deploy. Adopt the gentler simulation-tested candidate: pay ~10% of wood/stone site upgrade costs (L2+, rounded per resource to 5) and slot-building material costs in gold; keep initial L1 resource sites gold-free. Spearman and archer recruitment transfer 5 wood into 5 gold per soldier (wood 25/35 respectively). Total nominal prices unchanged; all production, upkeep, levy and other unit costs, build times, storage, and upgrade growth unchanged.
- Initial 20% construction / 10 gold recruitment candidate was rejected after the matched seed-1 simulation showed gold empty 25% of kingdom-days. Final candidate gold capped 20% vs baseline 46%, empty 19% vs 8%. Monitor gold shortages; see progress for detailed metrics and remaining validation. No administration fee or market change approved. Previously paid queue entries retain their original refund basis; newly submitted orders use new prices.

## 2026-12-06: Combat V4 continuous tactical combat

- Hesham approved the V4 design, implementation and rollout to the currently running season. Replace global action rounds with independently timed movement, attacks, healing and casts; preserve the formation grid for deployment and hidden navigation, squad-level simulation, terrain, forts, existing unit identities and async fairness. The server generates deterministic timestamped logs; Phaser replays them without global movement/attack barriers.
- Freeze V3 and historical replays. Prototype offline first, validate balance, path legality, casualty accounting and replay compatibility, then deploy compatible server/client code before activating V4 for subsequent battles in the running season. No reset or rewriting completed battles. Specific timing values and balance parameters remain experimental.
- Record every meaningful verified implementation checkpoint in progress.md immediately for Neon/Claude handoff.

## 2026-12-06: region-sheet-only construction (owner clarification)

- All build and upgrade actions live inside the unified region sheet. World-map resource and slot objects must not open a direct construction menu or preselect a build slot; ordinary territory selection opens the region sheet. Retain the barracks-to-training shortcut, army ring and passive work dock. This supersedes the empty-slot shortcut in the 2026-12-05 unified-sheet decision and the earlier construction ring/spotlight tray.


## 2026-12-06: unified region forces — remove reserve soldiers, named standing armies, and army caps (owner decision)

- Hesham rejected the reserve-soldier split and the 3-army cap after players trained troops that ended up stuck in "reserve" and could not be used directly.
- Remove the named standing-army abstraction and the reserve concept altogether. Every stationed soldier lives directly in its region's forces (`garrisons`); newly trained batches join that region's forces immediately, and returning, moving, or occupying troops land directly in their destination region's forces.
- Players pick exact unit counts directly from any owned region to move between connected owned regions (`POST /rooms/:roomId/troops/move`, 1 game hour per road at slowest unit speed, no truce, no warning) or to march against a target (`POST /rooms/:roomId/armies`).
- **No cap** on standing forces, simultaneous own-land moves, or simultaneous marches. Supersedes the v2.1 free-armies / 3-army-cap / reserve rules in GDD §7. Live-season migration `supabase/migrations/20261206180000_region_forces_no_reserve.sql` folds existing standing armies into their region garrisons without losing troops.

## 2026-12-08 Map selection and returning armies

- Hesham chose direct map selection for troop transfers and attack origins and targets.
- A returning army can divert to connected owned land or launch a fresh attack directly. It continues or reverses on its current road, then traverses owned intermediate regions before the target. Public warning starts at confirmation. Apply the usual shield and pact rules, the full warning window and, in daily-clash seasons, the first eligible clash after the travel ETA.
- Carry previous loot into the new order and subtract it from capacity for new loot. Credit it once when survivors settle in an owned region. A wiped army loses its cargo.

## 2026-12-09: Gemini joins the agent team; reviewers adopt adapted craft checks (owner decision)

- Gemini (Neon) now works on the project alongside Claude Code and Codex. It reads `AGENTS.md` through `.gemini/settings.json`, and the six reviewers are mirrored in `.gemini/agents/*.md`; the Claude, Codex and Gemini sets must say the same thing.
- Hesham asked for the useful parts of public MIT game-dev skills (twglhk/gamedev-agent-skills, Xyloforge/claude-game-skills, minh190902/gd-skills) and the OpenAI game-studio playtest skill to be adapted into all reviewers rather than installed as-is. Each reviewer gains a "Craft checks" section. Project rules win over those sources: no DOM HUD or menus (OpenAI `phaser-2d-game`/`game-ui-frontend` were not adopted for that reason) and no AI-generated art outside the Tiny Swords style without Hesham's approval (`sprite-pipeline`/`game-asset-pipeline` not adopted).

## 2026-12-09: Map declutter phase 1 (owner-approved)

- Close-zoom map was unreadable with many owned regions. (A) Region nameplates show the name only, as outlined text with a small owner-colour dot; owner and "ناقض العهد" no longer repeat per region (far-zoom kingdom chips keep them). (B) Names fade in between zoom 1.0 and 1.2, scale modestly with zoom, and the picked region always keeps its name. (C) ★ site badges and building level discs show only from zoom 1.4 or on the picked region; building size per level stays the always-visible cue. (D) Owned regions get a low-alpha owner-colour fill (own 0.22, others 0.16, remembered 0.10), a thick outer border per kingdom (edges against other owners, neutral land or coast) and faint lines between same-owner regions; neutral and unseen land get no fill. Thresholds are named constants next to `CLOSE_ZOOM` in `SeasonMapScene.ts`.

## 2026-12-09: Combat V4 open reserves (owner-approved)

- V4 counted reserves inside the 8-squad cap, so a 600-troop mixed army fielded only 375. Hesham approved for `combatV4` seasons: the cap (attack 8, defence 6–8 by fort) applies to board squads only; every other committed soldier forms reserve squads (up to each unit's squad max) that enter as board squads fall. Safety ceiling 96 squads per side (`BATTLE_SIM_V4.maxSquadsPerSide`). Saved formations get leftover troops added as reserves at battle time (players cannot hold troops out). The V4 home guard joins as levy reserve squads without trimming. Editor shows same-unit reserves as one stacked "×N" tile. V1–V3 unchanged. For Combat V5, troop count stays uncapped and the board-squad cap will scale with arena size after phone testing (direction, not yet a rule).

## 2026-12-07: economy & recruitment rebalance — gold-free construction, higher production, lower training/upkeep (owner decision)

- Supersedes the 2026-12-06 gold-in-construction rebalance after live-season playtest feedback (gold veins too scarce for universal gold sinks, wood/iron too tight for distributed regional garrisons and Combat V5 army diversity).
- **Gold-free construction:** `SITE_UPGRADE_GOLD_SHARE = 0` (site upgrades L2+ and all slot buildings cost wood/stone/iron only, zero gold). Gold is reserved for army upkeep, Tier-2 unit recruitment (`healer`, `cavalry`, `catapult`), expansion admin (7+ regions), and a future gold shop.
- **Higher production (`perStar`):** `farmland` 14, `pasture` 8, `forest` 12 (+50%), `quarry` 7, `iron_mine` 9 (+80%), `gold_vein` 18 (+29%). Effective immediately on running seasons; stockpile 12h cap scales automatically.
- **Lower recruitment costs & upkeep (~40%):** Tier-1 units (`levy`, `spearman`, `swordsman`, `archer`) require zero gold to recruit; all unit recruitment costs and hourly food/gold upkeep reduced by ~40% (`config/training.ts`).
- **Map generation (`config/mapgen.ts`, new seasons):** starting extra `iron_mine` and `forest` raised to `2★`; neutral `kindWeights` updated to `forest: 1.35, quarry: 0.85, iron_mine: 0.9, pasture: 0.55, gold_vein: 0.25`.

## 2026-12-10: capital starts with every resource at 2★; clearer region sheet; kingdom frontier only (owner decision)

- **Capital start sites (new seasons):** `MAPGEN.startSites.capital` = farmland, forest, quarry, iron_mine, gold_vein, all 2★ (was farmland 2★, forest 2★, quarry 1★, gold_vein 1★). Purpose: a player who loses every other region can come back from the capital alone (design rule 4). Extras unchanged. Supersedes the capital line of the step-3 start-sites decision.
- **Region sheet wording (owner feedback from the live season):** site rows read `· مستوى N` instead of `· م N`; stars get the caption `غنى الأرض` and the section a hint line that stars are fixed land richness and level is the building; site buttons read `رقّي لمستوى N (time)`, or `ناقص <resource>` when short; build-lane chips read `بنّايين شغالين X من ٢` and `بنّا العاصمة X من ١`.
- **Map borders:** the thick owner-colour line is drawn only on a kingdom's outer frontier; seams between two regions of the same kingdom use the normal thin seam (supersedes the faint same-owner inner lines of the 2026-12-09 declutter, item D).

## 2026-12-10 — Full battle deployment in V4 (owner decision)

- Hesham requested that every committed soldier fight from the start for attackers and defenders. This supersedes the 2026-12-09 open-reserves policy, including its board and reserve limits. Both sides use the available formation tiles. Extra soldiers join squads of their own type when the tiles fill up. The home guard also starts on the board.

## 2026-12-12 — Gold market (owner decision)

- Hesham approved a gold market (السوق), opened from a HUD button as an in-game panel. Players buy food, wood, stone or iron with gold, and may also sell those four for gold.
- **Pricing:** trades are in bundles (base: 20 food, 20 wood, 10 stone or 10 iron for 10 gold). Each bundle of the same resource bought in one market day costs 15% more. Selling pays 40% of the base buy price, and each further bundle of the same resource sold that day pays 15% less. The market day resets at the 21:00 Cairo clash. A buy then sell can never make a profit. All numbers live in `packages/shared/config/market.ts`.
- **Delivery:** instant, into the stockpile. A trade that would push a resource over its cap is refused, not clipped.
- Supersedes the GDD line that deferred the open market. Trading with other players by caravan is unchanged.

## 2026-12-12 — Shared visual identity and ownership (owner decision)

- Hesham assigned the non-combat visual refresh separately from combat planning and battle redesign.
  Both use the same art direction and design rules in `visual-language.md`. The combat agent retains
  formation, battle, replay and result screens. No new art direction or gameplay change was approved here.

## 2026-12-12 — Mamluk Pixel Art (owner approval)

- Hesham subsequently approved the final hybrid pixel study as the shared art reference and authorized
  implementation starting with an isolated interactive region in Phaser. See `visual-language.md`.
  The non-combat rollout follows prototype review. Combat ownership is unchanged.

## 2026-12-12 — Shared asset scope clarified by Hesham

- The earlier combat boundary defers assembling battle and formation maps. Soldier art, terrain, map
  assets and their motion are part of the common identity and should be prepared for reuse across scenes.
  The combat agent keeps ownership of combat screen integration and behaviour.

## 2026-12-14 — A pact signed mid-march sends the armies home (owner decision)

- Found by the TLA+ model of the war core (`specs/tla/WarCore.tla`): an army sent before a pact was
  accepted still fought on arrival, with no betrayal mark.
- Hesham chose: accepting a non-aggression pact turns home, at once and without a battle, every army
  either side has marching on the other's land, as if recalled. Nobody gets the betrayal mark.
- Hesham confirmed the same rule on arrival: if the target region belongs to an active pact partner when
  the army arrives (for example a partner took it during the march), the army goes home without a battle.

## 2026-12-14 — An owner who never got the warning is not fought (owner decision)

- Found by the TLA+ model: when a region changed hands during a march, its new owner was attacked without
  ever getting the warning (GDD §3, "3 h guaranteed warning").
- Hesham chose: on arrival, if the target belongs to a kingdom that did not get this army's warning, the
  army goes home without a battle. Bandit land is unaffected. In a daily clash, a second attack on a region
  that the first attack just took also goes home.

## 2026-12-14 — Art source, comeback, room history and retention (owner decisions)

From the 2026-12-14 art and retention review (findings in `progress.md`, Design review).

- **Art source:** we may draw new Mamluk sprites ourselves, beyond the free Tiny Swords pack, in the style
  of the approved Mamluk reference (`visual-refs/mamluk-pixel.png`). Start with a small slice: the capital
  sprite and a pixel-edged owner tint on one region, compared on a real phone before any wider rollout.
  The pack licence still applies to pack assets (no redistribution, no AI training on them).
- **Comeback:** capitals stay raid-only. Instead of the vassalage branch of GDD §11, add a small
  "last stand" fallback for a player who has lost nearly all their land (a short shield and a catch-up
  bonus). Its exact trigger and numbers are still to be designed and approved.
- **Room history:** the Book of Kings records each season's titles and a neutral story. Betrayals appear
  only as factual story lines, with no counters and no "most betrayed" rankings.
- **Retention:** build now, without a group test first: Book of Kings room history, the missing Fox and
  Merchant titles (GDD §12), a story-style shareable finale, and a push and vote to open the next season.

### 2026-12-14 — Diplomacy phases approved by Hesham

Implement GDD §10 in order. Mutual upgrades, two defensive allies, full groups of three. Trial one sender-controlled allied squad (30 troops) per region for one clash. Then scheduled trade, paid protection, dated intelligence, shared vision and scoped passage including offensive transit. Then coordinated sequential campaigns with individual cargo and optional compensation. Compare the provisional 10% bonus against no bonus before settling balance. Approval covers design and local implementation; release authorized 2026-12-15.

## 2026-12-15 — Stay with the pack; no new drawn art (owner decision)

Supersedes the **Art source** line of the 2026-12-14 entry. The owner: every time we draw our own art the
result is worse than the pack. So we do not draw new sprites (no Mamluk capital slice). New visuals come from
the free Tiny Swords pack. Work on the overall art feel uses layout, borders, sheet size and how the pack is
used. Art pieces we already drew and shipped (Mamluk units, loading screen) are not changed by this entry.

## 2026-12-15 — Gold market rebalance (owner request)

- Hesham: buying climbs to about 1,000 gold, which makes no sense, and selling pays far too little next to it. Buying should be a good deal cheaper and selling should pay more.
- **New numbers** (`packages/shared/src/config/market.ts`, values chosen by Claude to meet that request): buying starts at 10 gold a bundle as before, rises 3% per bundle (was 15%) and never passes 20. Selling starts at 7 (was 4), falls 3% per bundle (was 15%) and never pays under 4 (was 1). Supersedes the pricing numbers of the 2026-12-12 entry; bundle sizes, the 21:00 reset and the no-profit rule on buy-then-sell stay.

## 2026-12-15 — Agreements carry several resources (owner request)

- Hesham: one agreement should send specific amounts of several resources (food, wood, iron…) together, with each amount set separately. This replaces the one-resource-per-side trade. The requested return works the same way and stays optional.

## 2026-12-15 — Patch notes and old-version alert (owner request)

- Hesham: every update comes with a patch notes screen so players know what changed, and anyone on an old version sees an alert at the top telling them to close and reopen the game to get the update.

## 2026-12-15 — Agents write the patch note with every update (owner decision)

- Hesham: with every update, the agent writes in the patch notes exactly what changed. The rule is in `CLAUDE.md` and `AGENTS.md` (How we work).

## 2026-12-15 — Market prices follow kingdom size (owner request)

- Hesham: market prices should be dynamic. Whoever holds more regions on the map pays more than a weak player, so the weaker one has a chance to come back.
- **Numbers** (`MARKET.sizeFactor`): Hesham set the largest discount at 35%, reached by the 3-region kingdoms of the live season (average 5.6). The rest was chosen by Claude to fit: with gap = own regions ÷ average regions per kingdom − 1, the buy price is multiplied by 1 + 0.5 × gap above the average and 1 + 0.8 × gap below it, kept between 0.65 and 1.5. Selling pays everyone the same. At 0.65 a first bundle costs 7 gold and sells for 7, so buying and reselling breaks even at best; a larger discount would make it a profit.
- A buy is refused if the price rose above the total shown on the button.

## 2026-12-15 — Lighter catapult march delay (owner decision)

- Hesham: the 50% delay a catapult puts on an army is too much. Catapult march speed goes from 0.6 to **0.75** (`MARCH_RULES.unitSpeed` in `packages/shared/src/config/march.ts`), so it makes a spearman-paced march 20% longer. It stays the slowest unit, and an army still walks at its slowest unit's pace.
- The attack card names the slow units with the arrival without them, and shows the defender's warning in real time for the season speed.

## 2026-12-15 — One march pace for foot soldiers, and the road on the attack card (owner decision)

- Hesham: players complain that moving is slow, so all the small soldiers walk at the same speed. Levy, swordsman, spearman, archer and healer are all **1** (spearman was 0.9, healer 0.8). Cavalry stays 1.2 and the catapult 0.75, which now adds 33% to a foot march because the foot pace rose. New heavy soldiers or equipment added later may be slower.
- Hesham: before deciding on an attack, near or far, the player sees how many regions the army crosses, the ground of each one, and the time it takes. The attack card lists them road by road with the total.

## 2026-12-15 — Building perspective (owner decision)

- Hesham chose [angle B](visual-refs/building-angle-b.png) as the perspective reference for future building designs. Material and shadow work continues separately.

## 2026-12-15 — Finished capital (owner decision)

- Hesham approved the [finished angle B capital](../apps/client/src/season/capital-b.png), including materials and shadows, and requested designs for the remaining buildings.

## 2026-12-15 — Season building set (owner decision)

- Hesham approved the combined 40×40 pixel treatment for the region house, barracks, fort, watchtower and storehouse. The approved capital stays unchanged.

## 2026-12-15 — Season map palms, trees and resource sites (owner decision)

- Hesham approved the chunky 40×40 animated pixel style (matching the season buildings, zero 1px noise, lower-right contact shadows) for the 2 date palms and 6 resource sites (farmland, forest, quarry, iron mine, gold vein, pasture), integrated as 48-frame 12fps spritesheets. Map trees stay on the existing Tiny Swords sprites (`ts:tree:1`–`4`) because their hand-drawn foliage detail fits the map better.

## 2026-12-15 — Immediate attack warning at departure (owner decision)

- Hesham: attack warnings must fire immediately when the attack is sent, not 3 game hours before arrival (which shrinks to ~22.5 real minutes at ×8 speed and makes moving troops to defend impossible). `planMarchTimes` now sets `warnAt = departAt` so every player-targeted march warns at once, matching daily-clash and redirect marches. `MIN_MARCH_HOURS` (3 game hours) stays unchanged. Supersedes the delayed 3-hour warning line on the attack card from `fix/march-card-pace` (2026-12-15).

## 2026-12-15 — Combat V5 healers march with the infantry (owner approved)

- Hesham approved: while nobody is wounded, a Combat V5 healer stays close to the nearest infantry squad (swordsman, spearman or levy) from the start of the battle. Before, any ally beside it was enough, so it waited behind with the archers and arrived after the fight.
- When no infantry is left, it stays beside any other ally, as before (chosen by Claude). A healer told to hold still holds. Heal range, heal amount and costs do not change.

## 2026-12-15 — River regions on the map (owner approved)

- Hesham compared three looks on the real map and chose **B, the green valley**: a winding river inside its own region with earth and sand banks, reeds, a green strip and small fields. It runs below the house. One road crosses on a bridge, the others on fords.
- Rivers of two neighbouring river regions meet at their shared border when one lies to the side of the other. On the coast the river opens into the sea; elsewhere it thins out. Small wave marks drift on the water and are hidden with reduced motion.
- Not chosen: a river along the region borders down to the sea, because water beside plains and forest regions would hide which region is the river one, and the land type sets the battle arena.
- Mountain ground on the season map is now grey stone. The pack's blue slate looked like a lake from far away.
- Hesham then asked to finish the mountain look and ship it together with the rivers. Design chosen by Claude: grey crags around the region's rim, lit from the upper left, with the middle open for the house, sites and slots, and a gap wherever a road passes.

## 2026-12-16 — Demolish and resource buildings in free slots (owner decision)

- Hesham asked for a demolish option on slot buildings. He chose: **no refund**, and **no demolishing while an attack is coming** to that region. It is instant and needs a second tap.
- Hesham chose to let free slots hold a farm, lumber camp, quarry or iron mine at the output of a **1-star site**. Gold mines are excluded so the map's gold veins stay rare.
- Chosen by Claude: same cost, time and max level as on a site; one of each kind per region (the existing slot rule); demolishing is refused while the building has an order or its barracks is training.
- Hesham approved the quiet demolish button: ink outline with red text, solid red only while it waits for the confirming tap.

## 2026-12-16 — Season lengths and one night truce (owner decision)

- Players found 21 days too long and had to divide the shown times by 8 in fast seasons. Hesham chose a **7-day season as the default**, with **14 and 21** as the other options. There is no speed choice any more: the length sets the pace (×3, ×1.5, ×1) and every time shown is real time. The full table is in GDD §3.
- Attacks on players take at least 3 real hours at every length. Stockpile, shield, pact and offer hours are also real hours.
- **Night truce:** no battles between players from 02:00 to 09:00 Cairo, the same for everyone. Building, training, moving, bandit attacks and sending attacks keep working. An attack on a player that would land inside it is fought at 09:00, shown before sending. This replaces the 01:00–09:00 truce that stopped armies.
- Not chosen: a personal truce window for each player. Hesham did not like it.
- Battles stay resolved on arrival in these seasons; the 21:00 daily clash stays an opt-in flag.
- Chosen by Claude: market prices move more slowly when income is higher, so the market keeps the same weight at each length. Running seasons keep their old clock. A lobby that has not started moves to the 7-day default.

## 2026-12-18 — No daily clash; battles on arrival with the night truce (owner decision)

- Hesham removed the 21:00 daily clash. It is no longer a rule or an option for new design work. This supersedes
  "Daily clash: battles at one fixed hour" (2026-12-04), "Daily clash home guard" (2026-12-04) and the
  "21:00 daily clash stays an opt-in flag" line of 2026-12-16.
- Attacks can be sent and fought at any hour. A battle resolves when the army arrives.
- The only time limit is the night truce from 2026-12-16 (02:00–09:00 Cairo, the same for everyone, as in
  `NIGHT_TRUCE` in `packages/shared/src/config/season.ts`): no battles between players. An attack that would land
  inside it is fought at 09:00, shown before sending. Example: sent at 00:00, arriving at 02:00, fought at 09:00.
- Design rule 3 now reads "night truce" instead of "battles only at the 21:00 daily clash" in `CLAUDE.md` and
  `AGENTS.md`. The opt-in daily-clash code path and `--daily-clash` harness flag still exist; removing them is
  separate work.

## 2026-12-18 — Combat V6 direction: 6v6 characters, region garrisons, faster attacks (owner decisions)

Settled point by point with Hesham. GDD §8 "Combat V6 — الاتجاه المعتمد" holds the full text; numbers are left to
simulation. Not implemented yet.

- **Battle:** 6 slots per side, one character per slot, any composition, no per-type cap. Each type beats about two
  and loses to about two; position (front, back, flank) matters; counters must be visible mechanics in the replay.
  Terrain bonuses and buffs come later.
- **Roster, first release (7):** Shieldbearer, Axeman, Spearman, Cavalry, Archer, Naffat, Hakim. Cavalry flanks and
  beats the back row (Archer, Naffat, Hakim) and loses to front-row units. Mob and catapult are dropped. Fidai is
  parked for later.
- **Upgrades:** kingdom-wide from the capital, per unit type: 4 levels, about +8–10% HP and damage each, one small
  ability at L3, rising cost and time, one upgrade at a time, kept for the season.
- **Regions:** barracks hold at most 12: a 6-slot defence formation plus up to 6 reserve. The reserve does not fight
  the same battle; it refills the formation after a defensive win. One defensive trap per region. When a region
  falls, its reserve retreats to the nearest connected owned region with room, or is lost if encircled.
- **Attacks:** up to 6 soldiers gathered from any connected owned region. Winners stay as the new garrison; losers
  return to their region or the nearest one with room.
- **Time:** an attack on a player takes 1 to 3 real hours by route, with an instant warning. This replaces the
  3-hour minimum (2026-12-15) and the "3h guaranteed warning" in design rule 3. Moving soldiers between own regions
  takes half the attack time of the same road.
- **Protection:** after any battle the region is protected for 1 real hour whoever won; armies arriving inside it
  wait and fight when it ends, and each new battle opens a new hour.
- **Capital:** never occupied; attacks can only loot it, up to a limited share that never touches a recovery floor.
  It uses 6 slots like any region (supersedes the 8-squad capital formation).
- **Land and economy (direction):** empire upkeep that grows with the number of regions, gold wages per soldier, and
  the existing half-output period for newly taken regions, no rebellion for now.

## 2026-12-18 — Counters give an edge, not a win (owner decision)

- A 7-unit sweep of the V6 sim (plain arena, simulated) found counters near-certain: the right counter comp won about
  100%, so a battle was decided by guessing the enemy comp. Hesham chose softer counters: a counter comp should win
  about **70%**, so placement and formation still matter. Tuning stays within the approved ±5% luck.

## 2026-12-18 — 12v12 single fighters with one skill each (owner decision)

- Hesham judged the 6v6 battle "empty and dead". After watching the `?v6x` prototype in both formats (12 single
  fighters vs 8 squads of 5), he chose **12 single fighters per side**. This supersedes the 6-slot battle of the
  earlier entry today.
- Each unit type has **one active skill** on a mana bar that fills from dealing and taking damage and casts on its
  own with a visible effect; a second skill unlocks with upgrades later.
- New sizes: a region holds at most **18** (12-slot defence formation + up to 6 reserve that refills after a
  defensive win); an attack army is up to **12**; the capital formation is 12 like any region.
- Training a soldier stays cheap and fast so a weaker player can fill all 12 slots; the stronger player's edge is
  upgrades and specialisation, not numbers.

## 2026-12-18 — Character names and art style (owner decision)

- Hesham approved the character files in `docs/characters/` as the reference for drawing and simulation, so Codex and
  Claude can work in parallel.
- **Names:** سَنَد (Shieldbearer), هَدّام (Axeman), شوكة (Spearman), بَرْق (Cavalry), وَتَر (Archer), شُعلة (Naffat),
  بَلسَم (Hakim).
- **Art style:** Codex's chibi study in `art-src/lab/codex/` becomes the official character style, replacing the
  realistic V6 prototype art, with six fixes: draw Barq (missing); Mamluk conical helmet for the spearman and no ankh
  (use crescent, eight-point star or cup); team colour only on a ground ring and one cloth piece (plus the shield
  face for Sanad); one fixed frame and proportion (256 px, feet on line 232, ~2.5 heads); the naffat and hakim read
  as craftsman and physician, not magicians; one consistent pixel size.
- Still proposals: the second skill of each character and its numbers, to be settled by simulation.

## 2026-12-18 — Spearman renamed صَخر (owner decision)

- Hesham renamed the Spearman from شوكة to **صَخر** (rock: the charge breaks on him). This supersedes the name in
  "Character names and art style" above. The file is now `docs/characters/sakhr.md`.

## 2026-12-18 — Diagonal battle arena (owner decision)

- Hesham approved the diagonal arena from Codex's lab (`art-src/lab/codex/diagonal/`): red starts top-left, teal
  bottom-right, and the lines meet across the phone screen's diagonal. Presentation only: the sim keeps its own
  coordinates, so logs and balance are unchanged. Recorded in `docs/visual-language.md` "Battle look".

## 2026-12-18 — The battle field itself is diagonal (owner decision)

- Supersedes "presentation only" in "Diagonal battle arena" above. Rotating the drawing of the 100×140 field would
  shrink fighters by about 40% on a portrait phone, so Hesham chose to make the sim field itself diagonal: each side
  deploys from its corner (red top-left, teal bottom-right) and the field fills the screen. Distances, charge paths
  and flanks change, so V6x balance is re-run on the diagonal field.
- Why diagonal: on a vertical field you always see your own side from the back; on the diagonal both sides show a
  three-quarter view, and the contact line is longer, which helps 12v12 readability.

## 2026-12-18 — Combat V6 terrain: type modifiers, no obstacles (owner decision)

- Flow: owner proposal → `combat-designer` + `art-director` → `game-director` synthesis → Hesham approved.
- Four terrains stay. No fixed obstacles in the arena. Each terrain gives at most two arena-wide, symmetric modifiers:
  plain Barq charge +10%, Balsam heal +10%; forest Haddam damage +10%, Watar damage −15%; mountain Watar range +15%,
  Haddam speed −10%; river Sakhr damage +10%, Barq speed −10%. Starting values; the sim must keep any counter within
  5 points of its no-terrain value.
- Approved UI components: terrain chip, modifier arrow, replay terrain banner (`docs/visual-language.md`).
- For Combat V6 this supersedes "Terrain in the battle sim (2026-12-02)" and the obstacle parts of "Terrain visuals
  (2026-12-02)". Bridge, position-based zones and terrain consequences are parked. Spec: `docs/characters/terrain.md`.

## 2026-12-18 — Foundation: protected core, objective score, real room first (owner decision)

- Flow: Hesham asked for a broad review after patches kept failing; `game-director`, `game-designer`,
  `combat-designer` independently → `cross-reviewer`; Hesham approved all three recommendations.
- Diagnosis (simulated/hypothesis): production is equal from day 3, so presence is the scarce resource; land is
  both score and production and transfers permanently, so brakes cannot stop the snowball. Domination has not been
  observed on V6/V6x yet.
- **Protected core:** the capital and the two starting regions can be looted but never occupied. Only frontier land
  (neutral and later-taken regions) and a few central prize nodes change hands.
- **Objective score:** season points move to 3–4 public objectives plus land counted sub-linearly instead of 20/40
  per region. Exact objectives and numbers come after the economy sim; GDD §12 changes then.
- **Real room first:** one small real season (4 friends, 1 day at ×8) measuring hope, rank churn and stories before
  any further anti-domination patch. Frozen meanwhile: diminishing returns on focus fire, 7%/level, neutral waves,
  command points or windows, and further V6x combat tuning. Art and character work continue.

## 2026-12-19 — Combat V6 training and upgrade numbers (owner decision)

- Hesham approved the step-2 proposals in `packages/shared/src/config` (V6 training and unit upgrades): one fighter
  costs about 12–20 food plus small wood/iron/gold and trains in 12–25 s (a full 12 costs ~180–200 food, 3–5 min);
  upgrade 1→2 costs ~100–160 food plus wood/iron/gold and takes 30–45 min, 2→3 ×2 and 3→4 ×4; one running upgrade
  per kingdom; every kingdom starts at level 1. Exact values live in config.

## 2026-12-19 — Combat V6 march speed and carry for the new types (owner decision)

- Hesham approved the step-3 proposal: on the map the four V6-only types march and carry loot like the nearest old
  unit (shieldbearer like swordsman, halberdier like spearman, sapper like archer, hakim like healer). V6 upkeep
  uses the approved V6 wage table. A V6 barracks holds 18 (12 formation + up to 6 reserve); attack armies ≤12;
  no free home-guard levy in V6.

## 2026-12-19 — Combat V6 arrival details (owner decision)

- Hesham approved the step-4 proposals: in V6 seasons old bandit squads become 6–18 single fighters (about one per
  2.5 men); when a region is occupied the defender's surviving formation fighters retreat together with the reserve
  to the nearest connected own region with room (lost if none); an empty region is taken without a battle or replay;
  a returning army that finds every barracks full stays home as a free army and is never lost. Region terrain maps to
  the four battle terrains (plains/pasture/ruins/great_citadel → plain, gold_mine/mountain → mountain, forest and
  river as themselves). Protection is 1h after any battle, as the GDD says. Army fatigue is not part of V6.

## 2026-12-19 — Protected core details (owner decision)

- Hesham approved step 5 as built: in V6 seasons a won attack on a kingdom's core (capital + its 2 starting regions)
  takes raid loot (20% of stock, capped by carry) and never occupies; the defender keeps the region, survivors and
  reserve. The core does not move (new capital stays deferred per 2026-12-14). After a core region is looted, the
  owner's core gets **4 hours** of loot protection (to be implemented in step 6).

## 2026-12-19 — Objective scoring numbers (owner decision)

- Hesham approved the step-6 numbers for `combatV6` seasons only (V2-V5 scoring is unchanged). Daily objectives, each
  at most once per player per Cairo day: win a battle against a player ranked above you at the moment of the battle
  **15** (x1.5 when that player is rank 1); hold a key mid-map site at 22:00 Cairo **10**; repel an attack as the
  defender **10**; treaty, one of the two per day: keep a treaty active to the end of the day **5**, or break one and
  win an attack on the ex-partner **10**. End of season: land = **10 x sqrt(regions held)** rounded (replaces 20/40 per
  region), independent capital **100**, vassals as before (not in code yet). Removed in V6: 5 per battle won and the
  hourly Great Citadel points. Numbers live in `SCORE_V6` (`packages/shared/src/config/points.ts`).
- Core loot shield: after a core region is looted, the owner's whole core cannot be looted for **4 hours**. An attack
  that arrives inside the shield still fights (no waiting) but takes no loot.
- Builder's choices flagged for review: key sites = Great Citadel + 3-star resource sites outside any core; the x1.5
  applies to the ranked-win objective only; a pact counts as kept if accepted 12+ h before the day's end.
- 2026-12-19, same day: Hesham approved the three builder's choices above (key sites = Great Citadel + 3-star resource
  sites outside any core; x1.5 on the ranked-win objective only; a pact counts as kept if accepted 12+ h before the
  day's end).

## 2026-12-20 — Arabian Magical Fantasy Overhaul & Living Loop Pivot (Milestone 1 "Arabian Dawn", owner decision)

- Hesham approved the Game Director Decision Brief following a 3-round `/grill-me` session and full Design Review Team
  pass (`game-designer`, `combat-designer`, `art-director`, `cross-reviewer`, `game-director`):
  - **Superseded decisions:** Officially supersedes `2026-12-15` (stay with Tiny Swords only) and `2026-12-18` ("مفيش سحر
    في اللعبة" / no magic), and defers `2026-12-18` ("real room first") until after Milestone 1.
  - **Visual direction (Arabian/Eastern Magical Fantasy — "ألف ليلة وليلة × Clash"):** Replace Tiny Swords and 40×40
    pixel icons on the World Map & Buildings (Phase 1A) and swap UI chrome via `PatchSpec` 9-slices (Phase 1B) together
    in Milestone 1, harmonized to V6 fighters' warm `#3a2210` painterly-chibi outline and staying **≤ 122 MB GPU VRAM**
    on mobile. **Gate 0:** 390×844 phone mockup approved on Hesham's real phone before any code changes.
  - **Living Loop & 3-Era Pacing (scales to 7d/14d/21d):**
    - Era 1 starters (4): `سند، صخر، وتر، برق` (preserves cavalry↔spear counter on Day 1); unlock `هدّام، شعلة، بلسم` in Era 2.
    - **Instant PvE Hex Ruins** (deterministic 12v12 Hex puzzles with full enemy intel) gated by **Banked Expedition
      Charges (cap 2, +1 per 12 real hours)** so 2-visit/day players keep 100% parity (Rule 3). Mid-map Contested Shrines
      in Era 3 use instant PvE clear → fair async PvP hold.
    - **Pre-battle preparation (`sim_version: 12`):** Freeze `sim_version: 11` for old logs; bump to `12` for **1 Trap +
      1 Relic** per army (conditional trade-offs only, zero raw stat sticks, zero RNG procs).
    - **Cuts in V6:** Remove Daily Decrees and Pasture.
  - **Parked for Milestone 2 ("Djinn & Shrines"):** 3 new Arabian fantasy units (`سَراب` Mirage Weaver, `رَصَد` Astrolabe
    Hexer, `مارِد` Sandstone Sentinel), 2nd Trap/Relic slot, and Watchtower/Fort cuts.
  - **Rejected:** Shrinking 5→3 resources (~170-file blast radius) and doubling `keyHold` in Era 3.

## 2026-12-20 — Premium painterly look: one style everywhere (owner decision)

- Hesham chose the painterly Arabian Dawn style as the **only** style for the whole game, after the art-director
  style audit (`docs/progress.md`, Design review, 2026-12-20). Answers to the four open questions:
  - **Tiny Swords on screen:** replace all of it (trees, bushes, rocks, sheep, gold, clouds, map workers, UI sheets,
    icons), not only the pieces next to our buildings.
  - **Card and button frames:** fully painted frames, not a smoothed copy of the pixel frames.
  - **Battle arena:** a painted arena for each terrain type, with the hex grid only where the player needs it.
  - **Map ground:** seamless repeating painted tiles (works with any generated map), not one painted island per map.
- New art is made with the local FLUX.2 klein pipeline in `tools/art/` using the approved capital as a style reference.

## 2026-12-21 — Tactical Ranks Combat (`sim_version: 13`, owner decision via 3-round `/grill-me`)

Hesham tried the `ranks` tactical prototype (`apps/client/src/ranks/`) and approved promoting it as the **full replacement** combat system (`sim_version: 13`), following a 3-round `/grill-me` interview. This supersedes:
- `2026-12-18` (12v12 single fighters with active skills, 18 garrison cap, 12 attack cap, diagonal battlefield, arena-wide terrain without spatial zones, +8–10% upgrades + L3 passive, ×1.10 defender edge).
- `2026-12-19` (V6 per-fighter 12-man training/upkeep/carry/bandit scaling — re-scaled proportionally for 100-soldier armies).
- Hex (`sim_version: 11/12`) becomes read-only for historical battle replays; all new seasons, previews, bandits, and PvE ruins run `sim_version: 13`.

Approved rules:
- **Army & garrison scale:** Battle army (attack or defence) up to **100 soldiers** split into **1–8 squads** (minimum **5 soldiers** per squad unless total count of that unit type in the roster is < 5, preventing 1-soldier decoys). Region garrison cap is **150 soldiers** (**100** in defence formation + up to **50** reserve that does not fight the same battle and refills after a defensive win; retreats with survivors on occupation under the existing nearest-connected-region rule).
- **Economy scaling:** Preserve the same total full-army cost, training time, upkeep, and raid carry capacity by distributing the previous 12-fighter totals across **100 soldiers** (`÷ ~8.3` per soldier). Fast training batches (`5 / 10 / 25 / 50`; barracks L1/L2/L3 max batch `25 / 50 / 100`).
- **Upgrades, defender edge & fort:** Kingdom-wide upgrades `1 → 4` grant **`+5%` HP & damage per level only** (no L3 extra passive, keeping tactics decisive over level gaps). Defender damage edge is **`×1.08`**. The region **Fort** slot building (`L1 / L2 / L3`) grants the defender **`+10% / +20% / +30%` morale loss resistance** (no physical wall obstacles).
- **Tactical sim, seed & routed survivors:** Vertical **`400×540`** battlefield (own deploy zone `y = 282..520`, enemy mirrored `180°`). Squads have `{ unit, count, rows, x, y, angle, order }` (`auto | hold | attack | left | right | protect`), dynamic facing, frontage, flank (`×1.4`) / rear (`×1.85`) arcs, cavalry/axe charge momentum, spear brace, ranged melee pin (`×0.4`), morale + shaken (`<40` → `×0.72`) + rout + chain rout + single rally, and hakim HP+morale heal. Fresh server secret **`seed`** applies **`±4%` volley variance** and tick-order tie-breaking (mirror balance `45–55%` before defender edge). Timeout (`45s`) winner = highest remaining HP share of **standing** soldiers (tie = defender). **Routed soldiers survive** and return with survivors (only combat and `×1.45` pursuit casualties die), but routed soldiers never count toward winning.
- **Formations & templates:** Saved templates (up to 5) store per-squad unit ratios (`share`), shape (`rows`), position, angle, and order. At battle time, saved region/army formations shrink proportionally on losses, auto-fill up to 100 from available troops (excess up to 50 stays reserve), and clamp cleanly to terrain bounds (`fitTeamToTerrain`).
- **4 Hybrid Spatial Terrains:**
  - **Plain (`سهل`):** open ground, Barq charge `+15%`, Balsam heal `+10%`.
  - **Forest (`غابة`):** tree wings (`x ≤ 92`, `x ≥ 308`) give `-38%` arrow cover, `-30%` cavalry speed, and cavalry charge cap `0.35`; Haddam `+12%` damage, Watar `-12%` damage.
  - **Mountain (`جبل`):** narrow cliff pass (`x = 60..340`); Watar `+15%` range, Haddam `-10%` speed.
  - **River (`نهر`):** fixed central dry ford (`x = 126..274`, matching painted `river.webp`), wet water wings (`y = 232..308`: `-40%` speed, cancels charge, `-20%` damage); Sakhr `+10%` damage, Barq `-10%` speed.
- **Traps & Relics (Era 2, zero RNG, max `≤ 15%` mirror swing):** Max 1 Relic per army + 1 single-use Defender Trap placed at `(x, y)` in defender midfield (`y = 200..300`), consumed on real battle only:
  - Relics: `mirage_veil` (backline untargetable by ranged for first `4s`, tradeoff `-8%` backline HP); `iron_tether` (infantry `-50%` flank/rear morale shock, tradeoff `-12%` infantry speed); `ember_banner` (first charge/volley per squad `+25%` damage & morale shock, tradeoff `-6%` army HP).
  - Traps: `quicksand_sigil` (roots first attacker squad within `38px` for `3s` and breaks cavalry charge); `oil_rune` (burns first attacker squad within `38px` for `4s` + `-18` morale); `mirror_ward` (reflects `65%` of first ranged/oil volley hitting any defender squad back to shooter and negates it).
- **Ruins & Bandits:** PvE Ruins (`قبر الكتيبة` plain, `برج الرياح` mountain, `بُوتقة الجن` forest) use a fixed practice roster (`80` player soldiers vs `100` revealed guardians + revealed trap), immutable seasonal seed per puzzle, and charge refund on loss (`2/2` charges, `+1/12h`). Neutral bandits scale `35–90` soldiers in `3–6` auto-deployed squads by region tier/stars.
- **Mobile UI:** Full tactical tools (drag, width/depth/turn handles, 6 orders, split/disband) + 4 one-tap quick plans (`متوازن`, `جدار دروع`, `التفاف`, `حماية رماة`) + 5 templates + Arabian Dawn frames + `1×/2×/4×` replay + real-event "ليه كسبت / ليه خسرت" breakdown card.

## 2026-12-21 — New-player guide "سند" (owner decision)

Players complained they need a tutorial. Hesham approved this shape ("ابدأ بالشكل ده"):

- **Now, part 1:** a training battle of about two minutes, with no gain or loss, also playable in the lobby.
- **Now, part 2:** steps on the real map with dimming and a pointing hand: barracks → soldiers → attack a poor or
  normal land → defence formation → a pact with a neighbour. Waiting steps show a countdown and progress resumes.
- One or two lines per step and a skip button always. No gift soldiers or resources, and no game rule changes.
- **Later, after someone who never played tries parts 1 and 2:** one-time tips in context, and a "how to play" page.

## 2026-12-22 — Scarce landmarks on the map: castle and towers (owner decision, trial)

Hesham asked whether the map is right for the game. Finding: too little scarcity (at least as many "key sites" as
players in all 30 sampled 4- and 6-player maps). He rejected four different landmarks because they would sit near
some players and not others, then approved this version ("اعتمد وابدأ"). It is a trial: seasons use it only with
`config.landmarks = true`, off by default. Numbers are first-pass, in `packages/shared/src/config/landmarks.ts`.

- **Castle (القلعة):** one, in the middle region, equally far from everyone. Opens with era 2, 90 guards, 12 points.
- **Towers (الأبراج):** identical, with no power. 2 / 3 / 4 for 4 / 6 / 8 players, only on maps where every player has
  the same distances to them, one nearest tower each, shared with one rival. 80 guards, 8 points. For 3, 5 and 7
  players no such spots exist, so those seasons get the castle only.
- **Points** are read at 22:00 Cairo and need the landmark held since 19:00. A second landmark pays half, a third
  nothing. The season's last night counts double. They replace the 10-point "key site" hold; 3-star sites are economy only.
- **Castle power:** whoever is paid for the castle picks one, announced to all, until the next reading: see every
  attack on the road (who against which region, not how many), 10% of the others' market purchases (up to 100 gold a
  day, buyers pay no more), or attacks 20% faster (the 1-hour minimum on players stays). It ends when the castle falls.
- An absence shield protects the land, but its owner's landmarks earn no points and no power meanwhile.
- The castle and the double last night take the place of the never-built contested shrines of era 3.
- **Next gates:** bots, then the screens, then a 7-day season with friends. GDD §12 changes only if the trial is kept.

## 2026-12-22 — Map direction "ج": kingdoms and passes (owner decision)

Hesham saw the playable prototype and its bot numbers and approved the direction ("اعتمد "ج" وكمّل"):

- **Shape:** each kingdom sits on its own headland with bays between, curved borders and mountain ridges, in place of
  the round map.
- **Division:** 4 regions per player plus the middle (was 6 plus the middle). One big protected capital replaces the
  capital + 2 starting regions. Every capital has 3 ways out: its own gate and a border region shared with each neighbour.
- **Order of work he approved:** strengthen the start and give trailing players a better chance until the
  first-to-last gap is near the round map's, then finish roads, fog and forests, then put the castle in the middle.
- Exact numbers stay open until that tuning is done. Real rooms keep the round map until he approves the switch.

## 2026-12-22 — Landmark points: the sole leader gets half (owner decision)

Hesham saw the bot comparison and approved it ("اعتمدها وابدأ الكارت"). It adds to the landmark trial above:

- At the nightly reading, a kingdom that is alone in first place gets half its landmark points; everyone else gets them
  in full. A tie for first place cuts nobody. The castle's power is not affected. The standing is taken before that
  night's points (`LANDMARKS.leaderShare`).
- The card must tell the leader plainly that they get half, and why.
- The rest of the first-to-last gap is left alone until a season with friends.

## 2026-12-22 — Map shape for 10 to 20 players: islands and bridges (owner decision)

Hesham saw the playable prototype with 10, 15 and 20 players and its bot numbers and approved the shape ("اعتمد"):

- **From 10 players up** the kingdoms map splits into islands of 4 to 6 kingdoms: 2 islands for 10 to 12 players, 3 for
  13 to 15, 17 and 18, 4 for 16, 19 and 20. Below 10 it stays the one-island kingdoms map.
- The castle has its own island in the middle; every island has one tower in its middle.
- **Crossing is by bridge.** A bridge is an ordinary road between neutral lands, so marches, times and warnings work as
  everywhere else. No naval units. Every island has 3 bridges: to the castle and to the two islands beside it (with 2
  islands, two bridges join them).
- Who shares an island is drawn every season.
- He also approved **trying** more points for a tower away from home. This was approval of a trial, not of the rule;
  the result is in `docs/progress.md`.
- Real rooms keep the round map until he approves the switch.

## 2026-12-22 — A tower between every two neighbouring islands (owner decision)

Hesham saw the pictures and the bot comparison and approved it ("اعتمد"). It adds to the islands map above:

- The bridge between two neighbouring islands stops at a small islet of one region with an ordinary 8-point tower. The
  islands keep their own tower, so there are twice as many towers as islands.
- This replaces the direct bridge between two islands. The bridges to the castle do not change.
- The trial of more points for a tower away from home is closed: it changed nothing with bots, so it is not in the game.
- Real rooms keep the round map until he approves the switch.

## 2026-12-22 — Twenty player colours that stand apart (owner decision)

Hesham asked for every player's colour to be distinct, saw the before and after picture and approved it ("اعتمد"):

- All 20 colours are new, the first 12 included. The list is in `docs/visual-language.md`.
- Buildings take the same colour as the flag, for every player.
- The symbol on the flag stays as the second cue.
- This applies to every room once merged, whatever its size.

## 2026-12-23 — Real rooms play the islands map, the castle and the towers (owner decision)

Hesham authorized the live table and the merge and asked for new seasons to use all of it ("هنلعب المواسم الجديدة على
الجزر والكباري وكل التغييرات الجديدة"). This closes every "real rooms keep the round map" line above:

- Every season started from now on uses the islands map (kingdoms map below 10 players) with the castle and towers,
  at every room size (`LIVE_SEASON`). A season that already started keeps its own map and rules.
- The first-pass numbers stay as they are until seasons with friends show otherwise.

## 2026-12-22 — Map look: green valley with dawn light (owner decision)

Hesham tried the live map trial (`apps/client/look.html`) and said it looks good and can be adopted
("شكله حلو، وحاسس ان انت ممكن تعتمده"). This sets the look the season map moves to, still painted Arabian Dawn:

- Dense forests, mountain ridges and groves made of separate pieces; larger palaces and villages; long violet shadows
  and warm light from the upper left; winding tracks; kingdom borders that follow the land; violet clouds as fog.
- It must work on any generated map, so no single painted picture per map.
- He finds today's soldiers far below this level and asked for them to be improved too. The new soldiers are a
  candidate until he approves them.

## 2026-12-22 — New soldier art approved, with smoother motion in all directions (owner decision)

Hesham approved the seven repainted soldiers from the map look trial ("اعتمد وكمل باقي الحركة") and asked for the rest
of their motions, better and smooth, in all directions. This replaces the 2026-12-18 finish (heavy dark outline, two
views) and keeps its rules: chibi proportions, one role mark each, one team cloth, Mamluk clothing, no wizards.

## 2026-12-23 — New battle rules go live, `sim_version: 14` (owner decision)

After playing the trial over several rounds Hesham asked to ship it all ("عايزين ندمج ده كله بقى في برانش ديبلوي عشان
نطلع بهي"). This updates the 2026-12-21 Tactical Ranks numbers; the system, field, squads, orders and formations stay.

- **Who strikes:** every soldier is drawn; the front of a squad strikes in melee, all archers shoot. Arrows run out
  (Watar 11 volleys, Shoela 16), then weak knives; far shots are weaker.
- **One signature move per type**, visible in the replay: shield wall, wall breach, aimed volley, set spears, cavalry
  going for the backline, and pots that burst when cavalry reaches sappers who still throw.
- **Counters** are the table in `docs/characters/README.md`, now shown to players on the board and the training card.
- **The four quick plans** have new layouts, used by players, bots and automatic defence.
- **A smaller army that is chosen and arranged well should often beat a bigger one.** Simulated: 90 against 100 wins
  62% with a counter army and the best of the four plans, 45% with a random plan.

Fitted to the new rules by the main session while merging, reported to him, not chosen by him: Ruin guardians
(each Ruin is winnable with a ready-made plan, not with any plan), Ember Banner +15% / −2% army health (was +20% / −5%),
Mirage Veil −2% backline health (was −4%), the training battle's enemy, and the guide's first army (shields + spears).

Open for him: which soldiers the first era opens. With only Sanad, Sakhr, Watar and Barq nothing beats Sanad.

## 2026-12-23 — The game downloads its files once and keeps them on the device

Asked for by Hesham and put live on his word. One download screen on the first open; later opens use the stored
files, and an update downloads only what changed.

## 2026-12-23 — Shoela opens in the first era (owner decision)

Hesham approved it after seeing the numbers ("ماشي افتح شعلة من العصر الاول وانشرها"). It replaces the 2026-12-20 line
that gave the first era four soldiers:

- First era: Sanad, Sakhr, Watar, Barq and Shoela. Second era: Haddam and Balsam, with traps and relics as before.
- Why: Sanad is beaten only by Haddam and Shoela, so with both locked, shields and spears were the best answer to
  everything. Simulated has-type win % in the first era: Sanad 84 to 65, Sakhr 80 to 57, Barq 47 to 57, Watar 29 to 46,
  Shoela 63. This closes the open question in the `sim_version: 14` entry.

## 2026-12-23 — Battle planning goes live, `sim_version: 15` (owner decision)

Hesham asked for battles where the player's plan, clever or foolish, is plain to see through a simple screen, tried the
trial, had it merged and then approved putting it in running and new seasons ("طيب يلا كمل اللي ناقص"). It adds to the
`sim_version: 14` rules of the same day; numbers, counters, field and squads stay.

- **When:** each squad moves off at once, when the lines meet, 4 seconds later, when the enemy comes near, or when one of
  its own squads wavers. A squad that is itself reached fights back whatever its cue.
- **Divide order ("كماشة"):** a squad of 10 or more splits in two and goes round both sides.
- **Five ready plans** (`BATTLE_PLANS`) replace the four quick plans on the board: free, anvil, pincer, waves, ambush. The
  automatic defence uses the free one. A plan whose key soldiers are missing says so instead of doing nothing.
- **Squads think by role:** they look for a way round their own lines, blocked axes of 16 or more divide by themselves,
  shooters and healers give ground.
- Stored battles replay from their own log, unchanged.

Fitted by the main session, reported to him, not chosen by him: guardians of the third Ruin, the training battle's enemy
(26 soldiers, was 30), and each bot personality's plans.

## 2026-12-23 · تاج الممالك

Hesham approved option 4 for the mobile icon and splash. A gold crown with a turquoise jewel on burgundy, without letters, reappears on a council map beneath the Arabic title.

## 2026-12-23 — Season eras redesigned: land, pacts, castle (owner decision)

Hesham asked to redesign the eras because they were full of mistakes and outdated. He rejected a secret "who will win"
vote and a travelling crown, then approved the castle as the end of the season ("اعتمد عصر القلعة"). This replaces the
three eras of 2026-12-20 and the 2026-12-22 line that opened the castle with the second era.

- **Land era (day 1):** no attacks between players. Each of a kingdom's first three neutral lands pays 3 points.
- **Pact era (days 2-4):** war, Haddam and Balsam on day 2; traps and relics on day 3; nothing new on day 4. A day kept in
  a defensive or full alliance pays 10 instead of 5. A plain non-aggression pact stays at 5.
- **Castle era (the last 3 days):** the castle opens and the journal lists every alliance. Points, powers, the leader's
  half share and the double last night stay as they were.
- Everything opens at 09:00 Cairo. A season started at 15:00 or later gets one more day of the land era. 14 and 21 day
  seasons have 2 and 3 land days; the castle era is always 3 days.
- Only seasons started from now on; running seasons keep the older table.
- Found and settled on the way: the third era opened nothing, eras could open in the middle of the night, and the extra
  ruin charge for the lower half (2026-12-20) had never been connected. It is now, within the cap of 2 charges.

Chosen by the main session: the countdown is on the map only in the 12 hours before an opening, and the full plan is in
the season sheet, because players had complained that pinned season boxes cover the map.

## 2026-12-23: private messages built (owner request; rule already in GDD §10 and §14)

Hesham asked for private messages so every player can write to the others. The rule was approved earlier ("فيه رسايل خاصة
جوه اللعبة للاتفاقات السرية"); public talk stays in the WhatsApp group.

Chosen by the main session, not by him:

- One conversation per pair of kingdoms, inside a season. A new season starts empty; sending stops when the season ends.
- No pact, distance or era is needed to write. 300 characters a message, 20 messages a minute per player.
- The push names the sender and never shows the text, one push per unread conversation. No "seen" mark for the sender.
- Nothing about messages enters the journal, the inbox reports or the public map.

## 2026-12-23 — Relics become buffs, traps become a basic defence: direction approved for a prototype (owner decision)

Hesham reviewed relics and traps, gave the direction below and asked for a prototype ("يلا ابدا النموذج"). Season rules do
not change until he has tried it.

- **Buffs instead of relics.** The player picks one by its icon when sending an army; defenders have their own buffs.
  A buff belongs to the army's owner and is not shown to others.
- **Attack:** sandstorm (only shooters stop, everyone else fights as usual) and the victory call, which replaces the ember
  banner he disliked. **Defence:** the mirror shield covers the whole defending army and returns every shot for 2 seconds.
- **Traps** are always available to a defender and cost gold. The naphtha trap is called "خندق النار" so its name explains it.
- Scouting a trap away would ruin it, so the prototype scout says nothing about traps. Ruins may unlock extra buffs.
- Icons are made by Codex with GPT image generation.

Provisional, chosen by the main session and not approved as season rules: every number, the "steadfast" buff, one defence
buff per region, paying again only after the trap fires, and a later paid spy that would tell only the trap's type.

## 2026-12-23 — Attackers get a paid preparation, matching the defender's trap (owner decision, prototype)

Hesham confirmed one buff per side and asked how to balance a defender who also has a trap. He approved the proposal, asking
only for a clearer name for the trap protection.

- The attacker picks one buff and may pay for one preparation per attack: war drums, trap guard ("واقي الفخاخ", was
  "دروع مبلولة") or rally banner. The guard is a bet: the attacker is not told whether a trap is there.
- The victory call is no longer lost when the attacker's squad breaks first; it works at half strength.
- Target: two fully prepared sides fight about as evenly as two bare ones.

Chosen by the main session while measuring, not approved numbers: the drums also strengthen melee by 12%, the guard cuts the
trap to a quarter instead of a half, the rallied squad cannot run again for 5 seconds. Speed alone, half the trap and a plain
rally added nothing measurable.

## 2026-12-23 — Buffs, traps and preparations go into the real game (owner decision)

After trying the prototype Hesham said "دخله ع اللعبة الحقيقة يلا بينا". This supersedes relics and the old traps (2026-12-20)
for seasons that start from now on; the two prototype entries above now describe season rules.

Chosen by the main session while building, reported to him:

- **New seasons only** (`seasons.config.battleKit`). Running seasons finish with relics and the old traps.
- **Open from the first day.** The "traps and relics" opening on the day after the war is gone from these seasons.
- Every ruin win gives a free trap or preparation (third ruin: two), used before gold.
- Whoever picks nothing gets the victory call or the mirror shield, so nobody is punished for not knowing (owner agreed).
- A trap is spent only when somebody steps on it. Moving it is free; another kind is paid again, without a refund. It is lost
  with the land. A preparation is paid with the order and does not come back if the army is recalled.
- Nobody can scout or spy any of it. After the battle a side sees only what the other side really used.
- Ruin battles have no buffs, so the puzzle is the same for everyone.
- Numbers from the simulator: sandstorm 6 seconds instead of 8 (8 won too often against shooters; owner agreed), steadfast 8 seconds, sand pit
  4 seconds, stakes take a quarter of the riders' health.

Owner's answers after reading the report, same day:

- **All four buffs are open to everyone from the first day.** The main session had locked steadfast and sandstorm behind the ruins.
- Buffs are free; only traps and preparations cost gold.
- **For later, not designed yet:** gifts that may lie in a region and make its owner stronger.
- Player text says "إقليم" or "الأطلال", never "طلل", which confuses.

## 2026-12-23 — Calmer notifications (owner decision)

Hesham said the notifications feel like spam and approved the whole proposal ("نفذ الاقتراح كله"). Evidence from the live
playtest, 11 to 18 December: about 1,136 pushes to players with a device, 55% of them builds and training, 7% attack warnings,
64% within 10 minutes of the previous one, about 80 per player on 15 December. Rules: GDD §13. This replaces the instant
"build or training finished" push.

- A defensive or full ally is told about every attack on their partner. It was tied to the old daily clash, so it never fired.
- Numbers live in `packages/shared/src/config/push.ts`.

Chosen by the main session while building, reported to him: battles are grouped per 30 minutes; hunger and desertion per
3 hours; "everything" replaces the "all finished" push with the single ones and keeps the quiet night; "off" is per device,
the other two follow the player; opening the game clears whatever was still waiting.

## 2026-12-23 · Critical self-review

Hesham requested multiple critical reviews of every result before presentation. Check the work itself and how it behaves in context, then correct and recheck defects. The workflow is in AGENTS.md and CLAUDE.md.

## 2026-12-23 · Target order: three groups, never a condition (owner decision, not built)

Hesham asked what happens when the enemy has no soldiers of the targeted type, then approved this ("ثبّت الـ3 أهداف").
It adds a target order to the `sim_version: 15` battle plans that are live on `codex/deploy-playtest`.

- A squad can be told to go for one of three groups: **back line** (Watar, Shoela, Balsam), **cavalry** (Barq) or
  **front line** (Sanad, Sakhr, Haddam). No order for a single soldier type.
- The target is a preference. If the group is absent, dead or fled, the squad fights on by its normal role and never
  stands waiting for it.

Nothing else from the same discussion is approved yet: scout report, record of past battles, rehearsal, new cues, side
ambush, trap path. The buried oil and Shoela combo is parked for a later talk on combos.

## 2026-12-23 · Scout report tells the army mix, never the layout (owner decision, not built)

Hesham rejected a spy that shows the formation: whoever is seen changes the plan, and whoever sees it wins. He then approved
this instead ("ثبّت الكشّاف"). It replaces "about N, mostly X" in the scout report, and the formation-revealing spy of GDD §9.

- The report keeps the rounded total, the fort level and its age, and gives each soldier type in the region one word by
  its share of the soldiers there: **many** (30% or more), **medium** (15 to 29%), **few** (under 15%). Absent types are not listed.
- It describes every soldier in the region, reserve included, so a defender can hide a type in the reserve.
- Layout, orders, buff and trap stay secret. Price and cooldown stay as they are.
- The three shares are starting values, to be tuned by testing.

This settles "scout report" in the not-yet-approved list of the target order entry above; the rest of that list is still open.

## 2026-12-23 · No record of past battles against an opponent (owner decision)

Hesham found the proposed list of the last battles between two players useless and dropped it ("شيل السجل بس"). Changes to
the rehearsal ("جرّب"), offered in the same message, are not approved.

## 2026-12-23 · Two more cues: enemy squad breaks, enemy cavalry charges (owner decision, not built)

Hesham approved both ("ثبّت التوقيتين"). They join the five cues of `sim_version: 15`.

- **When one of their squads breaks:** the squad moves off when the first enemy squad routs.
- **When their cavalry charges:** the squad moves off when enemy cavalry starts its charge. If the enemy has no cavalry, or
  it is gone before charging, the cue becomes "when the lines meet".
- As with the other cues, a waiting squad moves after 20 seconds at the latest and defends itself at once if reached.
- Seven cues must be checked on a small phone before release.

## 2026-12-23 · Side ambush, a fourth attack preparation (owner decision, not built)

Hesham approved these rules ("ثبّت كمين الجنب"). It joins war drums, trap guard and rally banner in the battle kit.

- **Cost:** 150 gold, and it takes the attack's one preparation slot.
- **Squad:** one squad of 5 to 15 soldiers out of the army's own 100. It can be given one of the three target groups.
- **Entry:** from the left or right edge at mid-field, 4 seconds after the lines meet, or after 20 seconds at the latest. If
  the spot is taken it enters at the nearest free one on the same side.
- **If the army breaks first,** the battle is lost and the squad goes home unharmed with the survivors.
- **Ground:** not available on mountain. River water and forest trees slow it by the usual rules.
- **Secrecy:** the defender's warning counts these soldiers in the army and gives no sign of an ambush.
- **Before release, by simulation:** with both sides fully prepared the attacker still wins about 40 to 43%, and no single
  soldier type is the best ambush on every ground. If cavalry wins too often, lower its limit in the ambush.

## 2026-12-23 · Path arrows while placing a trap (owner decision, not built)

Hesham approved these ("ثبّت أسهم الطريق"), because players could not tell where a trap belongs.

- While the defender drags a trap, faint arrows from the enemy side show the usual ways in: the middle (mostly foot) and
  the two sides (mostly cavalry and flanking). Mountain shows the middle only; on river the middle is the clearest.
- An arrow lights up when the trap lies on it, with a line such as "هنا غالبًا بيعدّي الفرسان".
- The arrows come from the ground and the defender's own formation only. They never read the enemy's army or plan, and the
  text always says "usually".
- They must be drawn from paths measured over many simulated battles, not from guesses.

Offered in the same message and not confirmed by him: naming the squad caught in the sand pit on the result card.

## 2026-12-23 · Side ambush, final prototype form (owner decision, trial page only, not released)

Hesham asked for an ambush that helps its user, then approved this form ("ثبّت الكمين"). It adds to the side ambush entry
of the same day and replaces its squad size. Everything else there stays.

- **Size:** 12 to 15 soldiers, not 5 to 15. When 5 to 10 soldiers were allowed they were the best choice every time.
- **Run in:** until its first strike the squad moves at double speed and takes 30% of arrow damage.
- **Surprise:** its first strike takes 50 morale from the squad it hits, before that squad's own resistance. A smaller
  ambush takes its share of 15 soldiers.
- **Simulated, both sides fully prepared, not mountain:** the attacker wins 45.6% with 15 soldiers, 45.8% with another
  preparation and 41.9% with none (2,912 paired battles, about ±1.8). Halberdiers and sappers gain nothing on average.
- **Still to check before release:** no soldier type is the best ambush on every ground, and the 40 to 43% goal, which the
  other preparations also passed in this sample.

## 2026-12-23 · Path arrows on mountain (owner decision, trial page only, not released)

Hesham approved keeping the side arrows on mountain ("اه سيب الاسهم"). This replaces "Mountain shows the middle only" in
the path arrows entry of the same day. In simulated battles riders crossed along the two sides of the pass and foot
soldiers through its middle, so mountain shows all three arrows like the other grounds.

## 2026-12-23 · Planning screen: plans first, then one readable order (owner decision, trial page only, not released)

Hesham approved the mock-up ("ابدا اعمل الشغل") and, after seeing it built, its merge ("ماشي حلو ادمج يلا").

- Nothing chosen: the ready plans with icons and the start button. A chosen squad: when, what and on whom as three words,
  with one word's choices at a time. Rare tools sit behind "•••" and appear only when they can be used.
- Each squad's order is an arrow on the ground. It shows what was asked, never a promised way.
- On this screen the ready plan "الكمين" is called "الاستدراج", because the side ambush took the name.

## 2026-12-23 · Politics: allied soldiers, bounties and a public Diwan (owner decision, not built)

After the politics review Hesham approved these directions ("موافق برضه", "انا كدا موافق على دول"). Numbers still need
simulation and his approval before release.

- **Allied soldiers on both sides:** an ally can send up to 30 soldiers to help a defence, or to join an attack ("30 جندي في
  مشاركة الهجوم برضه"). This replaces "no attack with an ally's soldiers" of 2026-12-14. It must work on arrival time, not
  on the removed daily clash.
- **Bounty:** a player publicly offers gold for taking a named region from its owner. The gold is held when it is offered.
- **Diwan:** it shows who is allied with whom, and a pact can be offered from it directly.
- **On top of the 100:** allied soldiers are added over the 100 limit, not counted inside it. Hesham: that is what gives
  alliances a real use, so more of them will form.
- **Rejected:** the shared points pot, and the three ideas offered instead of it (alliance with a goal, secret pact, gold
  deposit).

## 2026-12-23 · Allied soldiers, detailed rules (owner decision, released)

Hesham approved these rules and asked for the build ("موافق ابدا"). They complete the politics entry of the same day.

- Only a defensive or full ally sends. Up to 30 soldiers beside one side of a battle, on top of its 100.
- **Defence:** they arrive in half an hour and stay until withdrawn or the alliance ends.
- **Attack:** the leader asks, the ally accepts, and they join the march. The land is the leader's. Loot is split by the
  number of soldiers.
- They are the ally's real soldiers, and their dead are the ally's loss. The defender is told that they are coming and
  from whom. The ally can withdraw before the battle, and the player it was helping is notified. No new points.
- **Rejected:** barring first place from allied soldiers in attack.
- **Chosen while building, not yet confirmed by Hesham:** at least 5 soldiers; one ally per side; they must leave at least
  40 minutes before an attack lands; an unanswered request lapses after 12 hours; defence can be sent unasked, attack only on
  request; an ally with a pact with the defender cannot join; loot counts the surviving soldiers.

## 2026-12-23 · Battle planning released for new seasons with the current balance

- The owner approved merging the side ambush, squad targets, the two extra cues, the scout in words and the new board for new
  real seasons ("ادمج يلا"), knowing that the attacker wins about 47% with the ambush and 45% with the other preparations when
  both sides are fully prepared. This supersedes the condition that the 40 to 43% goal be met before release; the goal stands,
  and the preparations are to be tuned together afterwards. Running seasons keep their rules.

## 2026-12-24: map buttons and five tabs (owner decision)

- The bottom bar has five tabs: الخريطة, جيوشي, الديوان, الأخبار, المزيد. This replaces the four tabs of 2026-12-05.
  Diwan leaves the tabs of الأخبار and the menu. الخريطة flies back to the player's own land.
- "ابني" on the map opens the best region at once, with two arrows to walk through the others. It does not ask the player to
  pick a region first. It shows only while a builder is free and something can be paid for.
- "العالم" / "مملكتي" stays as a button beside it, for zooming out and coming back. Hesham first dropped it, then asked for it back.
- Rejected: a "درّب" button, because inner regions often do not need soldiers and the game cannot know where they are wanted.
  Dropped with it: a market button. Empty map is not filled with buttons for its own sake.
- A small chip shows the rank and the time left. The season line had moved to the menu after player feedback about boxes covering
  the map, so it stays one line.

## 2026-12-24 · New-player guide reordered (owner decision)

Hesham approved all four parts ("اعتمد الترتيب ده وابدأ نفّذ الأربع أجزاء"). They replace the five steps of 2026-12-21.

- **First visit:** the season's goal on one screen, the training battle, barracks, a resource upgrade while it builds, army,
  attack with one line about the buff, defence with a ready plan, then "your army arrives in …, you can close the game".
- **Return:** watch the first battle, see the points, choose the second land.
- **Tips:** each system is explained once, when it first matters, at most one tip a visit: pact, scout, market, ruins, traps,
  absence shield, castle. Players who skipped the steps get them too, and they can be switched off.
- **«دليل اللعبة» in «المزيد»:** short pages on winning, resources, soldiers, battles, pacts and eras.
- The pact left the first-day steps: a 12-hour pact ended before the war opened. No gifts and no game rule changes.
- **Chosen while building, not yet confirmed by Hesham:** the pact tip appears from 24 hours before the war; no tip in a visit that
  still had guide steps; a page about being away was added to the book.

## 2026-12-24 · Land capture and battle ending (owner decision)

Hesham saw the side-by-side video and approved the look and finishing it ("عجبني اه كمل").

- **Land won or lost:** the winners march in, the old flag falls, the new one lands, its colour runs to the border, a ribbon names it.
- **Battle ending:** the last blow in slow motion, the beaten run off, the winners cheer round their flag, the result card counts the losses.
- Neither changes a rule, the server or the battle log.
- **Chosen while building, not yet confirmed by Hesham:** at most three lands in a row, lost ones first; one tap skips them all; the
  news card waits until the scene ends.

## 2026-12-24 · The leader is cut only when far ahead (owner decision)

Replaces "the sole leader gets half" of 2026-12-22. Hesham saw it hit a leader on 129 points against 123 and asked for a threshold;
he found 20 points too low, because a good player with a small lead should not be cut.

- The leader gets half the landmark points only when at least 40 points ahead of second place at the reading, before that night's
  points (`LANDMARKS.leaderGap`). Below that they are paid in full. Resource production was never cut.
- Claude proposed 40; Hesham approved it and its release into the running season without a simulation first ("ادمج وارفع").

## 2026-12-24 · Patch notes hold important changes only (owner decision)

Narrows the 2026-12-15 rule that every noticeable change gets a note. Hesham: "عايزين الحاجات المهمة المؤثرة ف اللعبة بس نكتبها".

- Only important changes that affect the game get an entry. Small fixes get none; the first one left out is the Diwan scroll fix.

## 2026-12-25 · A passage shows the land it opens (owner decision, for the running trial season)

Hesham: a passage is useless if the target behind it cannot be seen. He approved these details ("نفّذ ونزّله").

- While a passage runs, its traveler sees the owner's land and every region bordering it, as a full ally does: owner, sites
  and armies on those roads. Garrison, formation and building levels stay hidden and still need scouting.
- One way: the owner sees nothing extra. All four kinds show the map; attacking through still needs offensive or full scope.
- When it ends, the land stays as last seen. The offer tells the owner this before they accept.
- Released during the trial season as a fix, because a passage did not serve its purpose without it.

## 2026-12-25 · Clear all finished dock circles

Owner request, approved from screenshots ("اعمل وارفع"). From two finished orders in the work dock, a gold button `شيلهم` clears every
finished one in one tap, also those behind "+n". Running orders stay, and tapping one circle still flies to its land.

## 2026-12-25 · Land across a mountain is seen (owner decision)

Hesham's own land touched a region that stayed "unknown", because sight followed roads and mountains close that border. He
approved seeing over the mountain ("تمام اعمل"), then its release into the running trial season ("ادمج وارفع").

- A player sees every region that borders their own land, also across a mountain wall: name, owner, terrain, sites and stars.
- The mountain still closes the road: no attack from that side, and the card says so. Armies marching there stay hidden.
- Only the player's own land counts. A partner's land or a passage still shows what its roads reach, as before.

## 2026-12-25 · The scorpion event in the trial season (owner decision)

Hesham asked to release «أم العقارب» into the running season in "تيست", an exception to that season's freeze.

- A storm at the castle with Sanad's warning, then she appears at 22:00 Cairo on 25 December for 24 hours.
- One health shared by everybody, set by the active players when she appears; it learns from how the group did last time.
- One attack every 2 hours, led by hand. If she falls, resources by damage. If she survives, everybody loses half of the lands they took.
- A kingdom whose absence shield is up at that moment keeps its lands, whenever the shield was raised ("اعفيه").
- The reward amounts, rounding half down, furthest lands first and the learning steps are Claude's numbers, released with it and still open to change.

## 2026-12-26 · Scorpion event attack every hour (owner decision)

Supersedes the 2-hour attack interval in the 2026-12-25 scorpion event decision. During the live trial season Hesham asked to change the attack cooldown against «أم العقارب» from every 2 hours to every 1 hour ("نعدله ونخليه كل ساعة عشان خاطر كده مش هنخلص") and merge and deploy immediately.

- `BEAST.event.everyHours` is now `1` (was `2`). No database migration needed: cooldown is calculated live from each kingdom's latest `beast_fights.started_at`, so it takes effect immediately for the running event.

## 2026-12-28 — Three permanent starting regions after expansion, next season only

Hesham confirmed the one-capital opening and Sanad's two conquests. Once acquired, those two starting
regions and the capital stay with their kingdom for the season, so a defeated player retains three regions.
This supersedes capital-only protection on new maps for future seasons. The current season stays unchanged.
Review map spacing, count and layout alongside unit and trap balance and simpler battle planning. No map
size, allocation method, balance values or interface changes have been approved yet.

## 2026-12-28 — Next-season map, preparation and team reference

Hesham's follow-up supersedes the pending size, allocation and preparation decisions above.

- For 11 players use 71 regions. Compare three visual layouts with the same 11 players before choosing
  one. Reserve two specific regions per capital at generation, even for late arrivals and guide skips.
  They enter permanent occupation protection when acquired. Raiding and loot remain under review.
- Approved the preparation flow in UX-01, including a free preview without saving or spending, and explicit
  confirmation for defense saves and dispatch. See the next-season sections of GDD and visual-language.
- Every agent working on the next season reads `docs/al-mamalik-version-2.md` for ideas and status.
  The existing progress and handoff workflow continues. No combat values or new skills approved here.

## 2026-12-28 — Next-season character skills framework (`BAL-02`, owner decision, not built)

Hesham approved the structure for character skills in the next season ("اه ثبتها"), updating the
2026-12-21 "no extra ability at level 3" upgrade rule for future seasons once implemented (the current
running season stays unchanged):

- **Placement:** chosen in the kingdom-wide character upgrade screen, never inside battle preparation
  (keeping `UX-01` clean on small phones).
- **Shape:** 4 distinct passive playstyle/counter skills per character (no raw stat-sticks); the player
  picks **2** that stay fixed for the season, with **1 respec option** per character.
- **Pacing:** the two skill slots unlock progressively across **2 upgrade levels** tied to season eras,
  preventing players from finishing progression by day 2.
- **Visuals & visibility:** each skill shows a distinct painted visual effect (`VFX`) on the character
  when triggered (rather than 28 full frame-by-frame multi-direction animations), and appears in the
  battle summary only once triggered in combat.
- **Rollout:** prototype and simulate **Sanad** alone first (4 skills, 6 pairs, painted VFX, balance
  check across terrains) before designing the other 6 characters.
- **Still open:** exact unlock level pair (e.g. L2+L4 vs L3+L4), any respec cost, exact skill
  definitions and numbers, and final tuning alongside `BAL-01` upgrade scaling.

## 2026-12-29 — Next-season war rules: siege, slow training, returning wounded, one army per target (owner decision, not built)

Hesham approved these for new seasons ("اعتمد وابدأ"). The running season stays unchanged. The approval sets the
rules; the numbers below are starting values for simulation.

- **Slow training:** 100 soldiers take about 4 hours in one barracks (about a minute today), at today's prices. Every
  barracks trains on its own, so more land gives a bigger army. Hesham rejected a cap on soldiers and a single
  training line per kingdom. This supersedes the training time of the 2026-12-21 economy scaling.
- **Returning wounded:** when the defender wins, half of its fallen soldiers return before the next battle.
- **One army per target:** a kingdom has at most one attacking army on the road to the same region, from any of its
  regions. A new one can leave once that battle is over. The proposed 6-hour wait was dropped.
- **Siege:** a region with no road to its capital through own land produces half (as today), starts no new training or
  building, and gets no returning wounded. Work already started finishes. Its soldiers still defend and attack, and
  the region is never lost by itself. The player is notified and the map marks the region.
- **Still open:** the final numbers, the first 100 soldiers of a season training fast, and the 93-region ring with a
  first era limited to each kingdom's own area.

## 2026-12-29 — Next season: a border garrison refills from inner regions (owner decision, not built)

Hesham rejected automatic training for the defender: the defender trains by choice, like the attacker. Instead a
region that lost soldiers draws them from its owner's inner regions ("شايف ان ده اوبشن كويس").

- **Still open, being simulated:** whether soldiers leave after the battle or as soon as an attack is on the way, the
  size it refills to (100 tried), how many an inner region keeps (50 tried) and whether the player can switch it off.

## 2026-12-29 — Next season: siege rethought and the five war rules approved for building (owner decision, not released)

Hesham pointed out that half production means little with one stockpile per kingdom, and that no training only makes the
loss certain. He then approved this version and the build on a separate branch, without merging ("اعتمد وابدأ التنفيذ").
It replaces the siege in the entry of the same day.

- **Siege has two effects:** no soldiers come from the rest of the kingdom, and training there takes twice as long.
  Building goes on and the wounded return. The half production that already exists stays. Cut-off regions connected
  to each other still send soldiers among themselves.
- **Training:** 100 soldiers in 4 hours, no cap on soldiers, one order up to the region's room (150).
- **Wounded:** half return when the defender wins. **One army** on the road per kingdom and target.
- **Refill from inside:** when an attack leaves and after a held defence, up to 100, inner regions keep 50, with a switch
  for each region.

## 2026-12-30 — Next season: the map shape is the bridge river (owner decision, not built)

Hesham chose «نهر الكباري» after seeing it drawn in the real map scene beside the arena and the mountain passes
("ماشي، نمشي على نهر الكباري وجرب عليه الأبراج المتنقلة"). It settles the shape left open in `MAP-01` and replaces the
earlier candidates (two islands, the ring, the necklace, the arena, the valley).

- **Shape:** one continent with every kingdom on the outer land, a ring river around a large middle with the castle, and
  a bridge for each kingdom's side: 11 bridges and 73 regions for 11 players.
- **Still open:** moving the towers every day is being simulated only, not approved. So are the look of the middle, how a
  tower is marked, and the layout for other room sizes. The approved count was 71 regions; this drawing has 73.

## 2026-12-30 — Next season: 73 regions, fixed towers with a switch to move them (owner decision, not built)

After the bot seasons on the bridge river ("خليها ثابتة ومعاها اختيار النقل", "عدد الأراضي خليها 73"):

- **Towers** stay where they are by default. Moving them every day is a season option.
- **Regions:** 73 for 11 players, replacing the 71 approved on 2026-12-28, so every side gets the same number.
- **Rejected:** the look of the second drawing, with sand and palms in the middle and rings around the towers
  ("مش عاجبني"). A new look is being prepared for him to choose.

## 2026-12-30 — Next season: the bridge river looks like a royal garden (owner decision, direction only)

Hesham saw three concept pictures and approved the recommendation ("كمل مع اقتراحك"): the royal garden as the base, with a few
touches of the ancient capital.

- **Middle:** a green garden valley with orchards, cypress and flower meadows, and the castle on an island in a small lake.
  Six small bridges cross it, one for each road to the castle, so play does not change.
- **Touches:** rose blossom trees and a few old arches, in few places, so each side has a mark people can name.
- **Towers:** taller, on a stone terrace, with a lit fire and a long pennant. No rings on the ground.
- **Still open:** the pictures are a direction, not game art. He reviews the pieces in the real map scene before anything is built.

## 2026-12-30 — Next season: the royal garden pieces are approved (owner decision)

Hesham saw the pieces in the real map scene and said "اعتمد قطع البستان الملكي وركّبها في اللعبة". This closes the point left open in
"the bridge river looks like a royal garden": the cut trees, rocks, flowers, blossom, old arches, the lit tower, the lake with six
bridges and the brighter ground go into the game for the bridge river map. Merging is a separate decision.

## 2026-12-30 — Next season: 95 regions with open roads between neighbours (owner decision)

Hesham asked for a bigger map with more room to expand, saw 73 and 95 regions compared over full bot seasons, and said "اعتمد الـ95 المفتوحة".

- **Regions:** 95 for 11 players, replacing the 73 approved earlier the same day. Each kingdom gets two more lands between its two
  reserved lands and the bridges. Lands keep their size; the world is larger. The castle is 6 roads from every capital, not 5.
- **Neighbours:** a road joins the new lands of two neighbours. Mountains stay only between their reserved lands.
- **Known cost, from bots:** less fighting in the middle, and free land still ends on day 4 or 5.
- Not merged. Guards that grow stronger towards the middle are liked as a direction ("حلو ده") and being simulated; no numbers approved.

## 2026-12-30 · One main branch and a smaller repo (owner decision)

Hesham asked to delete files with no use, make `main` the main branch, fix the deploy branch that could not be checked out, and
clean the Markdown files.

- `main` is the main branch. Chosen by the main session: `codex/deploy-playtest` stays as the branch the hosting builds, moved only by
  a push from `main` on his word, so the cleanup changed nothing on the live game.
- Chosen by the main session: from `docs/archive/` only the v1 GDD, decisions, progress and `design-v2` were kept; `docs/progress.md`
  holds the current state and its old text moved unchanged to `docs/archive/progress-2026-12.md`. Deleted files are in the tag
  `pre-cleanup-2026-12-30`.
