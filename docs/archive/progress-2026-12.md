# Progress history, 1 to 30 December 2026

> The whole `docs/progress.md` as it stood on 2026-12-30, before it was shortened. History only: read `docs/progress.md` for
> the current state. Old paths, branches and worktrees named here may be gone.

# Progress

## Current handoff — Tactical Ranks Combat (`sim_version: 15`) & Arabian Dawn (M1)

**Resume here, not the historical build plan below.** Tactical Ranks Combat (`sim_version: 15`, up to 100v100 soldiers in 1–8 squads on a 400×540 vertical field with 4 hybrid spatial terrains) is the active combat system for all new battles, previews, bandits, and PvE ruins; Hex (`sim_version: 11/12`) stays read-only for historical replays, and painted Arabian Dawn is the single visual style.

### Checkout and state

- **2026-12-27 · Fix `formation_bad_size` on overflow garrisons (>100 soldiers) with 5–7 of a unit type (owner: "اعمل فيكس أه دلوقتي ويلا ادمجه وارفع").**
  Branch `fix/formation-min-squad-size` from `origin/codex/deploy-playtest` (`aa41cb5`), pushed to `origin/codex/deploy-playtest` during the live trial season. Patch note `2026-12-27-formation-min-squad-fix`.
  - **Cause:** `autoFormationRanks` and `fitToGarrisonRanks` (and therefore `planFormation` and `expandTemplateRanks`) used `pickFightersV6(counts, 100)`, which scaled every unit proportionally without respecting `FORMATION_V6.minSquadSize` (5). Whenever a region garrison exceeded 100 soldiers and owned 5–7 of a unit (e.g., 5 Hakim in a 166-soldier garrison -> 3 Hakim on field + 2 in reserve), the game generated a `<5` squad that `validateFormationRanks` immediately rejected on save with `formation_bad_size`.
  - **Changed:** added `pickFightersRanks` in `packages/shared/src/formation/formationRanks.ts` (raises any proportionally shrunk `1..4` type back to `minSquadSize` when `available[unit] >= 5` by borrowing from the largest types above `minSquadSize`) and switched `autoFormationRanks` and `fitToGarrisonRanks` to use it; clarified `formation_bad_size` and fixed stale `12` in `formation_too_many_squads` in `apps/client/src/format.ts`; added regression tests in `packages/shared/src/formation/formationRanks.test.ts` and patch note in `apps/client/src/updates/patchNotes.ts`.
  - **Verified:** `packages/shared` + `apps/client` (143 files, 1,866 tests), `packages/shared/src/formation/formationRanks.test.ts` + `apps/server/src/formationsV6.test.ts` + `apps/worker` (8 files, 30 tests, including 4-day bot season), `pnpm typecheck` (4/4), `pnpm lint` (0 errors, 7 existing warnings in `SeasonMapScreen.tsx`), `pnpm format:check`, and `pnpm -r build` (Vite production bundle) all clean. **Not checked:** full server suite outside `formationsV6.test.ts`, real phone UI.

- **2026-12-26 · Scorpion event attack cooldown reduced from 2 hours to 1 hour (owner: "نعدله ونخليه كل ساعة ... اعمل الكود وادمجه وارفعه على طول").**
  Branch `feat/beast-trial` (worktree `../Al-Mamalik-beast`), pushed to `origin/codex/deploy-playtest` during the live trial season. Patch note `2026-12-26-beast-hourly`.
  - **Changed:** `BEAST.event.everyHours` set from `2` to `1` in `packages/shared/src/config/beast.ts`; server `beast_wait` hint (`apps/server/src/errors.ts`), client `beast_wait` error (`apps/client/src/format.ts`), and Sanad's arrival beat (`apps/client/src/beast/BeastTelling.tsx`) now read `BEAST.event.everyHours` instead of hardcoding 2 hours; cooldown tests updated (`packages/shared/src/season/beastEvent.test.ts`, `apps/server/src/beastEvent.test.ts`, `apps/client/src/format.test.ts`). No migration needed (`nextBeastTry` reads `beast_fights.started_at`).
  - **Verified:** `pnpm typecheck` (4/4), `pnpm --filter @mamalik/client build`, `pnpm lint` (0 errors, 7 existing warnings in `SeasonMapScreen.tsx`), `pnpm format:check`, full test suites — shared 547, client 1,318, worker 14, server 288 (2,167 passed). **Not checked:** real phone UI.

- **2026-12-25 · The scorpion event released into the trial season (Claude, owner: "عايزين ندمج على السيرفر الحالي والموسم الحالي").**
  Branch `feat/beast-trial` (worktree `../Al-Mamalik-beast`) with 6b5cedf merged in. Storm as soon as the release is up, she comes at 22:00 Cairo on
  25 December and stays to 22:00 on the 26th. Only this season has a `season_beasts` row; no other season gets the event by itself.
  Merged tree: shared 547, client 1,318, server and worker 302 pass; types, lint and formatting clean. The update card only hints at the castle, so
  the surprise stays Sanad's. Not tried on a real phone. Details: "Season monster" section below.

- **2026-12-25 · Land across a mountain is seen (Claude, owner's report with a screenshot).** Branch `feat/see-over-mountains` (worktree
  `../Al-Mamalik-mountains`) from 178b991. Merged into `codex/deploy-playtest` on the owner's word ("ادمج وارفع"), during the trial season. Patch note `2026-12-25-over-mountains`.
  - **Cause:** sight followed roads only, and the kingdoms map has touching regions with a mountain wall and no road (`kingdomsMap.walls`).
    The card then told the owner of the land beside it to get land beside it.
  - **Changed:** `overMountains` in `seasonMap.ts` adds the other side of a wall to the view and to the last-seen memory, for the player's own
    land only; armies and smoke still follow road sight. `attackOption` has a `mountains` answer and the card says no road leads there.
  - **Checked:** all 2,108 tests, typecheck, lint; 4 new server tests (land shown, nothing for others, memory, army hidden); local season in headless
    Edge at 390x844 and 360x640. Generated maps for 3 to 20 players, two seeds: every shared border is a road or a wall, except corners of
    at most 17 units that touch a few regions on maps from 10 players up, left as they were.
  - **Seen, not changed:** at 360 px the neutral owner row (`ownerRow`) runs its second line out of the frame.
  - **Not checked:** a real phone; the live season.

- **2026-12-25 · The map stopped moving under the finger; slow opening on weak phones (Claude, players' complaint and a player's video).**
  Branch `fix/performance` (worktree `../Al-Mamalik-perf`) from 23eb61f. Merged into `codex/deploy-playtest` on the owner's word, during the trial season. Client only; look and
  rules unchanged. Patch note `2026-12-25-map-stuck`.
  - **Cause of the stuck map:** a slot building of level 3 carries a waving flag. A map refresh redraws the buildings and destroys that flag,
    but `MapLife` kept animating it and threw; Phaser asks for no next frame after an error, so the map stopped drawing while taps and
    sheets still worked. Since 537e463 (2026-12-24), when a refresh stopped clearing the flags' group. Reproduced with one ordinary refresh
    for a kingdom with a level 3 fort, also on 319c4a1 (before the "Lighter game" release).
  - **Cause of the slow opening:** a regression of "Lighter game": painting took a fixed 12 ms of every frame, so slow frames painted little.
  - **Changed:** `MapLife` forgets a picture when it is destroyed; an error in a frame is reported once and no longer stops any on-demand
    game (`guarded` in `ui/gameLife.ts`); opening work takes a share of the frame time (`ui/frameShare.ts`), nothing is drawn before the
    map stands, and small images skip the early unpacking.
  - **Measured** (software graphics, 4x slower processor, dev build): the map stands after 8.5 s before "Lighter game", 22.4 s in the
    released version, 9.3 and 11.0 s now. Refresh, land won, land lost and land between others: the map keeps drawing, no errors.
  - **Not checked:** a real phone; the complaining player's own account.
  - **Open:** opening the map holds about 8 WebGL canvases (measured); phone browsers may allow fewer than desktop ones, and the oldest one goes blank past the limit.

- **2026-12-25 · Clear all finished dock circles (Claude, owner's request).** Branch `feat/clear-finished-chips` (worktree
  `../Al-Mamalik-clear`) from f97952d. The owner approved the look and the release ("اعمل وارفع"), during the trial season. Client only.
  No patch note: the owner keeps the updates card for important changes.
  - **Changed:** from two finished orders in the work dock, a gold double-check button `شيلهم` stands first in the row; one tap removes every
    finished one, also those behind "+n". Running orders stay; tapping one circle still flies to its land. The button takes one
    of the six places (`dockRow` in `workDock.ts`, drawing and tap in `mapBuild.ts`).
  - **Checked:** 1,294 client tests, typecheck, lint, format; local client in headless Edge at 390x844 and 360x640 with finished and
    running orders injected into the dock and real clicks. **Not checked:** a real phone, orders finishing by themselves.

- **2026-12-25 · Lighter game: no long stops, smoother map (Claude, players' complaint).** Branch `fix/performance` (worktree
  `../Al-Mamalik-perf`) from 319c4a1. Merged into `codex/deploy-playtest` on the owner's word ("اعمل"), during the trial season. Client only; look and rules are meant to
  be unchanged. Patch note `2026-12-25-lighter-game`.
  - **Causes:** opening the map painted the whole ground, sent seven large soldier files to the graphics card (and dropped them at once) and
    drew every label in one frame; every map object was drawn wherever it stood; newly seen land repainted the ground in one frame.
  - **Changed:** the map and the replay prepare over several frames before they open (`openingPieces`); the ground really paints piece by piece
    (`settle` in `groundPieces`); large soldier files stay in plain memory (`replayV6/soldierSheets.ts`); images are unpacked before
    they reach the graphics card (`ui/decodeImages.ts`); objects outside the view are not drawn (`season/mapCull.ts`).
  - **Measured** (old and new client on the same simulated 10-player season, day 3; 390x844, 4x slower processor, desktop graphics, dev build):
    longest stop while opening 2257-3192 -> 464-946 ms (4 openings each) and the map stands after about 11.2 -> 9.1 s; one run each: pan
    38.6 -> 58.8 fps, pinch 36.1 -> 53.9, far view 42.6 -> 55.0, refresh 47.8 -> 55.2; longest stop when a replay opens 1457 -> 402 ms.
  - **Checked:** 1,292 client tests, typecheck, lint, format, client build; map (near, far), replay and formation board looked at on screen
    beside the old version.
  - **Not checked:** a real phone; the repaint when new land is seen in play was not timed. **Left as is:** a 400-600 ms stop
    while a phone reads the code and when the first large card opens; the read-only Hex replay still opens in one frame.

- **2026-12-25 · A passage shows the map (Claude).** Branch `feat/passage-sight` (worktree `../Al-Mamalik-passage`) from 537e463,
  release approved by the owner ("نفّذ ونزّله"). Rule: `docs/decisions.md`. Patch note `2026-12-25-passage-sight`. No migration.
  - **Changed:** `passageSightOwners` (`services/passage.ts`) feeds the fog in `readSeasonMap`; `rememberPassage` keeps the last view when a
    passage starts and ends; the offer sheet says what will be seen. The live trial season had no open passage before the release.
  - **Checked:** shared and client 1,800 tests, server and worker 289, typecheck, lint, format, client build. Local season of 4 at 390 px: a
    passage took its holder from 4 to 7 visible lands, the owner stayed at 4, no garrison or building was sent; offer and edit sheets
    read on screen. **Not checked:** a real phone, and a whole march through a third player's land played on screen (server test only).
  - **Open, older than this work:** a new passage offer starts on the trade kind, and the card of far land does not mention a passage.

- **2026-12-25 · Moving soldiers counts the free room (Claude, players' complaint).** Branch `fix/garrison-room`, worktree
  `../Al-Mamalik-room`, from 537e463. Merged into `codex/deploy-playtest` on the owner's word ("ادمج وارفع"), during the trial season.
  No game rule changed: a region still holds 150.
  - **Cause:** the refusal text still said 18; the move sheet started with every soldier and never showed the destination's room; and
    the economy view read walking troops from `garrison_moves`, which nothing writes any more, so the client showed room that the
    server (`regionLoadV6`) had already given to soldiers on the way. The training card had the same wrong number.
  - **Changed:** `readEconomy` lists the walking troops the server counts; the sheet shows the destination's load (with training and
    soldiers on the way) and cuts the choice to what fits, keeping the mix (`regionRoom`, `fitCounts`, `roomLine`); moving a standing
    army that does not fit says why; `garrison_full` and `army_too_big` take their numbers from the config.
    Patch note `2026-12-25-garrison-room`.
  - **Checked:** all client, shared, server and worker tests, typecheck, lint. Played at 390x844 on a local season: 100 into a region of
    100 became 50; after sending 35 the next move offered 15; then the full region was refused with its reason. The live
    database (read only) had no region over 150 and nothing wrongly counted.
  - **Open:** no real phone; moving a standing army was checked by tests only. Launch entries `room-api` / `room-client`.

- **2026-12-24 · Lighter land-taken scene (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج").** Branch
  `perf/land-and-ending` (worktree `../Al-Mamalik-moments`) from 7c118ca. The owner said the scene is heavy on phones. Look and timing are meant to be unchanged.
  - **Changed (client only):** a map redraw round the scene runs in pieces, one per frame (`applyMap(..., spread)`, `groundPieces`);
    the scene's own pictures are made before anything moves (`LandTaken.making`); names, kingdom chips and site badges that did not change
    are kept; the colour's edge is joined lines; star chips and level discs are one picture each; during the scene things well outside the
    screen are not drawn and the water ripple rests. No patch note: the owner asked to leave it out.
  - **Measured** (390x844, 4x slower processor, desktop graphics, other programs running, so times vary): draw calls per frame 83-85 -> 30-31;
    longest stop inside the scene 169-576 ms -> 96-182 ms; longest stop before it 182-941 ms -> 162-395 ms. When the new land lifts fog the
    scene now starts about 2 s later, while the map stays alive. The battle ending already ran at 55-60 fps in the same test: not touched.
  - **Checked:** old and new films side by side, win and loss; tap to skip, open sheet, reduced motion, five lands in a row; one real march won with the game open; 1,282 client tests,
    typecheck, lint, client build.
  - **Open:** no real phone was measured.

- **2026-12-24 · Scrolling the Diwan no longer opens a kingdom (Claude, owner's report).** Branch `fix/diwan-scroll-tap`, worktree
  `../Al-Mamalik-diwantap`, from 7c118ca. Merged into `codex/deploy-playtest` on the owner's word. Client only, no rule changed.
  - **Cause:** the Diwan row's own touch zone never asked the panel whether the finger had scrolled (`scrolled()`). The report card
    buttons (`inboxCard.ts`) and the region arrows (`buildTour.ts`) had the same gap; all three now ask. No patch note: the owner wants only important changes there.
  - **Checked:** three new tests in `seasonM3.test.ts`; the Diwan and report ones pass only with the fix. All client, shared, server
    and worker tests pass (worker run again in parts after a runner error with no failed test). Typecheck and lint have no errors. In the
    local client at 390x700, a drag that began on a row scrolled the list and opened nothing, and a tap opened the kingdom.
  - **Open:** no real phone; the report buttons and arrows were checked by tests only. Launch entries `diwan-api` / `diwan-client`.

- **2026-12-24 · Leader cut only from a 40-point lead (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج وارفع").** Branch `fix/leader-gap`, worktree `../Al-Mamalik-leadergap`,
  from 955bdcf. `runawayLeader` in shared `season/landmarks.ts`, used by the nightly reading and the landmark card, whose text now says
  points, not resources. No migration; a running season follows it from its next reading. Patch note `2026-12-24-leader-gap`.
  - **Checked:** leads of 39 and 40 points at a real nightly reading, and the three card texts. Typecheck and lint clean. Two unrelated
    tests failed once in full runs (`march.test.ts` file read error, `app.test.ts` setup timeout under load) and passed when run again.
  - **Open:** no simulation of the first-to-last gap, no phone check of the card.

- **2026-12-24 · Clearer soldier upgrade sheet (Claude).** Branch `feat/upgrade-wording` (worktree `../Al-Mamalik-upgrade`) from
  955bdcf, merged into `codex/deploy-playtest` on the owner's word ("ادمج وارفع"). Players asked what "+5%" means.
  Wording only, no number changed: each row names the stats
  (health and damage, health and healing for Balsam), the total now and after the upgrade, and the time; the intro says speed and
  reach do not change. The percent is read from `BATTLE_SIM_RANKS.levels.hpDmgPerLevel`. Files: `season/upgradeCardV6.ts`,
  `season/trainV6.ts`, patch note `2026-12-24-upgrade-wording`. Checked: client tests, tsc, eslint, and the sheet at 360x780 in the
  development page (`?trainv6=1&sheet=upgrades`, launch entry `upgrade-trial`) in every row state. Not checked on a real phone.

- **2026-12-24 · Taken land says when it settles (Claude, player question passed on by the owner).** Branch `fix/settle-time`, worktree
  `../Al-Mamalik-settle`, from 955bdcf. Client only; merged into `codex/deploy-playtest` on the owner's word ("ادمج ونزّله"). Patch note `2026-12-24-settle-time`. No rule changed.
  - **Built:** the map chip over own settling land reads "هيستقر بعد ٣ س و٢٠ د" (was "بيستقر · نص الإنتاج"), and the land tab of the region
    card has a paper timer chip with the half output and the same time (`timerChip` in `buildUi.ts`). Both count seconds in the last
    hour. The map reloads when the time is up, so the chip goes and the rates refresh.
  - **Seen at 390x844 and 360x640** in the browser pane, with the settling time injected into the map answer on a local season: chip, card,
    countdown, the 60 s reload, and the chip going at zero. 1,277 client tests, typecheck, lint, format and build clean.
  - **Not checked:** a real phone, and land taken by a real march.
  - **Next:** look at it on a real phone during the trial season.

- **2026-12-24 · Land capture and battle ending (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج وارفع"),
  during the trial season.** Branch `study/land-and-ending`, worktree `../Al-Mamalik-moments`, from 182f255. Client only. Patch note
  `2026-12-24-land-and-ending`.
  - **Built:** `season/landTaken.ts` (the scene, 5.2 s), `season/landChanges.ts` (what changed since this device last showed the map,
    kept in `mamalik.lands.<kingdom>`), the queue in `SeasonMapScene.setMap`, `replayV6/ending.ts` (ending and result card). Existing
    sounds. Nothing plays under an open sheet; it waits. Reduced motion draws the map at once.
  - **Checked:** real marches on a local season at 390x844 in headless Edge: a land won after being away, one lost and one won with the
    game open. Injected: five lands (three shown), tap, covered map, reduced motion. 1,275 client tests, typecheck, lint, build.
    At 4x slower CPU the redraw took 496 ms before the scene moves and 78 ms in it (one run, software drawing).
  - **Open:** a real phone (speed, sound level).

- **2026-12-24 · Building cards say what the next level gives (owner request; branch `feat/next-level-output`, worktree
  `../Al-Mamalik-nextlevel`, from 386115a; merged into `codex/deploy-playtest` on the owner's word ("ادمج ونزّله")).** Patch note `2026-12-24-next-level`.
  - **Built:** the map answer carries `nextRatePerHour` for own sites and resource slots (same supply, calm and decree as
    `ratePerHour`; `seasonMap.ts`). The land tab of the region card shows it with the gain, and the next effect of the
    barracks, fort, watchtower and storehouse (`nextLevelLine` in `buildRing.ts`, `regionBuildCard.ts`). An unbuilt site
    says what it will make. The fort line now gives its morale number.
  - **Fixed:** the barracks card showed the old batch sizes 20 / 40 / 80; the real ones are 25 / 50 / 100.
  - **Tests:** shared 515, client 1,290 with economy, server and worker 287, typecheck, lint and format clean. A server test
    checks that the rate shown before building is the rate the finished building makes.
  - **Seen in the browser at 390x844 and 360x640** on a local season: fort and site rows (108 now, 194 after).
  - **Not checked:** a real phone, and the barracks, watchtower and storehouse rows on screen (unit tests only).
  - **Next:** look at it on a real phone.

- **2026-12-24 · Painted soldiers on the map, carved sheet frame, times with units (owner request; branch
  `fix/map-soldiers-card-frames`, worktree `../Al-Mamalik-polish`, from b7d5523; merged into `codex/deploy-playtest` on the owner's word ("ادمج")).** Client only,
  patch note `2026-12-24-map-soldiers`.
  - **Built:** `season/mapSoldiers.ts` cuts the battle soldiers into one small sheet per unit and player colour. Marching
    armies, standing banners, trained soldiers walking out and the training icon use it. An own army shows its biggest
    group; everyone else's shows Sanad, so nothing leaks through the fog. `Banner.png` is the frame of `WoodTable.png` over
    parchment (`tools/art/build_sheet_frame.py`, run after `build_ui.py`), so every big sheet changed, not only the region
    card. `chipTime`, `liveChipTime` and `countdown` write units; map times count seconds in the last hour.
  - **Seen in headless Edge at 390x844 and 360x640** on local data with five injected armies: map near, zoomed and far,
    region card, training tab, armies list, More.
  - **Not checked:** a real phone, a march sent through the server, and memory with 20 players on one map.
  - **Next:** look at it on a real phone during the trial season.

- **2026-12-24 · New-player guide reordered (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج").** Worktree
  `../Al-Mamalik-guide`, from 0b1126d with 7f3baf7 (home layout) merged in. Approved by the owner; rules in `docs/decisions.md`.
  Patch note `2026-12-24-guide`. Client only, no migration.
  - **Built:** goal screen; a resource upgrade during the barracks wait; the attack explains the buff and the second confirm tap;
    Sanad's line on the defence board, and the step counts only when the defence is saved; "you can close now" with the arrival time;
    the first battle's report with points, then the second land; one-time tips (`guide/tips.ts`); «دليل اللعبة» (`guide/guideBook.ts`).
  - **Fixed:** the army tab's 18 and 12 are now 150 and 100; the guide no longer assumes a start with 3 regions.
  - **Played in headless Edge on fresh local seasons with the new-season flags:** at 390x844 the steps from barracks to the second-land
    step, the ruins, pact and book sheets; at 360x740 the goal screen, skipping, the defence board, and the pact, trap and castle
    tips. After merging 7f3baf7: barracks to the sent army, the return step, a tip and the menu at 390x844. No page errors.
  - **Checks after the merge:** client tests, typecheck, lint (warnings only) and build. Server, worker and shared code unchanged.
  - **Not checked:** real phone, a person who never played, x8 speed, a lost first battle on screen, and the scout, market and
    shield tips on screen (unit tests cover only the market one).
  - **Next:** watch someone who never played go through it, on a real phone.

- **2026-12-24 · Map buttons and five tabs (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج على طول").** Worktree `../Al-Mamalik-home`, branch
  `feat/home-layout` from 0b1126d. Client only. Rules in `docs/decisions.md`, patch note `2026-12-24-home-layout`.
  - **Built:** `season/mapHomeUi.ts` (build and world buttons, season chip, drawn in the map scene), `season/buildTour.ts` (region
    order and pager), five tabs, pinned send button on the attack sheet (`bottomBar`, with the guide's light on it), alert chip
    that names the news, advice that puts a full store first for a kingdom with soldiers, builder and army texts without a lone zero.
    The Diwan icon was painted by GPT Image through Codex in the style of the other tabs.
  - **Fixed on the way:** the dock and the buttons now clear the phone's home indicator, and get their place at the first paint.
  - **Checked:** client tests, typecheck, lint, format and build pass. Played in headless Edge at 390x844 and 360x640 on a
    copy of the allied-soldiers trial data: both buttons, both arrows, a build ordered from the button (badge 3 to 2, dock beside the
    buttons), five tabs, Diwan, season chip and its card, attack and army sheets.
  - **Not checked:** a real phone, the guide's light on the pinned send button on screen, and an incoming attack with these buttons.
  - **Next:** try it on a real phone, then quick reactions between players (proposed, not approved).

- **2026-12-23 · Battle planning for new real seasons (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج يلا").** Worktree
  `../Al-Mamalik-plan`, branch `feat/plan-seasons` from 0640659, with 891bbc4 (allied soldiers) merged in. Rules: `docs/decisions.md`.
  Patch note `2026-12-23-battle-plan`. No migration.
  - **Switch:** `seasons.config.battlePlan`, set for new real seasons (`LIVE_SEASON.battlePlan`), `--plan` in the playtest scripts.
    Running seasons keep the old board, scout and preparations; the server refuses the new orders there.
  - **Built:** the server takes the side ambush in the march's preparation slot, charges 150 gold, keeps those men out of the line and
    brings survivors home; targets and the two cues are stored; the scout reports each type in words; the board of the trial page now
    serves attack, defence and armies on the road. Bots use all of it.
  - **Fixed on the way:** the rehearsal was always refused for an army on the road; its answer was hidden while the "•••" drawer was
    open; with an ambush bought the automatic line-up no longer splits a kind of 12 below the ambush minimum.
  - **Played in headless Edge:** 360x740 (attack, scout, ambush, save, reopen, send, army on the road, battle, result), 360x640
    (warning, trap, defence), 390x844 (mountain target: no ambush offered), 430x932 (a season without the switch: unchanged). The attack
    was played again at 360x740 after the merge.
  - **Tests after the merge:** shared 515, client 1,238, server and worker 287, typecheck, lint and build clean; 80 old battles
    identical. Two 7-day bot seasons ran without violations.
  - **Simulated, both sides fully prepared, not mountain:** attacker wins 46.8% with the ambush, 44.7% with the preparations already
    live, 41.2% with none (1,569 paired battles, about ±2.5). No type is best on every ground. **The approved 40 to 43% is not met,
    neither by the ambush nor by the live preparations.** Lowering the first-strike shock to 40 or 30 made no clear difference (48.1
    and 46.0% against 48.8%, 578 battles). In even full armies the ambush came in 99.9% of battles.
  - **Open:** real phone; a saved template used with an ambush was not played on screen. Older than this work: a defender's
    rehearsal plays the defender as the attacker, so its percentage misleads; long unit lists overlap in the armies list.
  - **Next:** tune all the attacker's preparations together towards 40 to 43%; the owner released with the numbers above.

- **2026-12-23 · Allied soldiers (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج وطبّق").** Worktree
  `../Al-Mamalik-allies`, branch `feat/allied-soldiers` from 9e82e14, rebased on 0640659. Rules: `docs/decisions.md`. Patch note
  `2026-12-23-allied-soldiers`.
  - **Migration:** `20261223230000_allied_soldiers.sql` applied to the live database before the push and read back; no season was
    active and no aid row existed. Not applied to the dev project.
  - **Built:** `services/aid.ts`, `march.ts`, an allied squad in the sim, and the request, send, withdraw, warning, inbox, armies
    and result screens.
  - **Played at 390 px in the local client, before the rebase:** 90 + 30 attacked 70 + 30; request, answer, warning with the ally's
    name, battle with both allied squads, result, survivors home, withdrawal and its notice.
  - **Fixed at the merge:** the trial page's side ambush would have been counted as the ally's squad beside eight squads; and a
    divided allied squad could report 31 survivors of 30.
  - **Open, older than this work:** when a squad divides, the sim can round a half up by one man (15 shown as 16), so
    `remaining` can be one too high. Losses are right. Not changed, since it touches every battle.
  - **Tests after the rebase:** shared 506, client 1,235, server and worker 281, typecheck, lint, format and build clean. Run server
    tests alone with `--maxWorkers=6`: under load their set-ups and worker messages time out.
  - **Not checked:** a real phone, push delivery, and the loot split, refusal and defender's send-home on screen (server tests only).
    A replay does not mark which squad is the ally's.
  - **Next:** the Diwan (who is allied with whom, offer a pact from it), then the bounty.

- **2026-12-23 · Battle planning prototype (Claude), trial page only; merged into `codex/deploy-playtest` on the owner's word.** Worktree `../Al-Mamalik-plan`, branch `feat/plan-prototype` from 58ca509, rebased on 3ab45a7. Launch entry `plan-trial` (port 5297, `/?trial=1`).
  - **Built:** target groups, cues `broken` and `horse`, side ambush (`BattleKit.ambush`), scout mix (`formation/scoutMix.ts`), path arrows (`KIT_PATHS`), three tabs for orders on the board (`BoardLab`, passed only by `TrialBattle.tsx`), result lines, ambush icon (Codex). On the owner's first feedback the hidden squad also goes back to the line by dragging (or to the other side, or into a squad of its kind), not only by the button. The live board does not pass `lab`. The formation schema on this branch already accepts the two cues, so recheck that before any merge.
  - **Simulated, side ambush, 15 men, not mountain:** attacker wins 43.8% with it, 44.6% with nothing, 51.4% with war drums (760 paired battles, about ±3.5). With both sides fully prepared 38.9% (954 battles, ±3) against 44.5% with the live preparations. No type and no target group clearly beat the drums, and entering 0, 1, 2 or 4 seconds after contact made no clear difference. It is weak, not too strong. The main line was the automatic one with 15 fewer men, so a hand-made plan around it is not measured.
  - **Simulated, paths:** riders cross in two narrow side lanes on every ground, mountain included (x 100 and 300), so mountain has side arrows too, unlike the approved wording. Foot soldiers spread over the middle. How wide the defender lines up did not matter, so the arrows depend on the ground only.
  - **Checked:** shared 505, client 1,227 and worker 14 tests pass, server 247 of 248 under load (a setup time-out in `journal.test.ts`; its 9 tests pass alone), typecheck and lint clean; 80 battles without the new fields are identical to 58ca509. Played in headless Edge at 360x640, 360x740, 390x844 and 430x932. Not tried on a real phone; fun not judged.
  - **Ambush strengthened in the prototype (owner asked for a morale shock and an ambush that helps its user).** First strike costs the squad it hits 50 morale (by share of 15 men). The shock alone left swordsmen worse than no ambush (37.1% against 50.0%, 380 battles), so until that strike the squad also runs at double speed and takes 30% of arrow damage. Smallest ambush is now 12 men, not the approved 5: with 5 to 10 men it beat every other preparation (49.4 to 50.8% against 47.0%, 1,057 battles). Values in `BATTLE_KIT.ambush`.
  - **Simulated after that, both sides fully prepared, not mountain:** 15 men 45.6%, other preparations 45.8%, no preparation 41.9% (2,912 paired battles, about ±1.8). Halberdiers and sappers gain nothing on average. 12 men 47.6%, 15 men 46.9%, others 47.0% (separate 1,057). The earlier numbers above are from before this change. The owner approved this form the same day (`decisions.md`).
  - **Planning screen redesigned on the trial page (owner approved the mock-up: "ابدا اعمل الشغل").** Nothing chosen: five ready plans with icons and the start button. A chosen squad: its order as three words (when, what, on whom), one word's choices at a time with icons, and "تمام" back to the plan. Split, count, reserve and the rest sit behind "•••", shown only when they can be used. Yellow arrows on the ground show what each squad was told, with the icon of its moment and target; the enemy's usual ways are now red and appear only while a trap is dragged. The ready plan "الكمين" is called "الاستدراج" here. Files `orderBoard.ts`, `orderIcons.ts`, `buildLab` in `FormationSceneRanks.ts`; the ordinary board keeps its layout. Checked in headless Edge at 360x640, 360x740 and 430x932 (attack, defence, trap, ambush, mountain), not on a real phone. Shared 506, client 1,231 tests pass, typecheck, lint and build clean, 80 old battles identical.
  - **Checked after the rebase:** shared 506, client 1,234, server 259 and worker 14 tests pass (15 server set-ups timed out under load, all pass on a quieter run), typecheck, lint and build clean, 80 old battles identical. One ambush battle played through.
  - **Players see nothing of it:** the trial page exists only in development builds, and the server's preparations do not include the ambush. The replay sounds of the ambush use the new `ranksSound.ts`.
  - **Next:** opening it in real seasons is a separate owner decision (server support, a season switch, patch note). Mountain side arrows approved (`decisions.md`). Open: ambush type by ground, and the 40 to 43% goal, before release. No patch note, since players cannot reach it.

- **2026-12-23 · Sounds for the battle effects (owner request; branch `feat/battle-effects`, worktree `../Al-Mamalik-effects`, on ce0bad3; patch note `2026-12-23-battle-sounds`; merged into `codex/deploy-playtest` on the owner's word):**
  - **Client only:** `replayV6/ranksSound.ts` reads every sound and its moment from the log; the scene plays them through `ui/sound.ts` (new `prepare` loads a battle's sounds ahead). 18 new sounds; before, every blow and trap was the same metal hit and arrows and pots were silent. A shortest gap per sound keeps volleys and blows from piling up at any speed.
  - **Checked:** client tests, typecheck, ESLint, prettier; three battles mixed with the music: effects 2 to 4 dB above the music, at most 13 starts in one second. Judged here by measurement and spectrum only.
  - **Owner heard it and asked for quieter effects and music:** both are 4 dB lower. The loudness is now inside the two music files (`market-soft.mp3`, `battle-soft.mp3`), because iPhones ignore an audio element's volume; the map music is as loud as before elsewhere.
  - **Open:** phone speaker, a real iPhone. A long sound (wind, fire) finishes when the replay is paused. Video: `~/Downloads/Mamalik-Effects/Effects-Sound-Soft.mp4`.

- **2026-12-23 · Painted battle effects in the replay (owner request; branch `feat/battle-effects`, worktree `../Al-Mamalik-effects`, from 9e82e14; patch note `2026-12-23-battle-effects`; merged into `codex/deploy-playtest` on the owner's word):**
  - **Client only:** `replayV6/ranksFx.ts` draws arrows (team-coloured feathers, gold when aimed, blue when mirrored, some stay in the ground), Shoela's fire pots, charge, brace, breach, healing, shield wall, sandstorm and the three traps from one picture, `assets/v6/battle-fx.webp` (543 KB). The code-drawn versions in `ReplaySceneRanks.ts` and `ranksSprites.ts` are gone. Soldier art is unchanged.
  - **Also:** first two ranks are thrown back by a charge or a burst; short ground shake; no word over charge, burst, breach, trap, shield wall and victory call; "التفاف" once per squad; the large buff or trap picture sits above the field when there is room (not at 360x640).
  - **Checked:** client 1,223 tests, typecheck, ESLint, prettier. Headless Edge recordings at 390x844: all three traps on plain, plus forest, river, reduced motion, and mountain at 360x640; the three trap battles have the same events and winner as the live version. If the picture fails to load the battle plays without effects. Script time per frame about 0.8 to 1.1 ms against 0.7 to 0.8 before, on this computer.
  - **Open:** real phone (smoothness above all). Video: `~/Downloads/Mamalik-Effects/Effects-Game.mp4`.

- **2026-12-23 · Calmer notifications (owner decision, `docs/decisions.md`, GDD §13; branch `feat/calm-notifications`, worktree `../Al-Mamalik-notifications`, from 58ca509; patch note `2026-12-23-calm-push`; merged into `codex/deploy-playtest` on the owner's word):**
  - **Rules:** `packages/shared/src/config/push.ts` per kind; `apps/server/src/services/pushPlan.ts` (pure) decides send, group, hold or skip; `push.ts` drains per player. Every `enqueuePush` names its `kind`; `enqueueIdle` fires when nothing is left to build or train.
  - **Ally warning:** `warnDefensiveAllies` now runs in every season, not only daily-clash ones.
  - **Client:** المزيد ثم الإشعارات opens three choices (`season/pushView.ts`); `GET/PUT /push/level`; `sw.js` replaces a notification that has the same tag.
  - **Migration:** `20261223220000_calm_push.sql` (additive). Applied to the live database before the push and read back; no season was active. Not applied to the dev project. The 3,077 unsent rows there were suppressed by hand on 2026-12-11 (`attempts` 5) and are never sent.
  - **Checked:** server 259, shared 496, client 1,223, worker 14 tests, typecheck, ESLint (3 old warnings). Muted headless Edge at 390 and 360 with a stubbed subscription: menu row, sheet, all three choices.
  - **Open:** a real push on a real Android and iPhone (grouping by tag above all). Allies cannot send aid in current seasons: `requestAid` still needs the daily clash (`aid_requires_clash`). An ally with the game open gets no sign of the attack inside the game. "Storage almost full" from GDD §13 was never built.

- **2026-12-23 · Buffs, traps and preparations in real seasons (owner decision, `docs/decisions.md`; branch `feat/buffs-prototype`, worktree `../Al-Mamalik-buffs`, from c9531f3; patch note `2026-12-23-battle-kit`; merged into `codex/deploy-playtest` on the owner's word, on top of the private messages):**
  - **Switch:** `seasons.config.battleKit`, set by `LIVE_SEASON.battleKit` for new seasons; tests and playtests opt in (`--kit`). Without it a season keeps relics and the old traps, so that code stays.
  - **Rules:** numbers in `config/battleKit.ts`; prices and trap placement in `season/battleKit.ts`; the fight in `battle/ranks/sim.ts` (fourth argument `kit`). `kitLogFor` hides from a viewer what the other side brought and never used.
  - **Server:** `services/battleKit.ts`. The army's choice is fixed in `armies.march_kit` and paid when it leaves; a region's buff and trap are in `regions.defence_kit`; free ones from the ruins go before gold.
  - **Migration:** `20261223210000_battle_kit.sql` adds those two columns and clears the region's kit when it changes owner. Applied to the live database before the push and read back; no season was active. RLS is on without policies, so only the server reads them. Not applied to the dev project.
  - **Client:** picker in the attack sheet and behind "تجهيز" on the defence board (`ui/kitPicker.ts`, `ui/kitChoices.ts`), ruins sheet with free traps or preparations as the prize, own army says what it carries, replay pictures and effects for all ten. All four buffs are open and free to everyone (owner, same day); gifts lying in regions are an idea for later, in `docs/decisions.md`.
  - **Simulated, 400 random battles, attacker wins (about +/-3):** no kit 40.5%; victory call 47.8, sandstorm 45.3, mirror 34.0, steadfast 38.3; one buff each 38.0; both sides fully prepared 40.3 to 43.3 in three mixes.
  - **Bot seasons, 7 days, 6 hourly bots, landmarks and eras, bots picking any of the four buffs (2 seeds):** 153 and 169 battles, 0 violations; attackers won 133 of 253 against players (53%): sandstorm 65/130, victory call 68/123; against mirror 72/130, against steadfast 61/123. In equal 100-against-100 test battles the attacker wins about 40%; in a season attackers choose the target and the moment. Bots do not play ruins.
  - **Checked:** on the merged code shared 496, server 248, client 1,223 and worker 14 tests, typecheck, ESLint (3 old warnings), prettier, client build. Muted headless Edge on a local season: attack sheet, board, sending (gold 606 to 456), placing and saving a trap, and the replay at 390; ruins sheet at 360; the pickers and the board at 360 and 430 on the trial page; trial page for sandstorm, steadfast and stakes.
  - **Open:** real phone; fun with friends; the replay always draws the attacker at the bottom; one page error "Cannot read properties of undefined (reading 'id')" seen once on the trial page, source unknown, not seen again in 22 loads.

- **2026-12-23 · Private messages between players (owner request, GDD §10; branch `feat/private-messages`, worktree `../Al-Mamalik-messages`, from c9531f3; merged into `codex/deploy-playtest` on the owner's word; patch note `2026-12-23-private-messages`):**
  - **Server:** `services/messages.ts`, four routes under `/rooms/:roomId/messages`, table `private_messages` (`20261223200000_private_messages.sql`, RLS on, no policy). Applied to the live database before the push and read back; no season was active. Released as 4e5790c: CI passed, the public site serves the patch note and the live messages route answers 401 without sign-in. No message has been sent on the live site yet. Not applied to the dev project.
  - **Client:** "الرسايل" is the fourth tab of الأخبار (`season/newsTabs.ts`, shared by the four sheets), with `messagesCard.ts` and `useMessages.ts`; "رسالة خاصة" on a rival's region card; `/?chat=<kingdom>` from the push. Looks for new messages every 20 s, every 4 s in an open conversation.
  - **Panel kit:** `bottomBar`, `stickToEnd`, a `bubble` block, an input with a button beside it, even chips with a count. The bubble is in `docs/visual-language.md`, approved by the owner with the release.
  - **Fixed on the way:** a tap on a native input also pressed the game bar hidden under it (Phaser listens on the window), which opened a region card behind the sheet (`PanelCanvas.tsx`).
  - **Checked:** client 1,220, server 238, shared 484 and worker 14 tests, typecheck, ESLint (3 old warnings), prettier, client build. Local season in the Browser pane at 360x800, 390x844, 430x932 and 360x460 (keyboard-sized): list, sending by Enter and button, a reply arriving in an open conversation, older messages, the push link, the region card button and back.
  - **Open:** real phone (iPhone keyboard above all), push on a device, use by real friends.

- **2026-12-23 · Season eras: land, pacts, castle (owner-approved, `docs/decisions.md`; branch `feat/season-eras`, worktree `../Al-Mamalik-eras`, from 1a797ff; merged into `codex/deploy-playtest` on the owner's word; patch note `2026-12-23-eras`):**
  - **Rules:** `ERA_RULES` and `SEASON_ERAS_V2` in `config/eras.ts`; `planEras` fixes the opening times when a season starts and stores them in `seasons.config.eraPlan`. A season without a plan keeps the older table. On in real rooms through `LIVE_SEASON.eras`; tests and playtests opt in (`--eras`).
  - **Server (`services/eras.ts`):** `era_peace` refuses attacks on players before the war (order, preview, redirect); points for the first three neutral lands; `era_opens` events send the push and the lower half's ruin charge; alliances pay 10 in the pact era; the 09:00 journal tells the opening, the lands (war) and the alliances (castle), without a second push.
  - **Client:** `season/eraCard.ts` has the card for each opening, the plan in the season sheet and the countdown in the last 12 hours. Rival land says when the war opens instead of an attack button.
  - **Migration:** `20261223141344_season_eras.sql` (widens two checks on `score_events`) applied to the live database before the push and read back; no season was active. Not applied to the dev project.
  - **Checked:** shared 482, server 233, client 1,213 and worker 14 tests, typecheck, ESLint (3 old warnings), prettier, client build. Headless Edge on a local season: map and season sheet in the land era, countdown, opening cards, at 390x844 and two at 360x640; no page errors.
  - **Simulated, 7 days, kingdoms map, 0 violations, before / after:** 6 bots with 2-3 visits a day (5 seeds) first-to-last gap 89 / 74, battles 36 / 39; 6 bots looking in hourly (`--keen`, 4 seeds) gap 91 / 99, battles 163 / 153, day 1 battles 18 / 19, day 4 24 / 18; 5 bots hourly, no towers (2 seeds) gap 89 / 82, battles 138 / 138. The gap differences are within the spread between seeds. Hourly bots take about 8 lands on day 1; bots with 2-3 visits take almost none.
  - **Open:** real phone; fun with friends; bots sign only plain pacts, so the alliance points are not simulated; day 4 is the quietest day after the war opens for hourly bots; islands map not simulated with eras; no shareable picture of the map at an opening, only the journal text.

- **2026-12-23 · Crown branding** 04ed707 integrated into `codex/deploy-playtest` over 3d065d3 with owner approval. Merged client typecheck, 1,210 tests and build passed. See Design review. Published 1c98646 and verified Pages. Physical installed launch untested.

- **2026-12-23 · Battle planning is live for every season, running and new (`sim_version: 15`), branch `feat/battle-brain`, for `codex/deploy-playtest` on the owner's word; patch note `2026-12-23-battle-plans`; decision in `docs/decisions.md`. Supersedes "no rule here is approved for seasons" in the trial entry below:**
  - **Rules:** `BATTLE_SIM_RANKS` is now the `sim_version: 14` table plus `BATTLE_BRAIN`; players, bandits, ruins, previews and the training battle all use it. `BATTLE_SIM_RANKS_V14` stays for comparison. Stored battles play from their logs. No migration: `cue` and `pincer` are optional keys of the stored squads, templates and march command (`formation/formationRanks.ts`).
  - **Screen (`FormationEditorV6.tsx`, `FormationSceneRanks.ts`):** five plans (`formation/battlePlans.ts`, was `trialPlans.ts`) + templates + try in one row, the "when" row, the divide order, a sentence for the selected squad. A plan without its key soldiers says what it needs (`planNeeds`).
  - **Fixed, a side bias:** decimal noise and one-sided tie breaks made exact ties fall the same way for one side. The attacker won 30% of equal mirror fights of the test army under these rules; now 50% (n=2,198). Positions are rounded to a millionth (`exact` in `sim.ts`), and route and starting-place ties fall in each side's own frame. Swapping the two sides gives the same battle in 450 of 454 (was 33 of 82).
  - **Fixed, found by the server tests:** shooters with no line of their own ran from melee for ever (3 archers beat 12 axes); now they step back only behind a friend. Riders kept a detour after their way had opened (60 Barq + 40 Haddam lost to 100 archers in 8 of 24 battles, now 0).
  - **Refitted:** third Ruin's guardians (28 Sanad, 20 Haddam, 10 Barq, 36 Shoela, 6 Balsam): of 40 battles anvil wins 31, free 4. Every Ruin is winnable with one of the five plans and lost with another. Training enemy 26 soldiers instead of 30.
  - **Simulated on the final rules, random armies:** plans 44-49% (n=523 each); waves is the weakest at 44%, and 35% against charge-heavy armies in this set (42% in the set before the last two fixes, n=67), so it is still the weak plan; the variants tried were not better. Movement: 12.1% of 2,340 battles have a squad that shuffles, spins or idles (11.8% before). 833 random battles keep the TLA+ rules; the model does not cover the parts changed, so TLC was not rerun.
  - **Bots (`season/botsV6.ts`):** attack and defend with plans by personality. Three 7-day seasons of 6 bots (one with landmarks): 112 march battles, all `v15`, 0 rule violations.
  - **Seen:** editor at 390x844 (defence) and 360x740 (attack, mountain) in headless Edge, no console errors, stubbed API.
  - **Open:** real phone; fun with real friends; more soldier types. `AGENTS.md`/`CLAUDE.md` still say `sim_version: 13`.

- **2026-12-23 · Battle planning trial (`sim_version: 15`), branch `feat/battle-brain`, worktree `../Al-Mamalik-brain`; merged into `codex/deploy-playtest` on the owner's word; no patch note, because players cannot reach it: `?trial=1` opens only in a development build and seasons still fight `sim_version: 14`:**
  - **Why:** the owner asked for battles that show the player's plan. Measured on the live rules: a melee squad stands idle for about 4 s or more in 21-23% of battles; heavy axes behind their own shields first strike at about 29 s.
  - **Trial rules (`config/battleBrain.ts`, `battle/ranks/route.ts`, brain part of `sim.ts`):** behaviour by role; squads find a way round friends; blocked axes of 16+ divide in two; each squad can wait for a cue (contact, 4 s later, enemy near, own line shaken) or be told to divide. Live battles do not use any of it.
  - **Trial screen (`?trial=1`):** "when" row, divide order, five plans (`formation/trialPlans.ts`), one-sentence plan strip; replay shows waiting, moving off, dividing, direction and up to two slow moments; the result says what each planned squad did.
  - **Simulated:** same 145 random armies under five plans: plan choice moved the win rate by half or more (4 seeds each) in 50%; averages 48-50%, ambush 58%. **Ambush tuned the same day on the owner's word:** its deep `shield_wall` layout together with the timed strike caused it (54.6%, n=747; either alone 50-51%), so it now uses the `balanced` layout. All five plans on fresh armies (n=959): 47.7-51.3%, ambush 50.6%. The 50% plan-choice figure is from before this change. Idle squads 13.5% with the brain against 20.8%. The brain alone adds no measurable win rate. Cavalry riding in again was switched off (no gain). About 8% of cued squads never strike.
  - **TLA+ (owner asked), `specs/tla/BattleBrain.tla`:** one squad and its half against a free enemy: cues, dividing, rout, rally, flight, men count, result card. Run in `specs/tla`: `sh run.sh BrainQuick.cfg BattleBrain` (1.5 minutes) or `Brain.cfg` (50 minutes).
    - **Result:** `Brain.cfg` finished with no error (150,787,560 distinct states; TLC puts the chance of a missed state at 2-3%). `BrainQuick.cfg` (5.5 million, other fingerprint) and `BrainEnds.cfg` (every battle ends) also pass; two seeded mistakes are caught.
    - **Found and fixed:** the result card said "waited to the end" of a squad that was killed and "killed" of one that broke and ran; the waiting ring stayed on a routing squad. Both only in the trial.
    - **Against the simulator:** 820 random battles keep the rules; a smaller set is a permanent test in `brain.test.ts`.
    - **Not covered:** movement and routes on the field, balance, rounding; ticks are scaled down (4 instead of 450).
  - **Movement check (owner asked, 2026-12-23):** same 1,200 random battles before and after, share of battles with at least one squad that: stands inside another 22.3% -> 0; spins on the spot 14.2% -> 3.7%; shuffles back and forth 16.3% -> 7.8%; idles with an open way 7.0% -> 2.1%; any of them 44.2% -> 11.8%. No squad left the field.
    - **Changed (trial rules only, `sim.ts`, `route.ts`, `commit` in `battleBrain.ts`):** a squad divides only where both halves fit, else it tries again; a way round is straightened and kept until its enemy is gone; a blocked squad does not step back on its own step; shooters look for a way round too, and hold for a moment after giving ground; healers do not turn to each patient; halberdiers set spears only against riders heading at them.
    - **Checked:** live rules identical in 80/80 battles. All five plans on new armies (n=264 each, about +/-6 points): 47.3-51.1%; waves against charge-heavy armies 32%, still weak. TLA+ model updated for "no room to divide": `BrainQuick`, `BrainEnds` pass and the seeded mistakes are caught; the 50-minute `Brain.cfg` was not rerun. 1,132 random battles keep the rules. Permanent tests: `movement.test.ts`.
    - **Seen, not changed:** a survivor squad of one nearly dead soldier can be reported with health 0 because of rounding, about 0.3% of battles, in the live rules too.
  - **Open:** fun with real people; real phone; server storage of cues, bots using plans, more soldier types. No rule here is approved for seasons.
  - **Run:** `pnpm --filter @mamalik/client exec vite --port 5294` in the worktree, then `/?trial=1`.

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

- **2026-12-28 · Next season V2 review, `BAL-02` framework & `MAP-01` clean Phaser previews** on `codex/crown-branding` at `04ed707`, uncommitted.
  Reviewed all 10 non-map items in [الممالك Version 2](../al-mamalik-version-2.md) against live `codex/deploy-playtest`
  (`762ab4b`) code and the 153-battle audit. Hesham approved the `BAL-02` passive character-skills framework
  (4 passive skills per character in the kingdom upgrade screen, pick 2 season-long with 1 respec, unlocked
  across 2 era-paced upgrade levels, painted `VFX` on trigger, Sanad prototype + simulation first); recorded
  in `al-mamalik-version-2.md`, `decisions.md`, and `GDD.md` §7. Audited Codex's 93/115 four-island preview
  (found disconnected roads, missing `walls`, far-zoom label overlaps, 28 spider bridges, and 11-player hardcoding)
  and rendered 3 clean scalable Phaser `SeasonMapScene` candidates (`two73`, `two95`, `ring93`, headless Edge
  390×730 wide/close + full) with real painted mountain ridges and 0 road/bridge geometry errors (`two73`: 73
  regions, 8 bridges, 5 roads to castle, minRadius 35; `two95`: 95 regions, 8 bridges, 6 roads to castle,
  minRadius 26; `ring93`: 93 regions, 0 bridges, 6 roads to castle, 8/11 tower-block stability, minRadius 83).
  Awaiting Hesham's map shape/size choice before building the real generator and `MAP-02` server reservations.
  No game code, live writes, or patch note.

- **2026-12-28 · Next season only** on `codex/crown-branding` at `04ed707`, uncommitted. Recorded Hesham's
  three-region floor after Sanad's two conquests in GDD and decisions. Read-only SQL adjacency audit below.
  Read [الممالك Version 2](../al-mamalik-version-2.md) before next-season work. Hesham approved 71 regions for
  11 players, two reserved conquests per capital and UX-01. Hesham wants more space before contact.
  MAP-01 four-island Phaser previews for 93 and 115 ready below. Await size and layout selection.
  MAP-02 server reservations remain pending.
  Keep technical handoffs here. No game changes, live writes or patch note.

- **2026-12-28 · Live war analysis** on `codex/crown-branding` at `04ed707`, uncommitted. Read-only Supabase
  counts verified against the player and pair totals below. Follow-up replay audit used deployed code at
  `762ab4b` (all 153 logs are sim_version 15). Edge checked the external war153.html report across 153
  selections at 390px and the 75 equal-size filter. No production writes, game changes or patch note.
  Next check after day four closes is whether the fighting spreads beyond the same four players.
  Shield comparison and repeat-wave test await owner approval. See Design review for the 153-fight audit.

- **2026-12-27 · Armies sheet & `kitRow` text overlap fix** — merged into `codex/deploy-playtest` (`762ab4b`, fast-forward from `ac58f82`) and pushed to `origin` on the owner's word ("ادمج وارفع").
  - **Root causes fixed:** `myArmiesCard.ts` put the full 7-unit `unitsLine` in moving-army row titles (causing 3-line wrapping), and `kitRow` placed `title`/`subtitle` at fixed Y offsets inside a fixed `h` without growing the nine-patch or reporting expanded height to `PanelScene`.
  - **Changed:** `apps/client/src/ui/kit/text.ts` (`measureTextWidth`), `apps/client/src/ui/kit/parts.ts` (`kitRow` dynamic value reserve, vertical stacking with `ROW_PAD_Y = 11` / `ROW_SUB_GAP = 3`, auto-growing nine-patch + hit rect, `patchKitRow` rebuild fallback on height/value growth), `apps/client/src/ui/panel/PanelScene.ts` (`return row.height || rowH`), `apps/client/src/season/myArmiesCard.ts` (moving armies show `action + target (N جندي)` in `title` and `shortUnits` in `subtitle`, with non-breaking spaces to avoid orphan wraps), `apps/client/src/updates/patchNotes.ts` (`2026-12-27-armies-sheet-layout`), plus tests in `text.test.ts` and `bottomNav.test.ts`.
  - **Verified:** `@mamalik/client` 89 test files / 1,320 tests pass, `pnpm typecheck`, `eslint` + `prettier --check` on touched files, and `vite build` clean; visual QA in headless Edge via CDP at 360x740, 390x844, 430x932, and a 3-line stress-test row at 360x740 confirmed zero text overlap or border clipping.
  - **Unverified / open:** physical phone with loaded Google Fonts `Cairo` (sandboxed headless Edge fell back to system Arabic font) and live deploy check after CI/hosting completes.

- **2026-12-27 · Repeat attacks during absence** on `codex/crown-branding` 04ed707, review only, uncommitted.
  See Design review for training, queued waves and a spacing test. Prioritize absence fairness alongside
  planning UX. Next decision is scope of repeat protection. No production write, game change or patch note.

- **2026-12-27 · Battle planning UX priority** on `codex/crown-branding` 04ed707, review only, uncommitted.
  See Design review for the hidden trap entry and preview saving pending defence changes on aa41cb5.
  Next decision is approval for a focused planning flow and safe preview. No game change or patch note.

- **2026-12-27 · Trial war review** on `codex/crown-branding` 04ed707, uncommitted. Read-only Supabase
  season f373e839 through 01:15 Cairo and local replay experiments on aa41cb5 below. No gameplay change
  or patch note. Next, check whether players understood routing and the two different defences at بر العقيق.

- **2026-12-26 · C season review** on `codex/crown-branding` 04ed707, uncommitted. Hesham asked to check
  five wins per day against the whole season. See Design review for map capacity and a proposed shared
  crossing. Next, test sparse and full rooms on paper before approving any gameplay. No patch note or code.

- **2026-12-26 · C PvP research only** on `codex/crown-branding` 04ed707, uncommitted. Before choosing a
  format, Hesham wants precedents and failure cases, especially an absent opponent. See Design review for
  evidence and a neutral crossing test. Open question is how live play fits mutable defences at arrival.
  No gameplay change, approval, patch note or new gameplay tests.

- **2026-12-26 · Thread scope C** (Hesham) explores a mini-RTS where live matches drive the shared map.
  Keep the B discussion independent. Concept review on `codex/crown-branding` 04ed707, uncommitted.
  See Design review for the convoy proposal and 24 existing scorpion tests. Next decision is whether to
  prototype two linked encounters outside the season. No implementation, rule change or patch note.

- **2026-12-26 · Thread scope B** (Hesham): explore async kingdom strategy with short live PvE here.
  RTS-first C is a separate discussion. Review only on `codex/crown-branding` 04ed707, uncommitted.
  Next decision: test whether a live lesson transfers to an independent map choice. No rule change or patch note.

- **2026-12-26 · Complexity and felt impact, review only** on `codex/crown-branding` 04ed707, uncommitted.
  Owner reports supersede the expedition as the next review priority. See Design review for aa41cb5 matched fights.
  No game or patch note change. Next decision: test one visible army choice and compare planned vs live control.

- **2026-12-26 · Day-three surplus (owner and friends), review only** on `codex/crown-branding` 04ed707, uncommitted.
  Prioritize meaningful spending and play after upgrades, ahead of further comeback changes. Verified upgrade totals and
  a capital-only example against aa41cb5 below. No game change or patch note. Next decision: try a two-stage expedition.

- **2026-12-26 · Neon's ideas for short visits, review only** on `codex/crown-branding` at 04ed707, uncommitted.
  Compared the 25 Dec trial snapshot below with `git show aa41cb5:<path>` on the local deploy ref (see Design review).
  No gameplay change or patch note. Next, if Hesham approves, test a friend’s training defence with the group.

- **2026-12-25 · Day-2 slump in the trial season (Claude), findings only.** Read from the live database at 15:08 Cairo, about 26 h after
  the start and 6 h after the war opened, and from `origin/codex/deploy-playtest` 23eb61f. Nothing changed in the game.
  - **Observed:** 31 of 35 ordinary neutral lands and both towers are taken; two kingdoms hold 23 of the 44 owned lands; 6 of 11 have
    only a capital. Of those, two never opened the season, one left on day 1, three first built on day 2 (09:46, 09:59, 14:37). The first
    of them found all its neighbouring lands taken. The five that expanded have pacts in 6 of their 10 pairs. Two battles between
    players so far, both against a one-land kingdom. Nobody has more than 10 points.
  - **Observed in code:** the help for the last three (GDD §11, `CATCH_UP`) is not used anywhere in server, worker or client.
  - **Proposed, not approved:** help for trailing active kingdoms, the castle earlier in this season; for the next season reserved
    home lands, land opening in waves, one contested land a day, no points for a plain non-aggression pact.
  - **Not checked:** what the players themselves say, and no simulation of any proposal.

- **2026-12-24 · Battle guide posters and video, delivered locally (Claude)** in `../Mamalik-BattleGuide/`: eight 1080x1920 posters
  (`posters/`) and a 2:01 explainer (`Mamalik-Battle-Guide{,-WhatsApp}.mp4`). Rules and numbers read from 386115a. Art by Codex, voice by
  Gemini 3.8 TTS. All 15 lines are narrated; `finish.sh` there rebuilds the video. No game change, patch note or commit. Not posted, not checked on a phone.

- **2026-12-24 · Land capture and battle ending (Claude).** The owner approved the look from the video. Finished on
  `study/land-and-ending` (worktree `../Al-Mamalik-moments`), commit 955bdcf, merged into `codex/deploy-playtest` on the owner's word
  ("ادمج وارفع"), during the trial season; its handoff and decision are on that branch. Launch entries `moments-api`, `moments-client`.

- **2026-12-24 · New-player guide review (Claude).** The owner then approved it: built on `feat/guide-refresh` (worktree
  `../Al-Mamalik-guide`), not merged; its handoff is on that branch. The review, at 0b1126d: Played as a new player at 390x844 in headless Edge on a fresh local season
  with the new-season flags (launch entries `guide-trial-api` / `guide-trial-client`), one run, up to the first won land.
  - **Observed:** all five map steps can be finished in one short visit and the guide says goodbye before the first army arrives (1 h 28 min
    away). It never mentions points, the season's length, eras, the 3-point land race, resources or the second free builder.
    The pact step lights a 12-hour pact on day one, which ends before the war opens. The attack step passes over the buff and
    the paid preparation, and the second "confirm" tap for sending everyone is not explained. Sanad is absent on the defence
    board, and opening and closing it completes the step. After the first win only the "idle workers" pill remains.
  - **Bugs seen:** the army tab says "٢٥ من ١٨ جندي، ١٢ بيقاتلوا" (hard-coded in `trainCard.ts` 1209-1214, real limits 150 and 100);
    `attackedAlready` still assumes a start with 3 regions, seasons on the kingdoms map start with 1 (read in code).
  - **Proposed, needs the owner's approval:** first visit in a new order with the goal and resources, a return step after the
    first win, one-time tips when a system first matters, and a guide page. This would bring forward parts 3 and 4, which the
    2026-12-21 decision left until someone who never played has tried parts 1 and 2.
  - **Not checked:** real phone, an actual new player, the war and castle days, x8 speed.

- **2026-12-24 · Mobile UX and button layout review (Claude).** The owner then approved a revised layout: built in
  `../Al-Mamalik-home`, branch `feat/home-layout`, merged into `codex/deploy-playtest` as 7f3baf7 and live; its handoff is on that branch. The review: Season map played at
  390x844 and 360x640 in headless Edge on a copy of the allied-soldiers trial data (891bbc4). No game change or patch note.
  - **Observed:** the lone alert chip reads "وفيه ١ كمان" with nothing before it (`inboxStack`, only battles count as shown) and
    stays over open sheets; the send button of the attack sheet is below the first screen, no `bottomBar`; the first advisor step
    says "ابني ثكنة" to a kingdom with 112 soldiers while four stores are full; the first nav tab changes its name and is a zoom
    toggle; Diwan sits in both News and More; rank and time left are only in More; the zero in "٠ من ٢" reads as a dot.
  - **Proposed:** fixed five tabs with Diwan, up to three context buttons at the lower right, world toggle at the lower left, rank
    and time chip, pinned send button. This reopens the 2026-12-05 four-tab decision and the player feedback that moved the
    season line to the menu, so it needs the owner's approval.
  - **Not checked:** real phone, a live season with marching armies, formation and replay screens.

- **2026-12-23 · Promo delivered locally** in `../Mamalik-Promo23/Al-Mamalik-Dec23.mp4` from deployment notes through 0b1126d. Local trial footage and illustrative allied troops. No game changes or patch note on `codex/crown-branding` 04ed707. Not posted or tested on a physical phone.

- **2026-12-23 · Allied soldiers (Claude), merged into `codex/deploy-playtest` on the owner's word ("ادمج وطبّق").** Worktree
  `../Al-Mamalik-allies`, branch `feat/allied-soldiers` from 9e82e14, rebased on 0640659. Rules: `docs/decisions.md`. Patch note
  `2026-12-23-allied-soldiers`.
  - **Migration:** `20261223230000_allied_soldiers.sql` applied to the live database before the push and read back; no season was
    active and no aid row existed. Not applied to the dev project.
  - **Live, checked after the push (891bbc4):** CI green, the site carries the patch note, `/health` is ok and the server answers the new
    withdraw route and no longer the old preview route. No battle with allied soldiers was played on the live version.
  - **Built:** `services/aid.ts`, `march.ts`, an allied squad in the sim, and the request, send, withdraw, warning, inbox, armies
    and result screens.
  - **Played at 390 px in the local client, before the rebase:** 90 + 30 attacked 70 + 30; request, answer, warning with the ally's
    name, battle with both allied squads, result, survivors home, withdrawal and its notice.
  - **Fixed at the merge:** the trial page's side ambush would have been counted as the ally's squad beside eight squads; and a
    divided allied squad could report 31 survivors of 30.
  - **Open, older than this work:** when a squad divides, the sim can round a half up by one man (15 shown as 16), so
    `remaining` can be one too high. Losses are right. Not changed, since it touches every battle.
  - **Tests after the rebase:** shared 506, client 1,235, server and worker 281, typecheck, lint, format and build clean. Run server
    tests alone with `--maxWorkers=6`: under load their set-ups and worker messages time out.
  - **Not checked:** a real phone, push delivery, and the loot split, refusal and defender's send-home on screen (server tests only).
    A replay does not mark which squad is the ally's.
  - **Next:** the Diwan (who is allied with whom, offer a pact from it), then the bounty.

- **2026-12-23 · Politics review (Claude), findings only.** Read from `origin/codex/deploy-playtest` 9e82e14 and counts from the
  live database. Allied aid, paid protection and campaigns cannot be used in live seasons. Details in Design review.
  Hesham then approved allied soldiers on both sides, bounties and the public Diwan, and rejected the points pot
  (`docs/decisions.md`, GDD §10). He put allied soldiers on top of
  the 100 limit and rejected the other alliance ideas too. He then approved the detailed rules of allied
  soldiers and asked for the build (entry above).

- **2026-12-23 · Haddam + Watar combo, simulated, promising, not approved (Claude).** Same scratch copy of 58ca509, no game
  change. Rule tried: for the 8 s after Haddam breaks a Sanad squad's wall, Watar aims at that squad first, his arrows hit
  it 4 times as hard and lose the ×0.6 cut for shooting into a melee (6.7 times today's hit there). With the rule off the
  copy matched the original in 160 of 160 battles.
  - **Simulated, 800 battles per version (10 by 10 armies, 4 grounds):** attacker wins 26.8% to 33.0% (gain 4.0 to 8.5).
    Aiming alone gives 27.5%, so the gain comes from the arrows. A 2.2 version gives 30.6%. Watar hits the broken squad
    in 89% of battles, and it lasts 4.8 s (median).
  - **Simulated, 60 varied armies, 1,740 battles per version:** armies with both go 58.6% to 59.5%, armies with 30 or more
    Sanad 53.2% to 52.0%. Warning: armies with both in the top ten go from 4 to 7, and the pair was already strong.
  - Watar saving arrows until the wall breaks: 35.0%, but it costs armies with neither soldier 2.5 points. Not advised first.
  - **Open:** buffs, traps, forts and unit levels were not in these battles, and no replay was watched. Needs the owner's
    approval before any build. No patch note or commit.

- **2026-12-23 · Shoela + Barq combo, simulated and not recommended (Claude).** Experiment in a scratch copy of 58ca509
  (`sim_version: 15`), nothing in the game changed. Rule tried: Shoela's fire opens Sakhr's spears for a few seconds so
  Barq can ride past or charge. With the rule off the copy matched the original in 160 of 160 battles.
  - **Simulated:** 10 attacking by 10 defending armies on 4 grounds, 2 seeds each. Best simple version (opens on the first
    volley, 5 s): attacker wins 64.9% to 66.1%, and Barq hits the opened squad in 4% of battles. With a cue made for it
    ("go when the spears open") he hits in 19%, but the army wins 58.8%, less than riding at once.
  - **Why:** Shoela beats Sakhr alone. The opened squad is dead or fleeing 2.4 s later (median), before Barq arrives.
  - **Lesson for other combos (hypothesis):** the setter must not kill the target, and the finisher must already be in reach.
  - The oil and Shoela combo belongs to another agent and was not touched. No patch note or commit.

- **2026-12-23 · Painted battle effects, study only (Claude)** in `~/Downloads/Mamalik-Effects/Effects.mp4`, live battle against the same battle with painted effects. Owner has not judged it yet. No game edits, patch note or commit.
  - **Direction (owner):** set aside all soldier walk studies, Codex's and Claude's, as too fine a detail for small, crowded soldiers. Look at battle effects, each character's skill and the traps on the live soldiers instead. The study files are kept.
  - **Observed in the live replay (58ca509):** charges, breaches, shield walls and bursting pots reach the player mostly as a coloured ring and a word; fire is a soft gradient, blows are small crosses, the sand pit is concentric lines and the stakes are sticks, against a painted arena and painted soldiers.
  - **What was tried:** one 4x4 sheet painted by GPT Image through Codex (`art/sheet.png`, prompt beside it), placed by `fx.cjs` from the recorded log only, so the battle is identical. Dust, stones, a knock-back and a light camera kick on charges; painted fire, explosions with a scorch mark, shield shards, whirlpool pit, stakes, sand gusts and healing. Six kinds of word pill are dropped where the picture says it, and flanking is named once per squad. `cap.cjs` patches the served scene in a test browser on port 5296; `film.cjs` renders.
  - **Checked:** three whole battles (each trap once, plain ground) with the same events and result in both versions; at most 87 effect images at once. Reviewed as stills, not in playback.
  - **Open:** phone speed, reduced motion, other terrains, sound. The spear block and aimed volley only reuse the hit flash, and mirror shield, steadfast and the horn keep their old look. The large trap picture still covers the trap as it springs.
  - **Next, if the owner approves:** traps and impacts first, then one signature look per character, then sound.

- **2026-12-23 · Haddam walk V2 (Claude, after Codex's critique)** in `~/Downloads/Haddam-2D-Keys/WalkClaude/V2/Walk.mp4`, current walk against new. Owner has not judged it. Local study, no game edits, patch note or commit.
  - **Changed from the first WalkClaude study:** step follows the measured 45° march, both contacts are equal (97 px and 97 px, were 76 and 111), knees bend, the axe moves as one piece.
  - **Measured in the engine, same logs as before:** foot slide with frames chosen by distance is 8% of body travel at 6 against 6 and 10% at 24 against 24 (were 21% and 23%); chosen by time it is 36% and 38%. The current art's slide is still unmeasured.
  - **Open:** a loop takes about 505 ms at the median march speed, against 720 ms today. The far foot is hidden in two or three front frames. The new art reads darker than the live one in the crowd, and the rear headband is weaker. North and south views, the strike and a real phone were not tested.
  - **WalkPaint review:** both GPT Image poses keep the face, armour and axe consistent, but barely differ from the assembled frames at 64 px and are darker. Next, only if the owner approves the motion: Codex paints Contact, Down, Passing and Up over V2 poses in lighter colours. Codex has not been sent V2 yet.

- **2026-12-23 · Haddam WalkPaint** on `codex/crown-branding` 04ed707. Two external GPT Image front poses only in `~/Downloads/Haddam-2D-Keys/WalkPaint/`. Review Compare.png and Compare-64.png with Claude and Hesham before further drawing. No game changes, patch note or commit.

- **2026-12-23 · Battle planning discussion (Claude), design only.** Owner approved the target order with three groups, the scout report with army mix but no layout, two new cues, the side ambush and path arrows for traps (`docs/decisions.md`), none built. He wants the ideas solid before any prototype. He dropped the record of past battles. Not approved: changes to the rehearsal. Parked: combos such as buried oil and Shoela. Base any work on `codex/deploy-playtest` 58ca509 (`sim_version: 15`, battle kit), not this older checkout. Prototype started the same day, below. No game change, patch note or commit from the discussion.
- **2026-12-23 · Battle planning prototype (Claude), trial page only; merged into `codex/deploy-playtest` on the owner's word.** Worktree `../Al-Mamalik-plan`, branch `feat/plan-prototype` from 58ca509, rebased on 3ab45a7. Launch entry `plan-trial` (port 5297, `/?trial=1`).
  - **Built:** target groups, cues `broken` and `horse`, side ambush (`BattleKit.ambush`), scout mix (`formation/scoutMix.ts`), path arrows (`KIT_PATHS`), three tabs for orders on the board (`BoardLab`, passed only by `TrialBattle.tsx`), result lines, ambush icon (Codex). On the owner's first feedback the hidden squad also goes back to the line by dragging (or to the other side, or into a squad of its kind), not only by the button. The live board does not pass `lab`. The formation schema on this branch already accepts the two cues, so recheck that before any merge.
  - **Simulated, side ambush, 15 men, not mountain:** attacker wins 43.8% with it, 44.6% with nothing, 51.4% with war drums (760 paired battles, about ±3.5). With both sides fully prepared 38.9% (954 battles, ±3) against 44.5% with the live preparations. No type and no target group clearly beat the drums, and entering 0, 1, 2 or 4 seconds after contact made no clear difference. It is weak, not too strong. The main line was the automatic one with 15 fewer men, so a hand-made plan around it is not measured.
  - **Simulated, paths:** riders cross in two narrow side lanes on every ground, mountain included (x 100 and 300), so mountain has side arrows too, unlike the approved wording. Foot soldiers spread over the middle. How wide the defender lines up did not matter, so the arrows depend on the ground only.
  - **Checked:** shared 505, client 1,227 and worker 14 tests pass, server 247 of 248 under load (a setup time-out in `journal.test.ts`; its 9 tests pass alone), typecheck and lint clean; 80 battles without the new fields are identical to 58ca509. Played in headless Edge at 360x640, 360x740, 390x844 and 430x932. Not tried on a real phone; fun not judged.
  - **Ambush strengthened in the prototype (owner asked for a morale shock and an ambush that helps its user).** First strike costs the squad it hits 50 morale (by share of 15 men). The shock alone left swordsmen worse than no ambush (37.1% against 50.0%, 380 battles), so until that strike the squad also runs at double speed and takes 30% of arrow damage. Smallest ambush is now 12 men, not the approved 5: with 5 to 10 men it beat every other preparation (49.4 to 50.8% against 47.0%, 1,057 battles). Values in `BATTLE_KIT.ambush`.
  - **Simulated after that, both sides fully prepared, not mountain:** 15 men 45.6%, other preparations 45.8%, no preparation 41.9% (2,912 paired battles, about ±1.8). Halberdiers and sappers gain nothing on average. 12 men 47.6%, 15 men 46.9%, others 47.0% (separate 1,057). The earlier numbers above are from before this change. The owner approved this form the same day (`decisions.md`).
  - **Planning screen redesigned on the trial page (owner approved the mock-up: "ابدا اعمل الشغل").** Nothing chosen: five ready plans with icons and the start button. A chosen squad: its order as three words (when, what, on whom), one word's choices at a time with icons, and "تمام" back to the plan. Split, count, reserve and the rest sit behind "•••", shown only when they can be used. Yellow arrows on the ground show what each squad was told, with the icon of its moment and target; the enemy's usual ways are now red and appear only while a trap is dragged. The ready plan "الكمين" is called "الاستدراج" here. Files `orderBoard.ts`, `orderIcons.ts`, `buildLab` in `FormationSceneRanks.ts`; the ordinary board keeps its layout. Checked in headless Edge at 360x640, 360x740 and 430x932 (attack, defence, trap, ambush, mountain), not on a real phone. Shared 506, client 1,231 tests pass, typecheck, lint and build clean, 80 old battles identical.
  - **Checked after the rebase:** shared 506, client 1,234, server 259 and worker 14 tests pass (15 server set-ups timed out under load, all pass on a quieter run), typecheck, lint and build clean, 80 old battles identical. One ambush battle played through.
  - **Players see nothing of it:** the trial page exists only in development builds, and the server's preparations do not include the ambush. The replay sounds of the ambush use the new `ranksSound.ts`.
  - **Next:** opening it in real seasons is a separate owner decision (server support, a season switch, patch note). Mountain side arrows approved (`decisions.md`). Open: ambush type by ground, and the 40 to 43% goal, before release. No patch note, since players cannot reach it.

- **2026-12-23 · Haddam diagonal walk, corrected study (Claude, while Codex is at its usage limit until 21:36)** in `~/Downloads/Haddam-2D-Keys/WalkClaude/Walk.mp4`, current walk against new. Owner has not judged it yet. Local study, no game edits, patch note or commit.
  - **Why:** the guide in `WalkStudy/study.cjs`, and the painted `front.png`/`rear.png` made from it, limp: the feet are 34 px apart at one contact and 142 px at the other, because the stance is wider than the step.
  - **What:** `walk.cjs` builds 12 frames per view from the painted legs of those sheets and the painted master `src.png`, with shoulders, axe, ponytail and headband moving by warp. It is a motion reference with painted pieces, not 24 new full drawings. `atlas.cjs` puts them in the live sheet layout; `capture.cjs`, `slip.cjs` and `film.cjs` replay, measure and film.
  - **Measured in the engine (port 5296, `Al-Mamalik-buffs`, `sim_version` 15, same log in every version):** soldiers travel about 17.7 field units per 720 ms walk loop, more than one drawn stride. While a foot is down it slides 43% of the body's travel with frames chosen by time and 21% with frames chosen by distance walked (6 against 6; 45% and 23% at 24 against 24). The current art's slide was not measured.
  - **Open:** choosing walk frames by distance would be a change in `ReplaySceneRanks.ts` and needs the owner's approval. From behind the ponytail covers part of the team headband. The far foot is mostly hidden in two front frames. North and south views, the strike and a real phone were not tested.
  - **Next:** if the owner likes the motion, Codex paints full frames over `WalkClaude/Frames.png` poses, front view first.

- **2026-12-23 · Critical review workflow** added to AGENTS.md, CLAUDE.md, decisions and the local mamalik-character-animation skill. Next walk study should block alternating steps against the ground before painting. No new walk or game edits, patch note or commit. Branch `codex/crown-branding` 04ed707.

- **2026-12-23 · Haddam diagonal walk and strike** in `~/Downloads/Haddam-2D-Keys/Diagonal/Battle.mp4`. Owner rejected the walk, specifically the leg poses. Oversized soles face the camera in `extra.png`, used by `atlas.cjs` in both walk directions. Revisit step length and boot proportions before another preview. Diagonal strike feedback pending. Two local Phaser comparisons, no integration. `codex/crown-branding` 04ed707, no game edits, patch note or commit.

- **2026-12-23 · Haddam eight drawings** — owner rated the side strike in `~/Downloads/Haddam-2D-Keys/Eight/Compare.mp4` best so far. Use it as the comparison reference for future studies. Integration remains undecided. Owner preferred the live animation to the articulated `Strike/Haddam-2D.mp4` and rejected Blender for likeness, hands and strike. Local study on `codex/crown-branding` 04ed707. No game edits, patch note or commit.

- **2026-12-23 · 20s invitation** is the latest promo in `~/Downloads/Mamalik-Promo-23/trailer/Mamalik-20s{,-WhatsApp}.mp4`. Direct invitation and replay focus per owner. Ready for phone review, unpublished. Checkout `codex/crown-branding` 04ed707. No game change, patch note or commit.

- **2026-12-23 · Last Night promo** in `~/Downloads/Mamalik-Promo-23/trailer/Mamalik-Last-Night{,-WhatsApp}.mp4`. New 46s story edit ready for phone review. Unpublished, previous versions preserved. Checkout `codex/crown-branding` 04ed707. No gameplay change, patch note or commit for the promo.

- **2026-12-23 · Friends promo** Gemini edit in `~/Downloads/Mamalik-Promo-23/trailer/Mamalik-Gemini{,-WhatsApp}.mp4` ready for phone review. Original and Hype exports preserved. Checkout `codex/crown-branding` 04ed707. Unpublished. No game change, patch note or commit for this edit.

- **2026-12-23 · Crown branding deployed** — 04ed707 merged over 3d065d3 as 1c98646 on `codex/deploy-playtest`. Patch note formatting and verification record followed in 1a797ff. Full `pnpm format:check` passed, Pages succeeded again and public files matched. This checkout remains on `codex/crown-branding` with unrelated work. See Design review. Physical installed launch still untested.

- **2026-12-23 · Battle motion review** on `codex/deploy-playtest` e4857eb. Updated comparison at `http://127.0.0.1:5317/` via `node serve.cjs` in `~/Downloads/Mamalik-motion-23`. Combined direction confirmed below. Next review a river crossing scenario against current squad behavior before choosing prototype scope. No game change or patch note.

- **2026-12-23 · إعادة الشرح** from `codex/replay-guide`, approved for `codex/deploy-playtest` by the owner. The season’s المزيد menu and room lobby now offer Sanad’s introduction beside audio settings. Accepting restarts local training and map guidance against the current kingdom, even beyond three regions. Declining a replay preserves guide memory. See `apps/client/src/guide/{guidePanels,guideState}.ts`, `season/SeasonMapScreen.tsx`, `screens/Rooms.tsx`, patch note `2026-12-23-replay-guide`. Client typecheck and 1,206 tests passed. ESLint reported three existing hook warnings. Observed on Edge 390×844 (local bot1) that skipping returned to the map and starting opened training, then Sanad highlighted the barracks step after skipping combat. Lobby, expanded kingdom and physical phone untested. Pushed e4857eb to `codex/deploy-playtest`. Verified the public Pages root served `index-DaGdvA5m.js` (HTTP 200) with the new patch ID and row subtitle. Next check the phone flow.

- **2026-12-23 · Readable text in input fields (reported by the owner; pushed to `codex/deploy-playtest` on his word; patch note `2026-12-23-input-colors`):** typed text was dark ink on the dark `paper2` plate. `.native-input` in `apps/client/src/styles.css` (all fields: room name, code, email, player name, army and formation names) is now cream with a gold caret, and browser autofill gets the same colours. Verified by typing in the create-room screen at 390x844. Open: autofill and a real phone not tried.

- **2026-12-23 · Game files downloaded once and kept on the device (merged into `codex/deploy-playtest` on the owner's word; patch note `2026-12-23-download-once`):**
  - **Why:** the host answers every asset with `max-age=0`, so each start asked for every picture again.
  - **How:** `gameFilesPlugin.ts` writes `game-files.json` (485 files, 14.7 MB, size and hash) at build; `src/gameFiles.ts` stores missing or changed files in the browser cache `game-files`; `public/sw.js` serves `/assets/` from it. Starts on open, so signing in uses the time; the loading screen shows real progress after sign-in when 1.5 MB or more is missing, with a tap to enter after 20 s. A failure falls back to loading as before. Music (5.6 MB) is not stored; the page itself and the API always need the network.
  - **Verified on the merged tree:** 1,205 client tests, typecheck, ESLint, prettier; production build in headless Edge at 390x844 with slowed files: 486 entries stored on the first start, 0 asset requests on the second, 1 after one changed file.
  - **Open:** iPhone and Android phones; iOS may clear the store after long disuse, then it downloads again.

- **2026-12-23 · New battle rules and replay (`sim_version: 14`), merged into `codex/deploy-playtest` on the owner's word; patch note `2026-12-23-battle-rules`:**
  - **Rules:** `BATTLE_SIM_RANKS` is the new table and rules; `BATTLE_SIM_RANKS_V13` is its base and is held by a hash test (`battle/ranks/rules.test.ts`). `isCombatRanksLog` accepts 13 and 14, so stored battles still play. `RANKS_PLAN_LAYOUTS` holds the quick plans for players, bots and automatic defence; this also ends the overlapping squads the old layouts could return. No migration.
  - **Replay:** `ReplaySceneRanks.ts` with `ranksLayout.ts`, `ranksSprites.ts`, `squadPill.ts`, on the soldier art of 2026-12-22. Counters: `config/countersRanks.ts`, `formation/countersText.ts`, training card. Dev page `?trial=1` picks both armies, the enemy's plan and the ground.
  - **Simulated, all seven types (2,000 battles):** win % of armies that have a type against those that do not: Sanad 56, Sakhr 55, Haddam 55, Barq 60, Watar 51, Shoela 51, Balsam 50 (before: Watar about 81, Haddam 38). Twelve counters 55-76% (n=320 each). Plans with the same roster 44-56%. Timeouts 0% (round 3 numbers; before 26-38%).
  - **Refitted while merging:** Ruin guardians, Ember Banner, Mirage Veil, training battle enemy, guide's first army. The relic test now uses varied armies: two exactly equal armies flip on a 1% change.
  - **Verified on the merged tree:** typecheck of all four packages, ESLint, 445 shared, 1,202 client, 226 server and 14 worker tests (including the 4-day bot season), client production build; a full battle at 360x800, 390x844 and 430x932 in headless Chrome without console errors.
  - **First era, settled the same day (owner decision; patch note `2026-12-23-shoela-first`):** Shoela now opens in the first era (`config/eras.ts`), because nothing else there beats Sanad. Simulated has-type (n=700): Sanad 84 to 65, Sakhr 80 to 57, Barq 47 to 57, Watar 29 to 46, Shoela 63. Applies to a running season too, since the era table is code.
  - **Open:** real phone (speed, Arabic); fun with real friends; 25 shields + 25 archers now lose to a poor land; Barq against Shoela is weak in forest (about 47%); `guard_bows` is not proven better against cavalry, so no hint may promise it. `AGENTS.md`/`CLAUDE.md` still say `sim_version: 13`.

- **2026-12-23 · Islands map, castle and towers are on for every new season (merged into `codex/deploy-playtest` on the owner's word; patch notes `2026-12-23-islands` and `2026-12-23-big-rooms`):**
  - `feat/map-kingdoms` merged with the new soldiers (`c42aa39`). `apps/server/src/main.ts` starts real seasons with `LIVE_SEASON` (`services/seasonMap.ts`): islands from 10 players, the kingdoms map below, landmarks at every size. This supersedes "off in real rooms" and "migration not applied" in the entries below. GDD §4, §8 and §12 updated.
  - **Live database:** migration `landmarks` applied to `sssmxfuakzooxovzkaju` before the push; checked after: table empty, RLS on, inbox kind accepted, no active season. Not applied to the dev project.
  - **Checked on the merged code:** shared 422, server 226, client 1,191, worker 14 pass; typecheck, eslint (3 old warnings), prettier and the client build clean. New `liveSeason.test.ts` starts seasons of 3, 8, 10 and 20 with the production options. Map generation: 15 random seeds for each count from 3 to 20, no failure. Local playtest with 10 players at 390x844.
  - **Open:** no real-phone check of the islands map; no season with friends yet; first-to-last gap is wider than on the round map (bots).
- **2026-12-22 · Kingdoms map "ج" with the castle and towers (branch `feat/map-kingdoms`, worktree `Al-Mamalik-kingdoms`, local commits, not pushed, not merged; direction owner-approved, `docs/decisions.md` 2026-12-22; off in real rooms, so no patch note):**
  - **Shape:** 4 regions per player + the middle (25 for 6 players, was 37). One big protected capital with 3 ways out: its gate (poor) and a border (now normal) shared with each neighbour; the ring round the middle is rich (was the borders). Mountains block gate-to-border. Rules `packages/shared/src/{map,config}/mapgenKingdoms.ts`.
  - **Drawing (`apps/client/src/season/`):** `buildKingdomsGeometry` in `mapGeometry.ts`; `mapPasses.ts` (roads cross at the middle of the shared border), `mapRidges.ts`, `mapWoods.ts` (woods baked into the ground, one soft mist over unseen land), `landmarkArt.ts` (castle and tower, seen by all through fog, domes and flag in the holder's colour).
  - **Merged in:** `feat/map-landmarks` (`d606a15`). On this map the towers stand in the ring round the middle, fair for 4, 6 and 8 players. Its migration is not applied to any database.
  - **Run it:** `--map kingdoms` and `--landmarks` on `playtest:start` or `playtest:season`.
  - **Tests:** shared 405, server 219, client 1,146, worker 14, all pass; typecheck, eslint and prettier clean (3 old hook warnings). Browser screenshots at 360×640, 390×844 and 430×932.
  - **Simulated, 6 bots, 7 days, 12 seeds each, same bots:** round / kingdoms / kingdoms + landmarks: battles against players 26% / 24% / 35%; first-to-last gap 59 / 69 / 87 points (standard error 6 to 8); kingdoms that never gained land 4 / 10 / 4 of 72; 0 violations.
  - **The gap goal is NOT met.** The plain kingdoms map is about 10 points wider than the round one, which is within the noise; the landmarks add about 19 more. Resources sit at the cap on both maps, so a richer capital would not help. 9 of the 10 kingdoms that never gained land were cautious bots that attacked 0 to 2 times all week. A second starting region (the gate) was tried on 12 seeds and did not narrow the gap.
  - **Leader rule, owner-approved 2026-12-22:** the sole leader gets half the landmark points (`LANDMARKS.leaderShare`, applied in `awardLandmarks`). Same seeds, before / after: gap 87 / 78 for 6 players (12 seeds, paired -9, standard error 2.3), 91 / 79 for 4 and 118 / 96 for 8 (6 seeds each). Battles are identical, because bots do not react to points. `landmarks.test.ts` 9/9; shared 405 and server 219 pass.
  - **Landmark card (2026-12-22):** the region card of the castle or a tower opens with its picture, holder, opening time, points, countdown to the next reading and what you will get; the sole leader is told they get half, and why. The castle also shows its three powers: the holder picks one, then announces it; the lighthouse holder sees the attacks on the road. The advisor pill reminds a holder who has not picked. The card is public through fog, and a sealed castle shows no attack button. Code `apps/client/src/season/landmarkCard.ts`, `landmarkForecast` in shared, `reading` in `LandmarksView`. "Today's objectives" names the castle and towers with 8 or 12 points.
  - **Fixed on the way:** a tie for first place could still cut one of the tied kingdoms (now `soleLeaderV6`); a season ending between 22:00 and midnight would have lost its double last reading, because the 22:00 one had used that day; a pooled panel drew without art that was still loading for an earlier opening (`PanelScene.showWhenArtIsIn`, shared by all sheets).
  - **Checked:** shared 405, server 221, client 1,153, worker 14 pass; typecheck and eslint clean (3 old warnings). Card screenshots at 360x640, 390x844 and 430x932; the held-castle states used edited map data, the sealed one is real. Same 12 seeds after the tie fix: gap 77, 35% of battles against players.
  - **Landmark news (2026-12-22):** when a landmark is taken, every other kingdom gets a report card with a "go to region" button; the one who lost it only gets the battle card. An announced castle power goes to everyone but its holder. The daily journal and its WhatsApp text tell both on their own lines (`journalLandmarkLines`), and those regions leave the ordinary lists. No push notification. New inbox kind `landmark` (constraint in the same unapplied landmarks migration). Also fixed: a long battle row overflowed its frame in the journal (all seasons, patch note added).
  - **Checked:** shared 406, server 222, client 1,155, worker 14 pass. Reports at 360, 390 and 430 px, journal at 360 and 390, both with sample data. A real bot season wrote the journal line, which showed "برج برج العنبر"; fixed in `landmarkLabel` with a test.
  - **Rooms of 10 to 20 players (2026-12-22, owner request):** he expects 10 to 20 players on average.
    - Region layout searched again per player count (`KINGDOMS_MAP.layout`); roads and rules unchanged. The world also grows at 3 and at 15+ players (`kingdomsGrowth`). Tightest region, centre to nearest edge in world units: 45 / 29 / 23 / 31 before (one seed) and 54 / 46 / 47 / 46 after (worst of 6 seeds) for 10 / 15 / 16 / 20 players. `mapKingdoms.test.ts` now covers every count from 3 to 20.
    - `ROOM.maxMembers` was 12 against the GDD's 3 to 20, because there were only 12 player colours: now 20, for every room. Eight colours added (`PLAYER_COLORS`); they reuse the first 8 symbols with the ink inverted. All 20 were replaced later the same day, see "Clearer player colours" below.
    - Over 12 kingdoms, far-view name chips keep off flags and each other and carry the owner's mark (`placeLabels`). On both maps the land count is now in brackets, because "· ١" read as ten.
  - **Discovered land (both maps):** `SeasonMapScene.paintLand` repaints the ground and draws new sites when fog lifts, with no reopening. About 0.3 s on a desktop at 20 players; not measured on a phone.
  - **Simulated, 7 days, 0 violations:** the season runner silently cut every run to 12 players; fixed. Kingdoms + landmarks, 4 seeds each: 15 players, 24% of battles against players, gap 64; 20 players, 28%, gap 72. Round map, 20 players, 3 seeds: 29%, gap 79. Kingdoms that never gained land: 4 of 60, 4 of 80, 2 of 60.
  - **Checked:** shared 406, server 222, client 1,168, worker 14 pass; typecheck and eslint clean (3 old warnings). 20-player screenshots at 360, 390 and 430 px, some with revealed land and sample names. Patch note in the unreleased `2026-12-22-journal-row` entry.
  - **Open:** the middle is large and plain with 16 or more players; no real-phone check.
  - **Islands and bridges, prototype (2026-12-22, shape owner-approved the same day, `docs/decisions.md`):** `--map islands` on both playtest runners. 10 to 12 players get 2 islands, 13 to 15, 17 and 18 get 3, 16, 19 and 20 get 4; below 10 it is the kingdoms map. Off in real rooms.
    - **Rules:** `packages/shared/src/{config,map}/mapgenIslands.ts`. An island is the kingdoms map opened on one side, 4 to 6 capitals, with one tower in its middle; the castle has its own island. Bridges are ordinary roads between neutral lands: each tower land to the castle, and each island's end border to the next island's. No naval units. Who shares an island is drawn from the seed. Closing any one region leaves every capital a way to the castle (`checkIslandsMap`).
    - **Drawing:** `islandsGeometry.ts` and `mapBridges.ts`. `SeasonGeometry.coast` is now `coasts` (one outline per land), and `bridges` lists the sea roads. The tightest region keeps at least 44 world units. Far-view names keep off the castle and the towers and stay by their flags.
    - **Simulated, 7 days, landmarks on, 0 violations.** Battles against players / first-to-last gap, islands then kingdoms: 10 players 29% / 78 (8 seeds) and 28% / 65 (4 seeds); 15 players 24% / 81 and 24% / 64; 20 players 34% / 89 and 28% / 72 (4 seeds each). The gap is wider on islands. End seats and middle seats score alike (142 and 149 points at 10 players over 8 seeds, 144 and 146 at 20 over 4).
    - **Weak point:** bots almost never fight a player on another island (2 of 149 battles at 10 players, 4 of 178 at 20, castle not counted). Rich land at the bridge ends was tried and changed nothing, so it was dropped.
    - **Checked:** shared 422, server 222, client 1,182, worker 14 pass; typecheck and eslint clean (3 old warnings). Screenshots with 10, 15 and 20 players at 390x844, and 20 at 360x640. No real-phone check.
  - **Making islands meet (2026-12-22, islets owner-approved the same day, `docs/decisions.md`):**
    - **Tried and taken out:** 12 or 16 points instead of 8 for a tower on another island, with bots taught to prefer it. Player battles on another island stayed at 7 of 253 (20 players, 6 seeds) and went from 2 of 139 to 3 of 149 (10 players, 8 seeds, 12 points only).
    - **Now in the code: islets.** Each bridge between two neighbouring islands stops at a one-region islet with an ordinary 8-point tower (`MapIslands.islets`, `ISLANDS_MAP.rows[].islets`), so there are twice as many towers as islands. At 19 and 20 players the castle moved a little and its island is smaller (0.42, was 0.5) to keep the bridges short.
    - **Simulated, 7 days, 6 seeds each, 0 violations.** Player battles between kingdoms of two islands (any place, castle included): 20 players 35 of 253 before, 96 of 239 with islets; 10 players 15 of 123 and 42 of 112; 15 players 57 of 170 with islets, not measured before. First-to-last gap: 96 and 96 at 20; 80 and 78 at 10; at 15, on the same 4 seeds, 81 before and 88 with islets (standard errors 4 and 6). End / middle seats with islets: 156 / 148, 154 / 146, 154 / 147 points.
    - **Islets without the island towers** gave a similar share but favoured the seats beside the bridges (158 / 139 and 157 / 137), so both kinds stay.
    - **Checked:** shared 422, server 222, client 1,182, worker 14 pass; typecheck and eslint clean (3 old warnings). Side by side, the worker run also reported a vitest timeout from the load; run alone it exits clean. Screenshots with 10 and 20 players at 390x844, 15 at 430x932, 20 at 360x640, where one name hides behind the first-steps strip. No real-phone check.

  - **Clearer player colours (2026-12-22, owner asked for each to stand apart; the 20 approved the same day, `docs/decisions.md`):**
    - All 20 of `PLAYER_COLORS` changed, the first 12 included; the hue names of the first 12 stay, except lime, which is now mint. The two closest colours are 0.144 apart in OKLab, were 0.076 (blue and teal). `playerColors.test.ts` holds that floor and a distance from the bandits' grey.
    - Buildings of the first four colours were drawn in the pack's own shades; every player's are now dyed from the blue sheet, so dome and flag match.
    - This reaches every room once merged, so the unreleased `2026-12-22-journal-row` patch note names it. `docs/visual-language.md` lists the new 20.
    - **Checked:** client 1,183 pass; typecheck, eslint and prettier clean. Screenshots with 20 players at 390x844 and 360x640. Battle and lobby screens: next entry. Not looked at: a real phone.
  - **Lobby with 20 members, and a look at the battle (2026-12-22):**
    - **Lobby:** 20 single rows ran about 1,350 px and put the start button under them. From 7 members (`WIDE_LIST`) the names take two columns and the start button or waiting line comes first; a full room no longer shows the invite card. Names that would shrink below 12 px are cut instead. Up to 6 members the lobby is as before. `apps/client/src/screens/{Rooms.tsx,roomArt.ts}`.
    - **Battle, looked at only (screens belong to the combat agent):** the formation board and the replay use fixed teal for your side and red for the enemy, so the 20 player colours do not reach them. Open for that agent: unit labels cover each other in a melee on the replay.
    - **Season info sheet, fixed the same day on the owner's word:** the second line of the points row and of two-line goals ran over the frame. The points breakdown is now a line under its row, long goals get an 80 px row, and the castle goal breaks after "برج" so it stays off its points. `season/seasonInfo.ts`, `replayV6/scoreViewV6.ts`; `?replayv6=score&landmarks=1` shows the castle wording with long numbers. Client 1,184 pass; screenshots at 360x640, 390x844 and 430x932. The shared `kitRow` is unchanged.
    - **Checked:** client 1,184 pass; typecheck, eslint and prettier clean. Lobby screenshots with mocked rooms: 20 members at 390x844 and 360x640, 9 as a guest at 430x932, 7 at 390x844, 4 at 390x844 before the last name fix. Battle, board and score demos at 390x844. No real-phone check.
- **2026-12-22 · Design review: soldiers under Tactical Ranks (findings only, nothing approved, no code changed):**
  - **Simulated** (real `sim_version: 13`, quick plans, random 100-man rosters of 3-5 types, defender edge off, 4 x 4000 battles): win % of armies that have a type against armies that do not, plain/forest/mountain/river: Watar 81/79/79/85, Haddam 39/39/37/38, Sakhr 43-47, Sanad 45-50, Barq 55/53/39/51, Shoela 53-56, Balsam 56-64. 26-38% of battles hit the 45 s limit. Same roster at 90 vs 100 won 2 of 20, at 80 vs 100 0 of 20 (defender edge on).
  - **Cause (code + simulated):** `hitTacticalRanks` lets every archer in up to 3 rows shoot, while melee counts about 1.45 men per file. Cutting Watar's power by a third still leaves 74%. In a scratch copy, limiting ranged ranks, letting more melee ranks fight and raising Haddam brought all types to 42-64%, but timeouts rose to 43%, so battle length needs its own fix.
  - **Observed in code:** the active skills in `docs/characters/` belong to the old Hex system and do not run in Ranks; the train card's `countersOf` returns empty lists, so players see no counters; the replay draws only idle/walk/attack/hit at 16-19 px although the atlases also hold skill, block, death, victory and kneel.
  - **Open:** owner's choice on the balance pass, one signature move per type, and soldier size on the field. Limits: quick plans only, no hand-made formations or real players.

- **2026-12-22 · New soldiers in motion, in the battle and formation screens (approved by the owner; merged into `codex/deploy-playtest` 2026-12-22 on his word; patch note `2026-12-22-soldiers`):**
  - **Art:** all seven in 5 drawn directions, mirrored to 8, with idle 8, walk 12, attack 10, hit 5 and fall 8 frames: `apps/client/public/assets/v6/soldiers/<name>.webp`, 64 px cells (a soldier is about 60 px on a phone), 3.1 MB in all. Built by `tools/art/build_soldiers.py`; in-betweens come from bending the painted poses (`tools/art/tween.py`). `build_soldier_cards.py` repaints the old `v6/characters` atlases (same frame names) for tokens, panels, loading and Hex replays. Raw art: `art-src/premium/raw-units/` (git-ignored).
  - **Code:** `replayV6/soldierArt.ts` (`SoldierLayer`) draws soldiers as Phaser images between a ground canvas (zones, squad plates, dust) and the badge canvas; used by `ReplaySceneRanks` and `FormationSceneRanks`. Soldiers are 25/30 field px, were 16/19. New: the fallen drop, lie and fade. Simulator and results unchanged.
  - **Bug fixed on the way, present in the live game:** the replay's score bars were never cleared, so every frame redrew all earlier ones. In the trial battle speed dropped from 42 to 15 fps within seconds and the page crashed under CPU slowdown; now a steady 60, and 36-41 at 4x CPU slowdown.
  - **Verified:** headless Edge 390x844: battle on all four grounds, training board including a real drag, loading screen, a Hex replay; client typecheck and ESLint on the touched files clean; client tests 1143/1143.
  - **Open:** real phone (speed, memory); badges of touching squads still overlap. `look.html` has a "شوف معركة" button for the trial.

- **2026-12-22 · Map look trial (map look approved by the owner, see `docs/decisions.md`; trial page and its art are local files only, not in git, no patch note: players see no change):**
  - **Why:** the owner finds the current map poor and asked to see a premium look working inside the game, not as a picture. He chose the green valley direction with dawn light and violet fog (targets in `art-src/premium/targets/`, git-ignored).
  - **What:** dev-only page `apps/client/look.html` + `apps/client/src/look/{main,ground}.ts`, drawn in Phaser on a real `generateSeasonMap` map with the real geometry, sites, roads and rivers (`?seed=`, `?players=`). Pieces are FLUX.2 klein art cut by `tools/art/build_look.py` (raw art and prompts in `art-src/premium/raw-look/`). The game's own map is untouched; card buttons and the army are display only.
  - **Verified:** headless Edge 390x844: drag, pinch, tap card and fog button by touch; 60 fps, also at 4x CPU slowdown, same as the current map; seeds with 3, 4 and 8 players; client typecheck clean.
  - **Merging (from the map thread, `feat/map-kingdoms`):** bring the look in from that branch, on `generateKingdomsMap` + `buildKingdomsGeometry`; mountains must stand on `map.walls`; owners need 20 colours by dyeing, not 4 files; castle and tower art is missing. The map thread reports the owner approved the islands (10+ players; `163271a`, `buildIslandsGeometry`): the ground painter must use `geo.coasts` (one per land) and `geo.bridges`; a bridge drawing is missing too. Later the same day the map thread reported he also approved an islet with one tower in the middle of each island-to-island bridge: start from `90012a3`, not `163271a`. An islet is one more `geo.coasts` entry and one `geo.cells` region, about 60 world units in radius, so shore, foam and beach must stay thin there; `geo.bridges` has 3 entries per island (40-250 units long). The map thread also reports he approved 20 new player colours (`eb7b5d2`, all replaced, first 12 included): map soldiers and buildings must be dyed from `playerColor(i)`, index 0 too, with no copied hex values; check folds and outlines on navy, wine, dark green, black, white and sky. Not done here: the trial still has only turquoise and enemy red, and the battle and lobby have not been checked with the 20 colours.
  - **Open:** real-phone speed, memory and Arabic check. Then bring it into `SeasonMapScene` on a branch (all site and building states, ownership changes, real fog states, labels that avoid each other).

- **2026-12-22 · CI repair (merged into `codex/deploy-playtest` on the owner's word; no patch note, players see no change):**
  - **Random test failures:** server tests fought with a fresh secret seed and picked their target region by random id. `apps/server/src/test/setup.ts` now gives every test the same seed list, and the fixtures order regions by map position. The expedition test uses an army that won 40 of 40 sampled seeds (the old one lost about 1 in 5).
  - **Timeouts:** the default test timeout is 60 s in all four packages; whole-battle tests passed 5 s on the CI machine.
  - **Lint and format:** 230 errors cleared. Non-null assertions became typed casts; comparing the compiled code before and after shows only the intended edits. `docs/` and the compact character atlas JSON are now in `.prettierignore`, because core documents must not be reformatted.
  - **Open:** three `react-hooks/exhaustive-deps` warnings remain (warnings do not fail CI). GitHub itself runs the check only on the deploy branch or a PR.
- **2026-12-22 · Scarce landmarks trial, rules and bots only (owner-approved design, branch `feat/map-landmarks` off `a7ed52c`, worktree `../Al-Mamalik-landmarks`, not merged, not on live):** rules in `docs/decisions.md` (2026-12-22).
  - **Built:** `packages/shared/src/{config,map,season}/landmarks.ts` (numbers, fair placement, rules), `apps/server/src/services/landmarks.ts` (reading, castle seal, powers, map view), migration `20261222120000_landmarks.sql` (new table `season_landmarks`), `POST /rooms/:id/landmarks/power`. Off unless `buildApp({ landmarks: true })`; nothing turns it on for real rooms yet. No player-visible change, so no patch note.
  - **Bots:** `pnpm playtest:season --players 6 --seed 7 --days 7 --landmarks`. Bots now chase the scoring places in both rule sets and attack through their own connected land (GDD §7).
  - **Simulated, 9 paired 7-day seasons (6p seeds 3, 7, 11, 21, 42; 4p seeds 3, 5, 8; 8p seed 2):** battles against players 124/312 = 40% with landmarks, 86/320 = 27% without. The 50% target was not met. Lead changes per season 2.8 vs 1.8. First-to-last point spread 88 vs 67 (wider, watch it). Nobody was paid for the castle more than 3 nights. 0 invariant violations. An earlier run of 6 pairs, before bots could attack through their own land, showed almost no difference (31% vs 28%).
  - **Tests:** `landmarks.test.ts` 13 shared and 8 server. Full suites were run under heavy parallel load; every file that failed there was rerun with 6 workers and passed.
  - **Open:** castle, tower and power screens, two building paintings, the journal line "مين ماسك إيه", objective label still says "موقع مهم" and 10 points; the wider spread; test with friends. Bots do not prove fun.

- **2026-12-22 · New-player guide "سند", parts 1 and 2 (owner-approved, merged into `codex/deploy-playtest` 2026-12-22 on the owner's word; patch note `2026-12-22-guide`):**
  - **Training battle:** `apps/client/src/guide/{TrainingBattle.tsx,trainingBattle.ts}`. One lesson (drag the archers behind the shields) on the real board through a new `coach` option of `FormationSceneRanks`, then the real replay. Simulated on the device, nothing is saved. Opened by the first question, the lobby card, and the season menu row "معركة تدريب" (the old "ساحة التدريب" row opened nothing and froze the map).
  - **Map steps:** `guide/guideSteps.ts` reads the step from the kingdom's real state: barracks → mixed army → nearest non-rich neutral land → home guard and defence formation → pact with the nearest kingdom. Device memory is in `guide/guideState.ts` (`mamalik.guide.v1`). `guide/guidePanels.ts` adds Sanad's strip and picks the control; `PanelModel.spot`, `ui/kit/guideSpot.ts` and `SeasonMapScene.setGuideRegion` draw the dimming, ring and hand.
  - **First army (simulated, automatic formation, 4 terrains):** 25 shields + 25 archers beat a poor land and 50 + 25 a normal one (no extra stars). 50 shields alone mostly lose. With 4 extra stars, poor drops to 75% on mountain, and normal to 75% on mountain and river.
  - **Bugs fixed on the way:** squads could not be dragged on the formation board on screens with pixel ratio 2 (`toField` compared canvas pixels with CSS pixels); the board could stay blank when its data was ready before the scene; the old advisor suggested an attack with 10 soldiers, now at least 50.
  - **Verified:** client and shared typecheck/tests: `guide.test.ts` 10/10; full client run 1,133/1,136 and shared 366/367, where the 4 failures were 5 s timeouts under parallel load and passed when rerun alone; client build clean. Local playtest browser at 390×844: whole path from first question to pact, including a real won attack; 360×640 and 430×932 spot checks of the board, bubble, sheet, skip and lobby.
  - **Open:** real-phone touch and Arabic check; a try with someone who never played, before parts 3 (tips in context) and 4 ("how to play" page).

- **2026-12-21 · Tactical Ranks Combat (`sim_version: 13`) production integration complete (owner-approved via 3-round `/grill-me`, branch `codex/season-readiness` uncommitted; patch note `2026-12-21-tactical-ranks` added in `apps/client/src/updates/patchNotes.ts`):**
  - **Approved rules recorded:** `docs/decisions.md` (superseding 2026-12-18/19/20 Hex rules), `docs/GDD.md` (§3, §4, §7, §8), `docs/characters/terrain.md`, and matching `AGENTS.md` / `CLAUDE.md`.
  - **Shared engine & configs (`packages/shared`):** Added `src/config/battleSimRanks.ts`, `src/battle/ranks/{types,sim,index,ranks.test}.ts` (pure seeded `simulateCombatRanks` with `createRng`, exact 180° rotational symmetry across all 4 hybrid spatial terrains, ±4% volley variance, defender ×1.08, levels 1–4 at +5%, Fort L0–L3 morale resilience `+10%/20%/30%`, routed survivors returning alive, timeout = highest standing HP share, all 3 Relics & 3 single-use Defender Traps calibrated within ≤15% mirror swing, factual `whyBattleRanks`), and `src/formation/formationRanks.{ts,test.ts}` (1–8 squads, min 5 anti-decoy, 100 fighting / 150 garrison cap, 4 quick plans, 5 saved templates, trap validation). Scaled `src/config/{formation,v6Units,training,march,ruins,loadoutV12}.ts`, `src/map/bandits.ts` (35–90 soldiers), and `src/season/{ruins,expeditions}.ts` (80-vs-100 ruins with revealed trap).
  - **Migration, Server & Worker:** Added `supabase/migrations/20261221020000_tactical_ranks_formations.sql` (widens formation coord CHECK constraints to `400×540`). Switched `apps/server/src/services/{formations,formationsV6,march,previewV6,expeditions}.ts` to Tactical Ranks (`sim_version: 13`, Fort morale resilience, `place_trap` inventory/refund, carry capacity); fixed pre-existing `train.ts` bug where `advanceBarracks` omitted `combatV6` in `trainMs(...)`. Updated `apps/worker/src/season/{botsV6,run}.ts` for 100v100 / 150 cap / `sim_version: 13`.
  - **Client (`apps/client`):** Built Phaser 4 `src/formation/FormationSceneRanks.ts` (drag/turn/width/depth handles, 6 orders, split/disband/reserve, 4 quick plans, 5 templates, Era-2 trap placement, revealed ruin enemy preview) and `src/replayV6/ReplaySceneRanks.ts` (60 FPS keyframe interpolation from `CombatRanksLog` with zero client sim, 1×/2×/4× controls, factual `whyBattleRanks` breakdown card) sharing `src/replayV6/ranksCanvas.ts`. Kept `ReplaySceneHex.ts` for read-only `sim_version: 11/12` historical replays in `ReplayPlayerV6.tsx` & `SharedReplay.tsx`. Updated training (`N / 150`, `+5/+10/+25/+50` presets, `كمّل لـ 100/150`), upgrades (`+5%`), march (`100` cap, `squads`), and ruins (`80` vs `100`) in `src/season/{trainV6,trainCardV6,marchView,marchCard,ruinsCard,SeasonMapScreen}.*` and `src/formation/{v6api,draftV6,FormationEditorV6,FormationDemoV6}.*`. Removed replaced `FormationSceneV6.ts` and temporary prototype `apps/client/ranks.html` + `apps/client/src/ranks/`.
  - **Verified:**
    - `pnpm -r typecheck`: 4/4 packages clean (0 errors).
    - `pnpm --filter @mamalik/client build`: clean production build (`327` modules, `5.11s`).
    - `packages/shared` + `apps/client`: `102/102` files, `1,493/1,493` tests passed (including `ranks.test.ts` 7/7, `formationRanks.test.ts` 4/4, `ruins.test.ts` 3/3, `digits.test.ts` 3/3, `updates.test.ts` 7/7, `draftV6.test.ts` 8/8, `replayV6.test.ts` 11/11, `trainV6.test.ts` 18/18, `marchView.test.ts` 31/31).
    - `apps/server` + `apps/worker`: `31/31` files, `224/224` tests passed (including `formationsV6.test.ts` 10/10, `arrivalV6.test.ts` 14/14, `coreV6.test.ts` 4/4, `tlaInvariants.test.ts` 7/7, `rooms.test.ts` 16/16, `train.test.ts` 13/13, and 4-day headless bot `season.test.ts` on `sim_version: 13` with 0 invariant violations).
    - Live mobile browser check at `360×800` portrait across `?formation=defence&combat=v6&terrain=river`, `?replayv6=battle&terrain=forest` (playback + Arabian Dawn result breakdown card), and `?trainv6=1` (training + `+5%` upgrades): 0 console errors, 0 failed network/asset requests, painted arenas & atlases verified, no clipping (caught & fixed Phaser `load.setPath('')` in `preloadRanksAssets`, footer button height in `FormationSceneRanks`, and top-left counter alignment in `ReplaySceneRanks`).
    - Live Supabase (`al-mamalik-playtest`, `sssmxfuakzooxovzkaju`): applied & verified `expeditions` (`20261221190536`) and `tactical_ranks_formations` (`20261221190544`) migrations; verified columns, `reset_defence_trap` trigger, `400×540` CHECK constraints, and security advisors (0 new warnings).
  - **Open:** Real-phone touch/RTL check, plus deferred internal `*V6*` identifier bulk rename.

- **2026-12-21 · Army sketch (tactical + 4-terrain hybrid pass)** on `codex/season-readiness`, uncommitted. Training only at `pnpm --dir apps/client exec vite --port 5197` → `/ranks.html?size=80&plan=5&variant=0&enemy=0&arena=river` (4 modes side-by-side: `القديم`, `الجديد`, `التناقص`, and default `التكتيكي` via `&rules=old|revised|returns|tactical`; 4 symmetric hybrid terrains `&arena=plain|forest|mountain|river` in `src/ranks/terrain.ts`). `التكتيكي` fixes frozen battle facing, diagonal frontage collapse, double-stacked counters, and adds cavalry charge momentum, spear brace, ranged melee pin, morale rout + chain rout + single rally, oblique plan `5` (`التفاف`), and matching spatial terrain mechanics (plain open charge/heal boost; river dry central ford vs `-40%` slow / no-charge / `-20%` wet water wings + spear `+10%`; mountain narrow `280px` cliff pass `x=60..340` + archer `+15%` range / axe `-10%` speed; forest tree-wing `-38%` arrow cover & cavalry `-30%` drag/charge cap + axe `+12%` / bow `-12%`) with planning zone overlays, tappable terrain banner, unit `▲/▼` badges, and live water-ripple / leaf-cover VFX. Verified: client `tsc`, `eslint src/ranks`, `vitest run src/ranks` `34/34` (`7/7` files, all 23 prior Codex tests untouched), headless Edge 360×738 across river/mountain/forest (0 errors, rapid speed tap 1×→4× fixed, `.playtest/review/{tactical,terrain}-*.png`). Open: real-phone check, optional seeded variance, enemy roster customization, and owner sign-off before production integration. No season change or patch note.

- **2026-12-21 · Army sketch (Codex baseline)** on `codex/season-readiness`, uncommitted. Training only at `pnpm --dir apps/client exec vite --port 5197` → /ranks.html?size=90&plan=4&variant=2&enemy=1. Four experimental changes on by default, &rules=old for baseline (plus diminishing returns `&rules=returns` in `returns.test.ts`). Comeback results regressed. Reconsider frontage before adoption. Dense traffic and real phone checks open. No season change or patch note.

- **2026-12-21 · Core docs cleanup (owner-approved on `codex/season-readiness`, uncommitted; no patch note: docs-only, no player-visible change):**
  - Removed obsolete legacy `Combat V1–V5` / `V6x` sections and `Combat V6` labels from `docs/GDD.md`, `docs/visual-language.md`, `docs/characters/{README,art-style,terrain}.md`, `AGENTS.md`, `CLAUDE.md`, and the stale top heading of `docs/progress.md`, while preserving all uncommitted `codex/season-readiness` edits.
  - Added an explicit naming note in `AGENTS.md` / `CLAUDE.md` confirming that Hex (`sim_version: 11/12`) is the only combat system, kingdom-wide unit upgrades (`1 → 4`) remain active, and existing `*V6*` code identifiers belong to the active Hex system.
  - **Open:** bulk rename of internal `*V6*` code files and symbols (`36` files / `211` code files) is deferred until after `codex/season-readiness` commits its active work.

- **2026-12-21 · P0/P1 approved, in progress on `codex/season-readiness` off d997d20, uncommitted.** New maps omit pasture (starter food farm instead), new rooms stop daily decrees, old rows retained. Mapgen, pacedSeason, rooms and politics tests passed (68). Build previews now use season speed via economyView.ts, 6/6 tests including 7/14/21 days. Era gates in training, upgrades and bots passed 6 shared and 70 server checks. Local Edge 360×800 verified barracks cue and paced timing, no decree, four starters, successful train x5, readable quantity and detail line (.playtest/review/cream*.png). Server expedition revision check rejects duplicate equip (arrivalV6.test.ts). PGlite `vitest run apps/server/src/arrivalV6.test.ts -t "persists an expedition"` passed loss refund, unique concurrent win, per-kingdom rewards, 12h refill calculation and early gear rejection using a server test roster. Pending player roster rule, client integration, trap consumption and shrine rules. No deployment.

- **2026-12-21 · Pre-season review only.** Local and remote `codex/deploy-playtest` at `d997d20` include the painted work below. See Design review for evidence. No gameplay changes, patch note or commit. Pending Hesham's choice of full M1 completion or a scoped practice season. First full-M1 step would be server-owned ruin progress with reload and retry tests. Phone, worker and push checks remain open.

- **2026-12-21 · Premium painted look: the 6 audit findings fixed (branch `feat/premium-painterly` off `2cbdc02`, uncommitted; patch note `2026-12-21-painted-look`):**
  - **Owner decisions (2026-12-20, `decisions.md`):** one painted style; replace all Tiny Swords on screen; fully painted frames; a painted arena per terrain; seamless tiled ground.
  - **Pipeline:** `tools/art/` (`gen.mjs` ComfyUI FLUX.2 klein with the capital as ReferenceLatent style ref; `paint.py` cutout/fit/sway; `build_map.py`, `build_units.py`, `build_ui.py`, `build_icons.py`, `build_arena.py`, `painted-files.cjs`). Sources in `docs/m4-assets.md`.
  - **Changed:** painted trees, bushes, rocks, gold, sheep, clouds, foam and map workers (5 colours) loaded in place of the pack files (`ui/paintedFiles.ts`); painted UI sheets and icons (`ui/tsAssets.ts` → `assets/ui/painted`), dedicated stone/iron/horse icons; `PIXEL_ART_CONFIG` now smooth filtering; painted frontier ribbon in `SeasonMapScene.drawTerritories`, enamel gem owner dots, painted pedestal and selection ring (`ui/kit/paint.ts`, `mapBuild.ts`), brass finial and shaded flag (`screens/roomArt.ts`); painted bottom-bar icons (`bottomNav.ts`); painted arena per terrain in the replay (faint grid) and formation board (`replayV6/arenaArt.ts`); train-card duration/seconds text no longer hangs off the left edge after a refresh (`align: 'end'` in `trainCard.ts`).
  - **Verified:** `pnpm -r typecheck` 4/4 clean; client `vitest` 63/63 files, 1,131/1,131 tests (one run of three showed `mapMountains.test.ts` failing under full parallel load; it passes alone 4/4 and is untouched); client build clean (319 modules). Browser 390×844 headless Edge: replay, formation, map close, region card, train tab, armies sheet and bottom bar show the painted art, 0 console errors. Screenshots in thread storage `after/`.
  - **River and sites (same day, owner asked for them before commit):** the 6 resource sites and 2 date palms repainted with FLUX (`tools/art/jobs/sites.json` → `build_sites.py` → `src/season/painted-*.png`, same 12×96px sheets; palms sway, forest/wheat crowns sway, gold and iron glint), loaded by `seasonEnvironment.ts`. River painting in `mapRivers.ts` rewritten: smooth distance ramps (deep → shallow → foam → wet bank → sand → grass fading out), soft far-bank face, ripple streaks, painterly mottling; reeds, tip rocks, river fields, ford stones and bridge drawn as vector shapes (bridge/fords at 3× then scaled 1/3); soft flow streaks. Still one stamp per river (`pixelLayer.test.ts` holds). Patch note item added to the unreleased `2026-12-21-painted-look`. Verified: client typecheck clean, eslint clean on the two files, client vitest 1,130/1,131 (only the known flaky `mapMountains.test.ts` under full load); headless Edge 390×844 map with river, bridge, ford and sites, 0 console errors.
  - **Nano Banana art upgrade + Formation screen redesign (same day, uncommitted on `feat/premium-painterly`):** replaced all 5 map biome ground tiles (`apps/client/public/assets/map/biomes/biome-{plains,lush,forest,desert,mountain}.png`, 256×256) with Nano Banana hand-painted seamless tiles (eliminating cross-seams); replaced `apps/client/public/assets/arena/river.webp` (768×1664) with Nano Banana Arabian Dawn river ford arena; replaced `apps/client/public/assets/ui/painted/{SpecialPaper,RegularPaper,WoodTable}.png` with 9-sliced ornate Mamluk carved-cedar/brass-filigree/turquoise-gem frames. Redesigned `apps/client/src/formation/FormationSceneV6.ts` to eliminate coffin-stretched hexes (separate `sx`/`sy` at `0.54` 3/4 ratio, snap-to-hex drag preview, removed legacy V6x diagonal slash in favor of a gilded frontline + enemy vista band, scaled fighter tokens dynamically with grounded shadows, centered war-table chrome at `<=520px`, dark-cedar/brass chips, recessed gilded reserve sockets, and fixed counter pill clipping). Verified: `pnpm -r typecheck` 4/4 clean, `draftV6.test.ts` 14/14, `pnpm --filter @mamalik/client build` clean (319 modules), live 390×844 browser check with 0 console errors. Remaining Nano Banana upgrades queued after image-gen quota resets (~3h22m): the 6 map resource sites without isometric diamond bases (`painted-site-*.png`) and the other 3 battle arenas (`plain`, `forest`, `mountain`).
  - **Open:** real-phone check; river banks still show slight stair edges at high zoom (ground texture resolution); still pixel: star pills and level discs, replay top/bottom bars. The old pixel `site-*.png`/`palm*.png` in `src/season/` are unused (remove on approval). Commit/merge needs owner authorization.

- **2026-12-20 · Repo, branch & remaining dead legacy code/asset cleanup (on `codex/deploy-playtest` off `f1c836f`, uncommitted, no patch note: internal cleanup with no player-visible change):**
  - **Git hygiene:** Removed all `23` extra worktrees (`.claude/worktrees/*` + external worktrees), deleted all `202` local branches other than `codex/deploy-playtest`, deleted all `27` non-deploy remote branches on `origin`, and cleared `2` old stashes. Only `codex/deploy-playtest` / `origin/codex/deploy-playtest` and the main working tree remain.
  - **Dead legacy code & old combat remnants removed:**
    - `packages/shared`: deleted unused V1/legacy modules `army/battle.ts`, `army/split.ts`, `config/battle.ts`, `kingdom/upkeep.ts`, `season/score.ts` (+ `score.test.ts`), and `rules.ts`, and removed their exports from `index.ts` / `config/index.ts`.
    - `apps/server`: removed dead `combatV2`–`combatV5` flags from `services/train.ts` and dropped `RULE_WORDS` / `STANCE_WORDS` imports from `errors.ts`.
    - `apps/client`: deleted unreachable legacy files `armyNames.ts`, `gallery/mamlukTexture.ts`, `gallery/mamlukWarrior.{ts,test.ts}`, `screens/ruleset.ts`, `ui/panel/picker.ts`, and `useNow.ts`; removed dead `combatV2`–`combatV5` props/badges from `screens/Rooms.tsx`, `season/SeasonMapScreen.tsx`, and `season/seasonInfo.{ts,test.ts}`.
  - **Unused legacy art assets removed:** Deleted `apps/client/public/assets/capital/` (V1 capital builder atlas, 0 refs), `apps/client/public/assets/ts/Terrain/Decorations/Rubber Duck/`, and `apps/client/public/assets/ts/UI Elements/UI Banners from the store page/`.
  - **Verified:** `pnpm -r typecheck` `4/4` clean; `pnpm --filter @mamalik/client build` clean (`316` modules, `4.40s`); `packages/shared` + `apps/worker` + `apps/client` `105/105` files / `1,496/1,496` tests passed; `apps/server` `24/24` files / `207/207` tests passed (**total: 129/129 files, 1,703/1,703 tests passed**).
  - **Open:** Owner authorization to commit & push the cleanup on `codex/deploy-playtest`.

- **2026-12-20 · Arabian Dawn initial loading screen (`apps/client/src/ui/LoadingScreen.tsx`, uncommitted on `codex/deploy-playtest` off `327377a`; patch note `2026-12-20-loading-screen` added in `apps/client/src/updates/patchNotes.ts`):**
  - Replaced the legacy Tiny Swords sea/castle/code-drawn swordsman loading scene with the Arabian Dawn visual identity: `WORLD.water` (`#1c7c9c`) sky-to-sea gradient with warm golden dawn halo and sea ripples, breathing foam ring, sandstone coastal cliff + painterly `biome-plains.png` oasis island, Arabian Dawn `capital-b.png` centerpiece with warm pulsing gate lanterns, two animated 12-frame swaying date palms (`palm1.png`, `palm2.png`), V6 hero Sanad (`rig.webp`) pacing smoothly with grounded legs/body, gilded Arabian crimson title ribbon (`BigRibbons.png` via `kitBanner`) + subtitle, and a dark-cedar brass-trimmed status card (`SpecialPaper.png` via `kitPanel`) with animated gold progress bar and `prefers-reduced-motion` support. Uses `UI_GAME_CONFIG` (antialiased) and ~180 KB of cached game assets.
  - Added DEV-only `?loading=1` preview route in `apps/client/src/main.tsx` and extended `apps/client/src/screens/roomsM4.test.ts` to assert `SEA` matches `WORLD.water`.
  - **Verified:** `pnpm -r typecheck` `4/4` clean; `pnpm exec vitest run apps/client/src/screens/roomsM4.test.ts` `3/3` passed; `pnpm --filter @mamalik/client build` clean (`322` modules, `4.18s`).
  - **Open:** Live Chrome/real-phone visual check of `?loading=1` (Chrome DevTools remote debugging was not active in this session) before commit/push.

- **2026-12-20 · TLA+ (TLC) formal model checking & bug fixes on Core Game Services (march/garrison/cargo/protection/economy/training, branch `feat/m1-arabian-fantasy-gate0`, uncommitted; patch note deferred until merge to `codex/deploy-playtest`):**
  - Modeled the server state machines (`march.ts`, `arrivalV6.ts`, `freeArmies.ts`, `formationsV6.ts`, `train.ts`, `unitLevels.ts`) in two TLA+ specs (`GameMarchGarrison.tla` and `GameEconomyDiplomacy.tla`) and ran TLC (`tla2tools.jar` + JDK 17).
  - **7 confirmed bugs caught by TLC counterexamples, reproduced in Postgres/Vitest (`apps/server/src/tlaInvariants.test.ts`, 7/7 failed pre-fix), and fixed:**
    1. **Infinite cargo duplication on V6 return overflow (`march.ts`):** `depositCargo` never cleared `armies.cargo = '{}'`; when a returning army with loot overflowed the 18-cap into a `'standing'` army, subsequent marches/returns re-deposited the same cargo — fixed by clearing `armies.cargo = '{}'` in `depositCargo`.
    2. **V6 18-cap bypass on own-region arrival (`march.ts`):** `completeArrival` called unconditional `standArmy` when a target region became ours mid-march (pushing garrisons above 18, e.g. 27) — fixed with shared `settleArmyV6` (`placeUnderCap` + standing overflow).
    3. **V6 18-cap bypass on `moveArmy` & `completeArmyMove` fallback (`freeArmies.ts`):** `moveArmy` lacked `assertGarrisonRoomV6`, and `completeArmyMove` dumped fallback troops via unconditional `standArmy` — fixed with `assertGarrisonRoomV6` on `moveArmy` and `placeUnderCap` + standing overflow on `completeArmyMove` (clearing the moving army's units first so `regionLoadV6` doesn't double-count it).
    4. **Enemy `moving` troops inflated `regionLoadV6` & occupation dropped overflow attackers (`formationsV6.ts`, `march.ts`):** `regionLoadV6` counted `status = 'moving'` armies regardless of owner (and ignored non-`legacy_detachment` moves), and `completeArrivalV6` discarded `placeUnderCap.left` on occupation — fixed by scoping `regionLoadV6` moving query to `a.kingdom_id = r.owner_kingdom_id` (all moving armies) and using `settleArmyV6` on occupation.
    5. **Protection-delayed armies left `armies.arrives_at` stale (`march.ts`):** `completeArrivalV6` rescheduled `ARMY_ARRIVES_EVENT` without updating `armies.arrives_at`, making delayed armies unrecallable (`409 army_not_recallable`) and invisible to `recallPactArmies` — fixed by updating `arrives_at` alongside `scheduled_event_id`. Also removed duplicate `campaignForBattle(tx, a.id)` call.
    6. **`orderUpgrade` skipped upkeep alarms (`unitLevels.ts`):** spending food/gold on a unit upgrade never called `scheduleStarvation` / `scheduleDesertion`, leaving run-out alarms stale — fixed.
    7. **`completeTrain` started foreign queued batches on lost regions (`train.ts`):** when `kept === false`, `completeTrain` still called `advanceBarracks`, promoting the ex-owner's next queued batch to `in_progress` — fixed by calling `cancelTrainingIn` when `!kept`.
  - **Verified:** TLC passed with **0 errors** (`GameMarchGarrison`: 2,729,828 states / 961,244 distinct, depth 41; `GameEconomyDiplomacy`: 22,035 states / 10,832 distinct, depth 17); `pnpm -r typecheck` `4/4` clean; `apps/server` `24/24` files / `207/207` tests passed (`tlaInvariants.test.ts` `7/7`, `diplomacyRoutes.test.ts` passed alone after parallel timeout); `apps/worker` `5/5` files / `13/13` tests passed.

- **2026-12-20 · TLA+ (TLC) formal model checking & bug fixes on Hex Cell Combat (`sim_version: 11/12`, branch `feat/m1-arabian-fantasy-gate0`, uncommitted; patch note deferred until merge to `codex/deploy-playtest`):**
  - Modeled the `packages/shared/src/battle/hex/sim.ts` state machine (board occupancy, `jump`, `shove`, `charge` + `spearFor`/`stopHorse`, `commitTo`/`stun`, simultaneous `blows`, and `sim_version: 12` relics/traps) in TLA+ (`HexCombat.tla`) and ran TLC (`tla2tools.jar` + JDK 17).
  - **7 confirmed bugs caught by TLC counterexamples, reproduced in Vitest (`packages/shared/src/battle/hex/invariants.test.ts`, 6/6 failed pre-fix), and fixed in `packages/shared/src/battle/hex/sim.ts`:**
    1. `quicksand_sigil` root (`1800ms`) was immediately overwritten to `270–520ms` by every `jump()` caller (`step`, `shove`, `go` charge/ride, `stepHakim`) — fixed with `Math.max(u.freeAt, ...)`.
    2. `quicksand_sigil` did not break cavalry `charge` (because `commitTo` captured `u.commit` after `jump()` incremented it, and intermediate path cells were skipped) — fixed by stopping the charge at the trap cell and skipping the charge impact.
    3. `mirror_ward` reflected `e.atk` (0 when hitting a `hakim`, or melee `atk` on tanks) instead of the shooter's arrow/flask damage, and granted basic-attack energy — fixed to reflect `u.atk * reflectShare` without granting free energy/contact.
    4. `oil_rune` pushed `{ s: victim, target: victim }`, crediting defender trap burn to `totalDamage.attacker`, falsely triggering `contact.attacker`, logging self-kill, and never setting `victim.burnUntil` (so `hakim`'s `antidote` couldn't detect/cleanse it) — fixed to attribute to a defender source with `noContact: true` and set `victim.burnUntil`.
    5. `ember_banner` consumed `usedEmber` per target inside `strike()` (so AoE `sweep`/`volley` only boosted target #0) and triggered on basic-attack `flask` splash instead of `cauldron` — fixed via per-cast `consumeEmber(u)`.
    6. `charge` vs `halberdier`: `stopHorse` fired even if the halberdier moved out of range mid-charge, and `spear.energy` stayed zeroed if the charge was cancelled/killed — fixed with range check at impact and energy refund on cancel/out-of-range.
    7. Zombie shove (`shove` pushed & stunned a unit already dealt lethal damage in the same tick's `blows`) — fixed by checking `e.hp + shieldNow - pendingDmgTo(e) <= 0`.
    8. Also aligned `volley`/`cauldron` with `hiddenByMirage` (`mirage_veil`).
  - **Verified:** TLC passed with **0 errors** across all configs (`quicksand`: 23,976 states / 12,928 distinct; `oil`: 33,767 states / 17,683 distinct; `mirror`: 31,974 states / 16,650 distinct; `qcharge`: 313 states / 192 distinct); `pnpm -r typecheck` `4/4` clean; `packages/shared` `38/38` files / `355/355` tests passed (including `invariants.test.ts` `6/6` and `loadoutV12.test.ts` `<=15%` mirror balance).

- **2026-12-20 · Legacy combat (V1–V5, V6x continuous `sim_version: 10`, Siege, Duel), `lab/`, dead V1 shared modules & unreachable V1 client shell removed — Hex Cell (`sim_version: 11/12`) is now the only combat system (branch `feat/m1-arabian-fantasy-gate0`, uncommitted, no patch note: internal dead-code cleanup):**
  - **`packages/shared`:** Decoupled `battle/hex` and `formation/formationV6.ts` from `battle/v6x` and `config/battleSimV6x.ts` (types, terrains, levels, and input validation now live in `config/battleSimHex.ts` and `battle/hex/{types,sim}.ts`). Deleted `battle/{v4,v5,v6x,__golden__,sim,normalize,placement,scenarios,terrain,types}.*`, `config/{battleSimV4,battleSimV5,battleSimV6x,regionField,fortify,garrison,expansion}.ts`, `formation/{formation,formationV5}.*`, `siege/`, `duel/`, `fortify/`, `garrison/`, `army/estimate.ts`, `kingdom/{capitalGrid,blacksmith,startingKingdom,feedback,armyHelpers}.*`, `season/lateGameView.ts`, `raids/warCard.*`, `map/{generateMap,expansion,exposure}.*`, and `round2.test.ts`. Slimmed `config/{battleSim,arena,formation}.ts` and `battle/replay.ts`; `seasonCombatV6` is always `true`.
  - **`apps/server` & `apps/worker`:** Removed legacy V1–V5 arrival, formation, and training-arena routes/code from `services/{march,formations,battles,rooms,clock,aid,train,journal,seasonEnd}.ts` and `app.ts`; every season now runs Hex (`sim_version: 11/12`). Recorded `campaignForBattle` in `completeArrivalV6`. Deleted `combatV{2,3,4,5}.test.ts`, `battles.test.ts`, `formations.test.ts`, `aidClash.test.ts`; migrated all remaining server tests (`march`, `train`, `journal`, `politicsRoutes`, `campaigns`, `diplomacyRoutes`, `pacedSeason`, `combatV6`, `formationsV6`, `coreV6`, `scoreV6`, `rooms`, `share`) to Hex-only units and rules. Updated `apps/worker/src/season/{run,bots}.ts` and `playtest/start.ts` to Hex-only and deleted obsolete `lab/` prototype directory.
  - **`apps/client`:** Deleted `replayV6/{ReplaySceneV6,logPlayback,figureMotionV6}.*`, `arena/`, legacy `formation/*` V1–V5 files, `duel/`, `replay/`, `ui/{catapultArt,cavalryArt,artUpgrades.test,riverArt,visualDemo,ready}.*`, `share/{endings,useShare}.ts`, and the unreachable V1 kingdom shell in `App.tsx` (`WorldMapScreen`, `diorama/`, `map/`, `kingdom/`, `ui/hud/`, `ui/nav/`, `useKingdom`, `ui/{away,moments,MomentNotice,ReturnCard}`, and 16 dead V1 screens). Wired `SeasonMapScreen.tsx` and `SharedReplay.tsx` directly to `FormationEditorV6` and `ReplayPlayerV6` (`ReplaySceneHex`), removed the lobby ruleset selector in `Rooms.tsx`, and normalized ASCII digits in `ruinsCard.ts`, `SeasonMapScreen.tsx`, `loadoutV12.ts`, `ruins.ts`. Client Vite bundle shrank from `470` to `322` modules (`4.68s`).
  - **Verified (100% green across all 4 packages):** `pnpm -r typecheck` `4/4` clean; `pnpm --filter @mamalik/client build` clean (`322` modules); `packages/shared` `37/37` files / `349/349` tests passed; `apps/server` `23/23` files / `200/200` tests passed; `apps/client` `64/64` files / `1,140/1,140` tests passed; `apps/worker` `5/5` files / `13/13` tests passed (**total: 129/129 files, 1,702/1,702 tests passed**).

- **2026-12-20 · Milestone 1 ("Arabian Dawn") Phase 1A+1B implemented & live-verified in Phaser 4 (branch `feat/m1-arabian-fantasy-gate0` off `origin/codex/deploy-playtest` `9091507`, uncommitted):**
  - Hesham approved the Game Director Decision Brief (`decisions.md` 2026-12-20) and Gate 0 390×844 mockups.
  - **Phase 1A (Map, Buildings & Living Animated Sites):** Generated & flood-cutout 6 cohesive Arabian Magical Fantasy buildings (`apps/client/src/season/{capital-b,house,barracks,fort,watchtower,storehouse}.png`, 192×192 capital + 128×128 buildings, 10–37 KB each, turquoise accents for automatic 12-player `dyeBuilding` palette swap), 8 living 12-frame `96×96` animated spritesheets (`palm1`, `palm2`, `site-{farmland,forest,quarry,iron_mine,gold_vein,pasture}.png` with wind-sway, twinkling gold/iron sparkles, and rising pollen/dust motes; `ENVIRONMENT_FRAME_SIZE = 96`, `ENVIRONMENT_FRAMES = 12`, `ENVIRONMENT_FPS = 8`), and 5 seamless 256×256 painterly biome ground textures (`apps/client/public/assets/map/biomes/biome-{plains,lush,forest,desert,mountain}.png`). Wired `loadArabianBiomes` + sandstone coastal cliffs in `mapGround.ts`, updated `WORLD` palette in `ui/kit/theme.ts`, tightened capital (`0.38`) & house (`0.34`) scale so sites/stars stay clear when zoomed out, and added pulsing warm lantern glow on capitals in `SeasonMapScene.ts`.
  - **Phase 1B (UI 9-Slice Chrome):** Built 14 pixel-aligned Arabian Brass/Cedar/Gilded-Parchment/Gem 9-slice UI sheets in `apps/client/public/assets/ui/arabian/` with 2px cell edge extrusion (eliminating WebGL bilinear seam lines) and dark-cedar `SpecialPaper.png` contrast, wired via `apps/client/src/ui/tsAssets.ts`.
  - **Milestone 1 Gameplay Core (`packages/shared`, verified 2026-12-20):**
    - **3-Era Pacing:** `config/eras.ts` + `season/eras.ts` (`resolveSeasonEra` scaling proportionally to 7d/14d/21d; Era 1 starters `سند، صخر، وتر، برق`, Era 2 unlocks `هدّام، شعلة، بلسم` + Traps/Relics + bottom-half `+1` comeback charge, Era 3 opens Contested Shrines).
    - **Banked Expedition Charges & PvE Hex Ruins:** `config/ruins.ts` + `season/ruins.ts` (lazy `computeExpeditionCharges` cap 2, `+1/12h` for Rule 3 parity; 3 deterministic Hex puzzle archetypes `phalanx_tomb`, `wind_spire`, `djinn_crucible` with full enemy intel and traps).
    - **`sim_version: 12` (1 Trap + 1 Relic):** `config/loadoutV12.ts` + `battle/hex/{types,sim}.ts` + `effectV6.ts` (`sim_version: 11` frozen byte-for-byte when no loadout passed; 3 conditional Relics `mirage_veil`, `iron_tether`, `ember_banner` and 3 single-use Defender Traps `quicksand_sigil`, `oil_rune`, `mirror_ward` with deterministic `HexEvent` records).
  - **Milestone 1 Gameplay Client Slice (`apps/client`, verified 2026-12-20):**
    - Added Phaser-only `apps/client/src/season/ruinsCard.ts` + `ruinsCard.test.ts` and wired `الأطلال والعصور` into `SeasonMapScreen.tsx` + `seasonNav.ts`: displays live 3-Era state & countdown, banked Expedition Charges (`2/2`, `+1/12h`), unlocked Relic picker, and instant PvE Hex Ruin puzzles (`قبر الكتيبة`, `برج الرياح`, `بُوتقة الجن`) launching `simulateCombatHex` (`sim_version: 12`) straight into `ReplayPlayerV6`.
    - Removed AI video experiments (deleted LTX-Video & Wan 2.2 weights per owner decision; crisp FLUX static sprites + Phaser Clash-style living layers: twin gate flames, pulsing lantern, chimney smoke, GPU palm sway, villagers/guards, birds, cloud shadows).
  - **Claude `a63291d` review fixes applied & verified (2026-12-20):**
    - Eliminated ground tile repetition via high-pass homogenized painterly biome textures + sunlit non-repeating macro washes and organic feathered biome borders (`organicTrace` + `blur(8px)`) in `apps/client/src/season/mapGround.ts`.
    - Upgraded `RUIN_PUZZLES` (`packages/shared/src/config/ruins.ts`) from 6–7 to 10–12 guardian tactical puzzles (`phalanx_tomb` 10, `wind_spire` 11, `djinn_crucible` 12).
    - Tightened `loadoutV12.test.ts` to test a symmetric ~50% mirror base (`defenderEdge: 1.0`) across **both** attacker & defender relics AND all 3 traps (`quicksand_sigil`, `oil_rune`, `mirror_ward`) at `≤ 15%` max swing (`21/21` tests passed; `4/4` packages `tsc` clean).
    - Verified live at `390×844` (`http://127.0.0.1:5205/?playtest=bot1`): calm non-repeating ground, crisp buildings/sites/palms, 0 console errors, 0 failed network requests.
  - **Open:** Server DB migration + persistence endpoints for Era unlocks, banked Expedition Charges, cleared Ruins, and `sim_version: 12` PvP loadouts; real-phone RTL/touch check + GPU VRAM measurement (`≤122 MB`); patch note before merge to `codex/deploy-playtest`.

- **2026-12-20 · Hex primary combat system (`sim_version: 11`) + remaining 3 characters (branch `feat/hex-remaining-characters` off `origin/codex/deploy-playtest` `37e5cb2`, worktree `.claude/worktrees/hex-remaining-characters`, uncommitted):**
  - **Hex lab (`lab/cell-combat/`):** Added remaining 3 V6 fighters (`haddam` / هدّام, `shoela` / شعلة, `balsam` / بلسم) to `config.ts`, `sim.ts`, `view.ts`, `build.ts`, `formations.ts`, `page.html`, `why.ts`, `sim.test.ts` with grounded rig + sprites embedded in `dist/index.html` (`2.11 MB`). Verified: `npx tsc --noEmit -p tsconfig.json` clean; `node --test sim.test.ts motion.test.ts` `19/19` passed (900 random 7-character battles + 27,000 mirror fights within 45–55%).
  - **Primary production simulator (`sim_version: 11`):** Added `packages/shared/src/config/battleSimHex.ts` (`BATTLE_SIM_HEX`, 7×10 hex board, all 7 `V6xType` roles, levels 1–4, 1.10 defender edge, symmetric terrain modifiers) and `packages/shared/src/battle/hex/{types,sim,index,combat.test}.ts` (`simulateCombatHex`, `HEX_DEPLOY_CELLS`, `worldToHexCell`, `hexCellToOwnFrame` — zero DB migration needed, existing saved formations map cleanly onto the 7×4 hex deploy zone). Added `isCombatHexLog` / `isAnyCombatV6Log` (`effectV6.ts`) and allowed all 28 hex deploy cells in `insideZoneV6` (`formationV6.ts`).
  - **Server & worker:** Wired `apps/server/src/services/march.ts`, `previewV6.ts`, `battles.ts`, `journal.ts`, `apps/worker/src/season/run.ts`, and `apps/server/src/arrivalV6.test.ts` to run `simulateCombatHex` (`sim_version: 11`) for `combatV6` seasons while keeping `sim_version: 10` logs readable.
  - **Client (Phaser):** Added `apps/client/src/replayV6/ReplaySceneHex.ts` (full Phaser 7×10 hex replay scene using V6 character atlases, terrain ground, status/skill VFX, RTL Arabic callouts, and `resultCardV6`), wired `ReplayPlayerV6.tsx`, `ArenaPlayer.tsx`, `resultV6.ts`, and `ReplayDemoV6.tsx` (`?replayv6=battle`), and added the 7×4 hex grid overlay to `FormationSceneV6.ts`.
  - **Verified:** `pnpm -r typecheck` (`shared`, `server`, `worker`, `client`) `4/4` clean; `pnpm --filter @mamalik/client build` passed (`470` modules, `5.08s`); focused V6/Hex Vitest suite `8/8` files / `106/106` tests passed (`hex/combat`, `v6x/combat`, `formationV6`, `draftV6`, `replayV6`, `figureMotionV6`, `arrivalV6`, `coreV6`).
  - **Open:** Real-phone & browser visual check of `?replayv6=battle` and the 7×4 hex formation board, live/playtest season check, and owner authorization to commit/merge/push to `origin/codex/deploy-playtest`.

- **2026-12-20 · Owner-authorized deploy branch merge.** Pushed `fde7195` from `codex/merge-hex-motion` to `origin/codex/deploy-playtest` and verified the remote ref. This supersedes the local-only status of the V6 motion and Hex entries below. V6 remains the client replay. Hex is a standalone lab, not the production simulator. Next check the merged replay on a phone and confirm hosting separately.

- **2026-12-20 V6 weight, spacing and cavalry** — Continued locally in the same uncommitted footwork tree below. Compare Downloads/Mamalik-impact-review.mp4 (previous footwork left, new right, then 3× slower details) and Mamalik-forest7-impact.mp4. Next check on a real phone. No sim changes or deployment.

- **2026-12-20 V6 replay footwork** — Local uncommitted `codex/v6-footing` at `../Mamalik-footing`, based on deploy `5ccad40` plus a copy of the unmerged Claude motion work below. Its comparison MP4 matched the owner's file byte for byte. Client only. Client typecheck and pnpm exec vitest run apps/client/src --testTimeout=20000 passed (1514/1514). Rendered the 26.8 s battle and a normal/half-speed comparison under Downloads (Mamalik-forest7-footwork.mp4 and Mamalik-footwork-comparison.mp4). Next check the forest-7 comparison on a real phone, especially fast turns and horse charges. No merge or push.

- **2026-12-20 · Hex motion transfer, lab only.** Continued in `../Al-Mamalik-cell-lab` on `lab/cell-combat` (5ccad40, uncommitted, no push). Run `node build.ts` in `lab/cell-combat`, open `dist/index.html`. Downloads/Mamalik-Hex-comparison.mp4 compares the previous lab on the left and new motion on the right, followed by three slow details. Mamalik-Hex-after.mp4 is the new battle alone. Next check the guarded flank on a real phone. No production or rule changes.

- **NEXT 2026-12-20 · cell-combat motion round plus fewer, heavier blows, lab only (same branch and folder, uncommitted).** Hesham disliked the lab animation, then asked for the motion round together with three rule experiments; none is approved for production. Motion (same sprites, log untouched, `view.ts`): victims recoil away from the blow, the second `hit` frame is used, wind-up/snap/hold timing, body leans towards the real target, walks ease over several cells, drawn cuts/thrusts/arrows/dust, the field darkens and slows around a charge, shove or spear stop, words and numbers only for those moments; the team disc under each fighter is now a hollow ring (Hesham's request). Rules (`config.ts`): about double damage and cycle with seeded jitter; skills use a charge filled by landing and taking blows (`energy`; archers are the only type not starting ready); taunts and volleys wait for the running big moment (`stage`; a charge or shove does not wait). The previous rules stay as `V1`, with logs hash-identical to before the round. Simulated, 8 match-ups, 500 fights each, old to new: blows per second 10.9 to 5.2, volleys 13.3 to 4.7, big moments per fight 24 to 13, big moments starting during another 73% to 13%, length 20.1 to 22.5 s. Attacker wins: open flank 87 to 85, spear on it 50 to 53, wedge v light centre 77 to 66, line v light centre 63 to 56, wedge v deep 43 to 48. Open: massing pays less than before (gap 14 to 10 points), archer preset still weak, leader at 5 s wins 70%, 16% of half-seconds have no blow (was 6%). Missing art seen: shove and knock-back, sideways/straight attacks, a dizzy pose. Checks: 13/13 tests, mirror presets 49-51% over 3000, strict tsc clean, page clicked at 360/390/1200 px, about 60 fps on this PC. Run `node pace.ts`, `node fair.ts`, `node build.ts`. Not tested: real phones, friends, fun. Exact next step: Hesham watches before/after and decides on these rules and the missing art.
- **2026-12-20 · cell-combat centre breakthrough, lab only (same branch and folder, uncommitted).** Hesham fixed the `charge` horse (ride plus final charge) as the lab baseline; this is not production approval. The earlier "centre fails" result came from a scenario whose defender had no thinned centre. New scenario, 500 fights, 4 shields/4 spears/4 archers each: wedge v light centre 71% against 51% for the same men in a line, before any new rule. Candidate rule added (`CFG.push`, not approved): a shield with a comrade on foot behind him shoves back a footman who has none and takes his cell. With it: wedge v light centre 77%, line v light centre 63%, wedge v two-deep wall 43%, horses v wedge 94%; first shove about 4 s. The push makes the break visible; it does not raise the value of massing (gap 20 points without, 14 with) and lowers the open/guarded flank pair from about 95/55 to 87/46. Tried and removed: line keeping, going straight for archers, surround bonus, focus fire, depth bonus, shock on death. Still open: infantry reaches the archers while the front still fights in only 14% of wedge fights; leader at 5 s wins 68%; archer preset weak. Checks: 12/12 tests, mirror line v line 49.0% over 2000, strict tsc clean, page clicked at 360/390/1200 px. `frames` in `measure.ts` ignored charge moves before this fix; no figure above uses it. Run `node breach.ts`, `node scenarios.ts`. Not tested: real phones, friends, fun. Exact next step: Hesham plays wedge v light and deep centre and decides on the push.
- **2026-12-20 · cell-combat horse round done, lab only (same branch and folder, uncommitted).** Hesham approved a small round: three horses (`leap`, `flank`, `charge` = ride round the flank plus a short final charge) on five scenarios, same seeds. New lab rules, none approved: the horse waits for infantry contact (max 4 s) and takes the cheapest route to an archer, a spear stops him only while it is not trading blows, infantry placed in the last two rows keeps its post while enemy horses live. Simulated, 200 fights, attacker wins / horses stopped: `charge` open flank 95%/11%, one spear moved to that flank 53%/57%, spear on the wrong flank 90%/47%, one archer moved one cell 95%/9%; `leap` is stopped 94% even on the open flank. The archer preset no longer dominates (attacking the other three: 97-100% with `leap`, 13-27% with `charge`) with no change to archer numbers. Leader at 5 s wins: 86% leap, 62% flank, 70% charge. Failed: centre breakthrough; massing men in the middle wins no more than spreading them (22% v 21%), lane preference was tried and removed. A 9-column board did not change the conclusions. Checks: 11/11 tests, strict tsc clean, page clicked at 360/390/1200 px. Run `node scenarios.ts`, `node horses.ts`, `node why.ts`. Not tested: real phones, friends, fun. Exact next step: Hesham plays and picks a horse; then the centre breakthrough.
- **2026-12-20 · cell-combat prototype built, lab only (branch `lab/cell-combat` off `5ccad40`, worktree `../Al-Mamalik-cell-lab`, folder `lab/cell-combat/`, uncommitted, not pushed).** Hesham asked for a new simulator prototype instead of repairing V10. 12 v 12 on a 7x10 hex board, 4 types (sanad, sakhr, barq, watar), one fighter per cell, committed steps and blows, damage only at impact, horses leap first, no levels, orders, terrain or defender edge. All numbers are lab values, none approved. Simulated, same 3/3/2/4 mix, 200 fights: after contact infantry has an enemy in reach 86% (V10 40%), moves 16% (V10 64%), reverses 1.1/min (V10 11.7); fights with no lead change 32% (V10 75%, 71% without defender edge). Open: lopsided match-ups still have no swing (89-100% no lead change), layout decides a lot (same 12 fighters win 0-100%, SD 30), the archer-heavy preset is nearly unbeatable without many horses. Checks: 9/9 `node --test sim.test.ts`, strict tsc clean, mirror fights 48-51%, page clicked through at 360/390/1200 px. Run: `node build.ts`, then open `dist/index.html`; `node measure.ts`, `node tune.ts`, `node fair.ts`. Not tested: real phones, friends, fun. Exact next step: Hesham plays it and decides whether to continue to the other three types.
- **V6 integration step 1 (2026-12-19, branch `claude/v6-production-sim-5e5cc2`, not pushed; the "V6 integration plan" entry itself is not in this branch's copy of the file):** Combat V6 sim promoted to production in `packages/shared`: `battle/v6x/combat.ts` (`simulateCombatV6`, validated input, per-side per-type start/remaining/lost, survivors with HP share, compact log), `sim_version` 10, `defenderEdge` 1.10 on everything the defender deals, timeout winner = larger remaining HP share (tie defender). Shared only; no server/worker/DB/client change. Balance numbers untouched. Shared tsc and client tsc clean; V6 tests 37/37.
- **V6 integration step 2 (2026-12-19, branch `claude/v6-units-levels-5f75e1`, not pushed, no patch note: V6 is not playable yet):** data model only. `combatV6` season flag (exclusive with V2..V5; `seasonCombatV6`, server `seasonIsCombatV6`, rooms settings, client `ruleset.ts` `'v6'` + lobby chip). New `StoredUnitId` / `ALL_STORED_UNITS` (= `ALL_SIM_UNITS` + shieldbearer, halberdier, sapper, hakim) in `config/v6Units.ts`, which also holds the id <-> Arabic name map, `V6_TRAIN` and `V6_UPGRADES`; `SimUnit` stays the legacy set so V2-V5 sims are untouched. Migration `20261219120000_combat_v6_units_levels.sql` (NOT applied anywhere): widens the unit CHECKs, adds `kingdom_unit_levels` and `unit_upgrades`. `POST /rooms/:id/units/upgrade`, `GET /rooms/:id/units/levels`, `unit_upgrade` scheduled event. Training in a V6 season accepts only the 7 V6 types (V6 numbers); old seasons refuse the 4 V6-only ids. **All training/upgrade numbers and the start level 1 are PROPOSALS awaiting owner approval.** Not done: upkeep for swordsman/archer/cavalry still uses the old table in a V6 season; no formation, arrival or client level screen (steps 3-9). Checks: tsc clean x4; vitest shared 820, server 218, worker 13 pass; client 1428/1434, only `mapMountains` times out at 5 s under load (passes with a longer timeout; unrelated).
- **V6 integration step 3 (2026-12-19, branch `claude/v6-formations-03ba1f`, not pushed, no patch note: V6 is not playable yet):** formations and troop placement, shared + server only. `formation/formationV6.ts`: up to 12 fighters `{unit, x, y, stance?, priority?}` in the side's own deploy frame (= the defender's world frame, integers x 0..100 / y 0..200; the attacker is the same numbers turned 180 degrees), validate / `autoFormationV6` (front shield-axe-spear, flank cavalry, back archer-naffat-hakim on the prototype 3x4 slots) / `fitToGarrisonV6` / `toCombatV6Side` (kingdom levels) / templates (`share` = 1 / slots of that unit; expanding = fit) / `*Any` schemas now live there. Reserve rule: a V6 barracks holds at most 18 (refused with `garrison_full` at training and troop moves, counting queued training and walkers); the formation is up to 12 (placed fighters kept, then filled in the roster's mix), the rest (up to 6) is the reserve and does not fight. Attack army at most 12 (`army_too_big`), V6 ids only in V6 seasons and old ids refused in them, no home-guard levy in V6, V6 upkeep table in V6 seasons (`upkeepPerHour(..., combatV6)`). Server: `services/formationsV6.ts` plus dispatch in `formations.ts`, `march.ts`, `train.ts`, `freeArmies.ts`, `upkeep.ts`; `resolveRegionDefenceV6` / `resolveArmyAttackV6` ready for step 4. Migration `20261219130000_combat_v6_formations.sql` (NOT applied) widens the x/y CHECKs to 100 x 200. V6-only ids march and carry like the same-role old unit (PROPOSED). Open: bandit garrisons in V6 seasons, army return/arrival into a full barracks, battle resolution (step 4), client editor (step 7).
- **V6 integration step 4 (2026-12-19, branch `claude/v6-arrival-073477`, not pushed, no patch note: V6 is not playable yet):** battle resolution on arrival, server + shared only. `completeArrivalV6` in `march.ts` (dispatched from `completeArrival` in a `combatV6` season): attack = `resolveArmyAttackV6` (<=12), defence = region's 12-slot formation (reserve does not fight), terrain via `v6BattleTerrain` (plains/pasture/ruins/great_citadel -> plain, gold_mine/mountain -> mountain, forest, river; unknown -> plain), fresh secret seed, `simulateCombatV6` once, `battles` stores sim_version 10 + seed + compact log. Losses per fighter from `byType`. Attacker occupation: defender's survivors + reserve retreat to the nearest connected own region with room under 18 (BFS through own land; what finds none is lost, counted in `battles.effect.lostInRetreat`); attacker survivors garrison (cap 18). Defender win: survivors and reserve stay, the next formation refills from them. A region with nobody in it is a walkover (no battle row/log). Protection (written in GDD: after ANY battle, whoever won): new `regions.protected_until` = fight + 1 h; an army arriving earlier is rescheduled to the end (night truce still applies). Fatigue SKIPPED (not written anywhere). Return cap: `completeReturn` fills home then nearest connected own regions up to 18; the rest stays home as a standing (free) army, never lost. Bandits: `banditsToV6` maps levy/swordsman/spearman/archer/healer -> shieldbearer/swordsman/halberdier/archer/hakim and scales to 6..18 single fighters (PROPOSED scaling, 2.5 men per fighter). Read-only `POST /rooms/:id/preview-v6` (`services/previewV6.ts`): my region/army formation vs a comp or a scouting-report estimate, <=20 throwaway seeds, 6 calls/min per player, writes nothing. Migration `20261219140000_combat_v6_protection.sql` (NOT applied). Tests: `apps/server/src/arrivalV6.test.ts` (11). Open: protected core (5), objectives (6), client replay/preview UI (8), `arrives_at` of a delayed army is not moved on the map.
- **V6 integration step 5 (2026-12-19, branch `claude/v6-protected-core-f53f15`, not pushed, no patch note: V6 is not playable yet):** protected core, server only. Migration `20261219150000_combat_v6_core_regions.sql` (NOT applied) adds `regions.core_of_kingdom_id`; `startSeason` (`rooms.ts`) sets it on the capital + 2 starting regions of every kingdom (all seasons; only V6 reads it). `isCoreRegion` (`arrivalV6.ts`): flagged and still owned by that kingdom, or a kingdom's capital. In `completeArrivalV6`, an occupy march that wins on a core region never occupies: it reuses the raid loot rule (`lootPlan`, 20% of stock, capped by carry capacity) and goes home with it; defender losses apply, survivors and reserve stay (no retreat), 1 h protection still opens, `battles.effect.core = true`. `targetIsCore` added to the march start response and `previewMarch` (V6 seasons only). Capitals never move in code, so the core stays the original three regions (**needs approval if a future new-capital rule moves them**). Step 6 must know: core regions are ordinary owned land for the land score today, and a core can still be looted every battle (loot has no per-target cooldown beyond the 1 h protection). Tests: `apps/server/src/coreV6.test.ts` (5). Checks: tsc clean x4; vitest shared 839, worker 13, client 1434, server 245 pass.
- **V6 integration step 6 (2026-12-19, branch `claude/v6-objective-score-eceed8`, not pushed, no patch note: V6 is not playable yet):** objective scoring + 4 h core loot shield, shared/server/worker, numbers approved by Hesham today (`docs/decisions.md`, GDD §12 V6 table). Shared: `SCORE_V6` (config/points.ts), `season/scoreV6.ts` (land 10 x sqrt, objective points, x1.5 vs rank 1 on ranked wins only, game-day keys, 22:00 / 23:59 reading times, `rankScoresV6`). Migration `20261219160000_combat_v6_score.sql` (NOT applied): `score_events` ledger (unique season+player+slot+day; treaty keep and betrayal win share slot `treaty`) and `kingdoms.core_loot_shield_until`. Server `services/scoreV6.ts`: `awardObjective`, `rankingV6`, `awardBattleObjectives` (called from `completeArrivalV6`, ranks read BEFORE the battle), `daily_score` event (hold 22:00 Cairo + pact reading 23:59, self-rescheduling, seeded at V6 season start). `gatherRanking` (journal + season end) uses land + 100 + ledger in V6 seasons. Shield: a core loot sets 4 h; inside it the attack still fights, no loot (`effect.lootShielded`). Key sites: 3-star resource sites outside any core (V2 maps store no citadel terrain). Betrayal = treaty `betrayed` by the attacker and this is the first battle vs the ex-partner after it (same as season end). Vassals are not in code, so every capital gets 100. Tests: shared `scoreV6.test.ts` (11), server `scoreV6.test.ts` (12, 5x in isolation green). Open: client score display (later steps), whether the x1.5 should also cover repel/betrayal, 3-star key-site definition and the 12 h pact rule need owner nod.
- **V6 integration step 7 (2026-12-19, branch `claude/v6-formation-editor-7abe15`, not pushed, no patch note: V6 is not playable yet):** client formation editor for `combatV6` seasons, Phaser only. `rules.ts` `isCombatV6` (set from the lobby view in `Rooms.tsx`); `formation/editorFor.ts` routes V6 / V5 / older editors. New `FormationSceneV6.ts` (corner deploy zone of the diagonal field cut at depth 95, <=12 fighters as drawn placeholder tokens with kingdom-level badge since the V6 character art is not in the repo, 6-slot reserve strip, terrain chip with the two arrows, 3 footer buttons: save / auto / `جرّب`), `FormationEditorV6.tsx` (host: draft, `v6api.ts`, template sheet with save-as / apply / update / delete up to 5, preview), `draftV6.ts` (drag/bench/swap/auto/template logic over the shared `validateFormationV6` etc., 14 tests) and `editorRouting.test.ts` (4). Region card opens it for defence; march and standing-army flows open it for attack (`SeasonMapScreen` builds `AttackSourceV6`; march drafts keep `{kind:'fighters'}`). Preview saves first (server tests the SAVED formation) then shows the win %; no armyId yet (march still being planned) = hint instead; enemy is the target's scouting report for a standing army, otherwise a mirror of my own comp. Left out: stance/priority, linking a region to a template (apply copies it into the draft), barracks shortcut from the empty state. Dev demo: `?formation=defence|attack&combat=v6[&terrain=forest|mountain|river][&roster=small]` runs against a stubbed fetch. Checked at 360x800 and 430x932 in the preview pane (drag, bench, reserve to field, refused drop flash + toast, save, preview, template save/list); Arabic text did render in the pane this time but still needs a real phone. Checks: client tsc clean; vitest 1451/1452 (only `mapMountains` fails, known flaky); shared/server untouched.
- **V6 integration step 8 (2026-12-19, branch `claude/v6-replay-79cd90`, not pushed, no patch note: V6 is not playable yet):** client replay, result card, inbox walkover and V6 score display. `replayV6/`: `logPlayback.ts` (pure: interpolation between the 400 ms frames, walk bob from distance walked, projectiles / skill rings / zones / death remains 2.5 s / hit flashes / melee lunges as `momentsAt`), `ReplaySceneV6.ts` (Phaser: diagonal field red top-left and teal bottom-right, step 7 placeholder tokens with side rings, HP + mana bars, status dots, terrain banner intro, 80 ms hit-stop on deaths and skill casts, winner beat, result card in-scene, controls play/pause, x1/x2, skip, 52 px targets), `ReplayPlayerV6.tsx` (mount + share), `resultV6.ts` / `scoreViewV6.ts` (card and score text), `terrainInfo.ts` (names/colours moved out of `FormationSceneV6`), `ReplayDemoV6.tsx` (`?replayv6=battle|score`, DEV only). `ArenaPlayer` routes `sim_version` 10 to it; older versions unchanged. Shared: `battle/effectV6.ts` (`effectLinesV6`, `objectiveLinesV6`, `isCombatV6Log`), `publicEffect` now keeps `core`, `lootShielded`, `retreated`, `lostInRetreat`; `BattleReplayView.objectives`; inbox battle data has `battleId: string | null` (walkover = "اتاخدت من غير معركة", no replay button) plus the V6 flags, which `completeArrivalV6` now writes; `ScoreV6View` + `todayObjectivesV6`. Server (thin reads): `getReplay` adds the viewer's ledger points for that battle; the season map adds `scoreV6` (land / capital / ledger, today's four slots, leaderboard) in V6 seasons, shown in the season card ("أهداف النهارده"); `preview-v6` accepts an inline unsaved attack draft (`mine.fighters`, <=12, zone checked, read-only) so a march being planned can be previewed. Left out: journal rows still show the old line (journal reads `battles` only, so a walkover never appears there), the HUD pill has no points yet, stance/priority. Checked in the preview pane at 360x800 and 430x932 (intro, mid-fight, end beat, card with core/retreat/objective lines, score list); Arabic text drew; needs a real phone. Checks: client tsc clean, vitest all pass (new `replayV6.test.ts` 20); server tsc clean, vitest 30 files pass (`scoreV6` and `arrivalV6` extended); shared 849/850 (one V5 600v600 timing test failed under load, unrelated).
- **V6 integration step 9 (2026-12-19, branch `claude/v6-training-ui-60b63f`, not pushed, no patch note: V6 is not playable yet):** client training and upgrade UI, no server change. In a `combatV6` season the region sheet's training tab is `season/trainCardV6.ts` (older seasons keep `trainCard.ts`; `TrainUi.v6` switches it): load bar `N / 18` (garrison + queued/running + troops walking in, the same sum as the server's `garrison_full`), 4-per-row grid of the 7 types (token, Arabic name, kingdom level), selected-type card (role line, level pips, cost, time, upkeep per fighter), stepper, "كمّل لـ 12" / "كمّل لـ 18" that respect queued and incoming troops, train button with the refusal written under it (barracks full, queue full, short of which resource), live queue with countdown and cancel. Unit upgrade is a separate modal sheet (`season/upgradeCardV6.ts`, opened from the training tab and from the capital's army tab): 7 rows with pips (next level ghosted), next cost and time, "+9% تقريبًا", running row with countdown, the rest dimmed with the reason, max row done. One levels source `formation/levelsV6.ts` (store + `refreshLevels`) feeds the training tab, the upgrade sheet and the formation editor's badges; the screen refreshes it on open, after an upgrade order and when the running upgrade is due. Pure rules in `season/trainV6.ts` (test `trainV6.test.ts`, 18). `drawFighterToken` moved to `formation/fighterToken.ts` (re-exported by the editor scene). `v6api.levels` now returns the running upgrade, `v6api.upgrade` added. DEV demo `?trainv6=1[&sheet=upgrades&load=empty|mid|full&poor=1&running=0]`. Checked in the preview pane at 360x800 and 430x932 (fill to 12, train, queue, full barracks, short rows); Arabic drew, needs a real phone (bidi of numbers with "/", "+", "%" and "،"). Left out: counters/matchup hints on the type cards, upgrade completion push/toast, no unit art (placeholder tokens). Checks: client tsc clean, vitest 106 files / 1490 tests pass.
- **V6 released to live (2026-12-19, owner authorized "طبّقهم"):** steps 1–10 and the march fixes are fast-forwarded on `codex/deploy-playtest` (`0c23385`). The five V6 migrations were applied in order to live Supabase `sssmxfuakzooxovzkaju` (`combat_v6_units_levels`, `combat_v6_formations`, `combat_v6_protection`, `combat_v6_core_regions`, `combat_v6_score`); verified after apply: all five recorded, `regions.core_of_kingdom_id`/`protected_until`, `kingdoms.core_loot_shield_until`, and tables `kingdom_unit_levels`/`unit_upgrades`/`score_events` exist. No season was active at apply time. Note: the deploy pushes reached live before the migrations, so season creation could have failed in that window (no season was created). Not yet checked: API/worker rollout health, creating a V6 room through the lobby, Arabic on a real phone. Open: balance concern that `key_hold` dominates V6 points (bot evidence only); 7 visual-language proposals await approval.
- **V6 figure motion (2026-12-20, branch `feat/battle-motion-polish` off deploy `5ccad40`, worktree `.claude/worktrees/battle-motion`, uncommitted, not merged; owner reported that soldiers shake "as if dancing" while standing and that motion feels rushed):** client only, sim and results unchanged. Observed causes: the 4 idle drawings differ in head, shield and weapon position and looped at 8-11 fps; walk legs ran at a fixed 12 fps even for a slow creep; the swing started on the hit event, so the blow was drawn about 200 ms after the damage; every skill and death froze the whole replay 80 ms; back-view art natively faces left but was mirrored as if it faced right, so attackers turned away from the enemy. Now `replayV6/figureMotionV6.ts` (pure) builds smoothed paths, distance-driven steps, facing, poses and hit reactions from the log. Six fighters stand and walk from one drawing cut into body + legs (`rig.webp`, `scripts/build-rig.py`): still feet, slow breath, planted steps. Barq keeps his 6 gallop drawings, paced by distance. Wind-up is drawn before the event so contact meets it; fighters look at their target; a hit is a 60 ms flash on the body plus a small recoil instead of a white disc; only deaths, sweep and charge slow the replay (0.3x for 80 ms, no freeze); victory is one held pose. Removed `actionsAt`, `lunges`, `walkMs`. Verified: client tsc and build clean; vitest `replayV6` 33/33 (with `formation` and `ui/panel` 115/115); seen at 390x844 in Chrome in `?replayv6=battle` (forest-7, river r2 incl. the end card), no page errors, about 0.25 ms per render and 60 fps on the PC. Local comparison video (ignored): `art-src/motion-before-after.mp4`. Open: real phone check; owner review.
- **V6 replay smooth motion (2026-12-19, branch `fix/v6-replay-smooth-motion` off deploy `73e9d86`; owner reported choppy character motion and asked to fix it; fast-forwarded to `codex/deploy-playtest` `e4027b6` on owner's "ادمجه" 2026-12-19):** client only, sim and results unchanged. Cause measured in `?replayv6=battle&terrain=forest&seed=forest-7` by rendering every 40 ms: `logPlayback.ts` treated any move over 6 units between the 400 ms frames as a teleport, but V6 units walk 16-32 units/s (6.4-12.8 per frame), so normal walking was drawn as 22-26 px hops (193 in that battle) alternating walk/idle every 400 ms. Fixes: teleport threshold `TELEPORT_STEP` 90 (above the 80-unit Barq charge); paths are cubic Hermite curves through the frames with tangents zeroed at starts, stops and turns (no overshoot); a one-frame stop inside a walk keeps walking (`Track.walkFrom`); the walk clip runs at its own 12 fps from the start of the walk (`walkMs`) instead of 140 ms per unit walked (legs ran 2.4x); a hit while walking keeps the walk (flash only); the death clip starts at the death event with the same feet offset (death hops 20 -> 1). After: hops 193 -> 12, and those 12 are Barq charges moving 12-16 px per 40 ms, not jumps; walk clip 11.9 frames/s. The Playwright screen recording itself repeats ~20% of frames, so the comparison video was rendered frame by frame at 25 fps and sent to Hesham. Verified: client tsc clean, client vitest 107 files / 1504 tests (replayV6 24/24 incl. new smooth-walk tests). Not checked on a real phone.

- **V6 character art in the training tab and upgrade sheet (2026-12-19, branch `feat/v6-art-train-upgrade` off deploy `002926f`; owner asked for it; fast-forwarded to `codex/deploy-playtest` `993532b` on owner's "ادمجه" 2026-12-19):** client only. `drawFighterToken` now asks the scene for the art when it is missing (`wantCharacterArt`); the pooled `PanelScene` answers with `requestCharacterArt`: it loads the seven atlases once, then redraws the page (after the finger lifts if one is down). So every panel token (training grid, selected-type card, queue rows, upgrade rows) shows the characters; the first open shows the disc for the moment the 1.5 MB loads. Verified: client tsc clean; seen at 390x844 in `?trainv6=1` and `?trainv6=1&sheet=upgrades`. Full client vitest: 4 timeouts under load (`formationScene`, `roomsM4`, `mapMountains`, `seasonM3`) that pass alone with the panel tests (22/22). Not checked on a real phone.

- **V6 character art in the game (2026-12-19, branch `feat/v6-character-art` off deploy `1169cec`, worktree `.claude/worktrees/v6-character-art`; owner asked to start it; fast-forwarded to `codex/deploy-playtest` `5357d7a` on owner's "ادمجه" 2026-12-19):** client only. Codex's seven fighter atlases are in `apps/client/public/assets/v6/characters/` as 1024 px WebP (1.5 MB total, from the 20 MB 2048 px PNG masters in `../Al-Mamalik-barq`). `formation/characterArt.ts` loads them (resets the loader path that `loadTsAssets` sets), makes the red team by recolouring teal pixels once per game, and picks clip frames by time. `drawFighterToken` draws the character on a ground ring when the scene loaded the art, else the old disc, so the V6 formation editor (and the replay legend) show the characters; the training tab and upgrade sheet still show discs because their scenes do not load the art. `ReplaySceneV6` draws each fighter as the character: defender red seen from the front, attacker teal from behind, flipped by facing, walk/idle/attack/skill/hit clips from the new pure `actionsAt` (`replayV6/logPlayback.ts`), the death clip where the fighter fell instead of the cross, victory clip for winners at the end. Verified: client tsc clean, replayV6 tests 22/22, full client vitest 1499/1500 (`mapMountains` timed out under load, passes alone), client build OK; seen at 390x844 in `?replayv6` and `?formation&combat=v6` (drag still works), and a 33 s headless recording of the demo replay was sent to Hesham. Not checked on a real phone or in a live season. Open: art in the training/upgrade sheets, figure size on the field, Hesham's review before merging.

- **V6 march sheet fixes (2026-12-19, branch `claude/v6-march-fixes-da20e7`, not pushed; patch note `2026-12-19-march-v6`):** client only. (1) `املا 12`/`صفّر` chips under the soldiers heading (`fillArmy`: garrison mix, largest remainder, never above stock). (2) V6 has no goal row: one hint line (`v6OutcomeHint`: "لو كسبت هتاخد الإقليم", or "أرض محمية: غنيمة بس" for a capital or when the preview says `targetIsCore`); goal sent is unchanged (`occupy`, or `raid`+`loot` on a capital, which the server requires). (3) Root cause of the stay-home miss: `countTotal`/`stayingHome`/`safeSend` only knew old unit ids, so shieldbearer/halberdier/sapper/hakim were ignored (a shieldbearer-only garrison could not even get a preview); they now use `allUnitsNow()`, and the safe-send default is capped at 12 in V6. Checked at 360x800 and 430x932 in a throwaway stubbed sheet (not committed; the preview pane does not draw the real map). Not run against the live V6 server flow. Tests: client tsc clean, vitest 107 files / 1500 tests.
- **V6 integration step 10 (2026-12-19, branch `claude/v6-playtest-e40d8b`, not pushed; patch note `2026-12-19-combat-v6` added):** leftovers, harness and a real-UI pass. (1) Journal: V6 battle lines name the field, core loot ("وخدت الغنيمة"), shielded loot, a "اتاخدت من غير معركة" section for walkovers (from the attacker's inbox card, no migration) and the day's objective points; client journal card shows the same, battle row taller for the longer line. (2) The season row in the menu shows V6 points after the rank (`seasonMenuSubtitle(..., pointsV6)`); there is no separate HUD score pill in the real season screen (the `scoreLine` HUD in `App.tsx` belongs to the old v1 shell). (3) Patch note says it is for rooms that pick the new battle system, so non-V6 players are not misled. (4) Harness: `--combat-v6` on `playtest:start`, `playtest:season`, `playtest:round`; `season/botsV6.ts` (fill barracks to 18 with 7 types, built-in formation, level upgrades, army of <=12, preview first and skip protected cores unless none is left (40%), accept or propose pacts), `season/reportV6.ts` (V6 numbers). Bugs fixed: cavalry was refused (`unit_unavailable`) in a V6 march (`march.ts`); the unit upgrade sheet opened behind the region sheet (same z-index; `panel-above`); the region army tab and the march setup sheet listed only the old roster (V6 types invisible, so a 12-fighter attack could not be built in the UI; `rosterUnits()`/`allUnitsNow()` now V6-aware, V6 names through `UNIT_NAME`/`UNIT_PLURAL`, stepper capped at 12 in total, V6 garrison card with tokens and "N من 18", old home-guard line hidden). Bot seasons (7 runs, 4-6 players, 21 days, zero 5xx, zero failed events): 0.6-4.2 battles per day, quiet after day ~10 with 4-5 players; occupations dominate, core loots 0-1 per run (1-2 when bots hunt cores: `V6_BOT_CORES=1`), loot shielded 0, walkovers 9-40 per run; objective points are 32-67% of all points and `key_hold` alone is 190-870 of them, land is about 140 of ~1500 (balance concern, not tuned). Real UI checked at 360x800 (and 430x932 for the season sheet and the map): region card, training, upgrade, formation editor, march setup, arrival, replay, journal, season sheet. Not run live: lobby V6 option, inbox walkover card, result card in a live battle (screenshots lag several seconds in the preview pane), Arabic on a phone. Tests: see the step 10 report.
- **Season lengths 7/14/21 and one night truce (2026-12-16, owner decisions in decisions.md), branch `feat/season-lengths-truce` off deploy `39546c2`, worktree `../Al-Mamalik-season-lengths`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-17).** New seasons store `paced: true`: the length sets the economy pace (`SEASON_PACES`, `config/season.ts`) and rules in hours are real hours (`fixedHoursMs`, `time/clock.ts`). No battles between players 02:00–09:00 Cairo (`time/truce.ts`, `planMarchTimes` in `march/march.ts`). The season ends at 22:00 Cairo on its last day. Running seasons keep the old clock; a lobby that has not started becomes a 7-day season; the settings API still takes other lengths or a speed for test seasons (`paced: false`). Lobby shows three length chips; patch note added. Migration `20261216200000_pact_twelve_hours.sql` (12-hour pacts) applied to live `sssmxfuakzooxovzkaju` first. Verified: full suite 2436 passed, 4 skipped, 0 failed (vitest also reported one worker RPC timeout on this loaded machine); `tsc` in 4 packages, ESLint and client build clean; lobby, More menu and shield sheet seen at 390×844 in the local client. Simulated (6 bots, V5, seeds 1 and 2; battles total / against players): 7 days 40/17 and 36/19, 14 days 86/61 and 87/66, 21 days 126/99 and 121/93. The runs list stock over cap (1 to 55 per run); the deploy code does the same (3 at 7 days, 54 at 21, seed 1), so it is not from this change. Bots keep most resources except food at cap in most kingdom-days. Open: the night-truce text on the attack card was not seen on screen (its times are covered by HTTP tests), real phone check, whether friends like 3 real hours after ×8 (about 22 min), and `CLAUDE.md`/`AGENTS.md` still say seasons last 21 days.

- **Market text overlap fix (2026-12-15, owner reported from phone screenshots, branch `fix/market-text-overlap` off `bf1b3e8`, worktree `../Al-Mamalik-market-text`; merge to `codex/deploy-playtest` authorized by owner 2026-12-16):** the buy/sell price in each market card was the row's `value` and ran into the resource name. It is now its own centred line under the row (`season/marketCard.ts`), with a patch note (`2026-12-15-market-text`). Verified: `marketCard` and `updates` tests 15/15, ESLint, Prettier and client `tsc` clean; all four cards seen at 390×844 in the playtest client with no overlap. Open: check on a real phone.
- **Demolish + resource buildings in free slots (2026-12-16, owner decisions in decisions.md; branch `feat/demolish-building` off `bf1b3e8`, worktree `../Al-Mamalik-demolish`; owner approved the button and authorized the live migration and merge 2026-12-16):** `POST /rooms/:roomId/build/demolish` (`demolishSlot` in `services/build.ts`, rule `demolishRefusal` in shared `economy.ts`) empties a slot at once with no refund. `SLOT_PRODUCERS` (farmland, forest, quarry, iron_mine) can be built in free slots at 1-star output. Migration `20261216120000_slot_producers.sql` widens the two `building` checks and must be applied before the new server runs. Client: `اهدم` on each built slot in `regionBuildCard.ts` (outline button, red with a warning line on the second tap), resource buildings in the slot grid, patch note. Verified: typecheck and tests (see below); headless Chrome at 390×844 demolished a storehouse and opened the slot grid, and an iron mine in a slot showed on the map. **Tests:** 2,415 passed, 1 failed (`digits.test.ts`, caused by `agreementCard.ts`, untouched here; same on the deploy head source). **Open:** real-phone check; effect on economy balance not simulated (bots do not build resource slots).

- **Season screen graphics memory cut by about half (2026-12-15, owner asked), branch `perf/season-memory` off deploy `1a094ef`, worktree `../Al-Mamalik-freeze`; client only, no migration; fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15).** Measured in headless Edge (393×780, DPR 3, local 10-player season, textures + renderbuffers, ~22 s after opening): 246 MB → 122 MB, live WebGL contexts 8 → 7; 111–125 MB through pinches, menus and a region sheet. Changes: (1) `mapBake.ts` draws at most 1.25 texels per device pixel (was up to 2×), stays soft during a pinch and sharpens at rest; (2) Phaser 4.2.1 leaks the texture a `DynamicTexture`/`RenderTexture` is created with when its context makes its own, so the bake and the recoloured sheets (`paletteSwapFilter.ts`) are created 2×2 then resized; (3) `stencil: false` in both shared game configs (no masks in the client); (4) the ground is added with `addImage`, not `addCanvas` (no second pixel copy); (5) map strips skip the site art, six unused UI images are no longer loaded, sleeping panel games keep a 1×1 canvas, and the rooms page game is freed 2.5 s after the season opens. Verified: client tests 1432/1433 (the one failure, `digits.test.ts` on `agreementCard.ts`, was there before); `tsc`, ESLint, Prettier on touched files and build clean; before/after map screenshots look the same; arena, V5 arena and formation demos open with no errors. Not checked: a real phone, and how much of the phone's total memory this frees. Patch note `2026-12-15-map-lighter`.

- **Phones froze when the map opened (2026-12-15, player reports: "page has become unresponsive", "System UI isn't responding", black map), branch `fix/mobile-open-freeze` off deploy `64c2768`, worktree `../Al-Mamalik-freeze`; client only, no migration; fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15).** Cause (observed on desktop, likely cause on phones): the river and mountain art (`e5bf6e3`, `64c2768`) painted the ground one pixel at a time with `fillRect` under a coast clip, 100–216 thousand calls per map, which the browser queues on the GPU. New `apps/client/src/season/pixelLayer.ts` writes the pixels in memory and stamps each layer once; `paintGround` uses a CPU canvas (`willReadFrequently`). Measured in headless Edge on a desktop GPU with generated maps, paint + upload: 10 players 7.8 s → 0.16 s, 20 players 14.9 s → 0.31 s. Same picture: 0.04–0.05% of pixels differ by more than 8/255 (edges). Verified: client `src/season` + `src/updates` tests, `tsc`, ESLint, Prettier, build. **Open:** real phones, live rollout. Also measured, not changed: a season screen keeps about 7 live WebGL contexts and about 200 MB of textures.

- **River and mountain regions on the map (2026-12-15, owner chose river look B and asked to ship both together; fast-forwarded to `codex/deploy-playtest`, owner authorized 2026-12-15; client only, no migration):** Branch `feat/river-region-art` off deploy `e144deb`, worktree `.claude/worktrees/river-art`. New `apps/client/src/season/mapRivers.ts` (pure `planRivers`, painting into the ground texture, crossings, drifting wave marks) and `mapRivers.test.ts`; wired in `SeasonMapScene.ts` and `mapGround.ts`, which also tints mountain ground to grey stone. Client only, no server or rule change. Observed in the browser pane at 390×844 on a local season whose view was edited to show an owned river region, a joined pair and a coastal mouth: water moves, buildings stand clear. Measured on 48 generated maps (229 rivers): the water stays at least 34 units from every region centre; in the tightest regions (under a quarter) a building slot can touch the bank or the water's edge, worst 7 units. Mountains: new `mapMountains.ts` (pure `planMountains`, crags painted into the ground texture) and its test replace the old flat plateau; on 24 generated maps (123 mountain regions) each has at least 20 peaks, all clear of the house, sites and roads; building slots were only checked on screen. Patch note `2026-12-15-rivers-mountains` added. Client Vitest 1428/1429 (the failure, `digits.test.ts` on `season/agreementCard.ts`, is in a file this branch does not touch), client `tsc`, ESLint on the changed files and the client build pass. Open: real-phone check; the owner had not seen the mountain captures before the merge. Captures (git-ignored): `art-src/lab/river/`.

- **2026-12-15 Combat V5 healers march with the infantry (owner approved fix A), branch `fix/v5-healer-escort` rebased on deploy `1f9413f`, worktree `.claude/worktrees/relaxed-shannon-b9a907`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); needs the API and worker deploy; no migration.** `actHealer` (`packages/shared/src/battle/v5/sim.ts`): with nobody wounded the healer stays within one footprint of the nearest swordsman, spearman or levy squad; with no infantry left, beside any other ally as before. Log shape and `simVersion` 8 unchanged; stored battles replay from their stored log. Simulated on the demo seeds, battles with no heal (small/normal/big, of 48): 1/8/36 before, 1/0/5 after; win rate against swordsmen of equal cost 43/67/74% before, 41/68/77% after (200 battles each, about ±7 points). Verified: V5 sim tests 22/22 (4 new ones fail on the old sim), typecheck in all packages, ESLint and Prettier on the touched code. Full shared run: 757/757 once, 756/757 on a rerun (the V5 speed test; alone it passes, same time as the old sim); both runs also reported a vitest worker timeout. **Open:** (1) Resolved: the "ends on each squad's last move target" test in `apps/client/src/arena/timelineV5.test.ts` assumed no squad is mid-step when a battle ends; it now requires arrived squads to be exactly on the target and a mid-step squad to be between its two cells (only that test changed; `feat/swordsman-upgrade` also edits this file). That file and the V5 sim tests pass, 31/31. (2) Resolved: rebased on `1f9413f`; before the merge, server tests 201/201, V5 sim 37/37 and the client build passed, and the only other failing test is the older `digits.test.ts`. (3) Repo lint has one older error in `season/buildRing.test.ts`. (4) Check with real players that healing is visible in the replay.
- **2026-12-15 immediate attack warning at departure (owner requested: 3 game hours before arrival becomes ~22.5 real min at ×8 speed, making troop movement to defend impossible), branch `fix/immediate-attack-warning` off deploy `5938630`, worktree `.claude/worktrees/immediate-attack-warning`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** `planMarchTimes` (`packages/shared/src/march/march.ts`) now sets `warnAt: departAt` instead of `settled - realHoursMs(clock, GUARANTEED_WARNING_HOURS)`, so `marchArmy` (`apps/server/src/services/march.ts`) calls `completeWarningFor` immediately when any player-targeted attack is sent (existing `ARMY_WARNING_EVENT` handler kept for any already-scheduled live events; `MIN_MARCH_HOURS = 3` unchanged). `marchCard.ts` now always shows `${owner.name} هيتحذّر أول ما تأكّد الهجوم، ويقدر يعدّل دفاعه.` for all attacks. Patch note `2026-12-15-immediate-warning` added in `apps/client/src/updates/patchNotes.ts`; `docs/GDD.md` (§7, §8) and `docs/decisions.md` updated. Verified: focused Vitest suite (`shared/march`, `shared/clock`, `shared/clash`, `client/marchCard`, `client/updates`, `server/march`, `server/journal`) 7/7 files / 94/94 tests passed; `pnpm -r typecheck` clean (all 4 packages); ESLint on all 7 edited TS files clean; `pnpm --filter @mamalik/client build` clean (431 modules). Open: API/client redeploy confirmation and real-phone check.

- 2026-12-15 `fix/pasture-sheep-scale` off deploy `5674760`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15; client asset only, no migration). Reduced the grazing sheep inside `apps/client/src/season/site-pasture.png` to ~55% size so it fits naturally inside the pen. Verified: `seasonEnvironment.test.ts` 3/3 and `pnpm build` (431 modules) clean.
- 2026-12-15 codex/keep-study off deploy 11ac6ea, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15; client only, no migration). Approved capital (`capital-b.png`) + 5 buildings (`house`, `barracks`, `fort`, `watchtower`, `storehouse`) + owner-approved chunky 40×40 × 48-frame (12fps) animated sheets for 2 date palms (`palm1.png`, `palm2.png`) and 6 resource sites (`site-{farmland,forest,quarry,iron_mine,gold_vein,pasture}.png`) wired via `apps/client/src/season/seasonEnvironment.ts` and `SeasonMapScene.ts`, with patch note (`2026-12-15-capital-art`). Map trees stay on Tiny Swords (`ts:tree:1`–`4`, owner decision). Verified: client Vitest `src/season src/ui/panel src/updates` 37/37 files / 971/971 tests passed (incl. `seasonEnvironment.test.ts` 3/3); `tsc --noEmit`, ESLint, Prettier and `pnpm build` (431 modules) clean; real browser check at 390×844 on `http://127.0.0.1:5198/?playtest=bot1` (zero overrides) confirmed Tiny Swords trees + live animated palms and all 6 sites alongside capital and houses with 0 console/page errors. Open: physical-phone check, reduced-motion check, and Cloudflare Pages rollout confirmation.
- **2026-12-15 market prices by kingdom size (owner asked: stronger kingdoms pay more so weaker ones can come back), branch `balance/market-kingdom-size` off deploy `ce8a6df`, worktree `../Al-Mamalik-market-prices`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** `marketSizeFactor` (`market/market.ts`, `MARKET.sizeFactor`) multiplies buy prices by 0.65–1.5 (owner set the 35% maximum discount) from regions owned against the season average, read live by `services/market.ts`; selling unchanged. The market sheet says why prices differ. Trades send `maxGold` and the server answers `market_price_changed` if a buy rose above it. Patch note added. Verified: 34 files / 986 tests (shared market and config, server market, client season and updates); ESLint, Prettier and `tsc` in all 4 packages clean. Live season, read only: regions 17, 11, 7, 6, 4, 3, 3, 2, 2, 1 (average 5.6) give factors 1.5, 1.48, 1.13, 1.04, 0.77, then 0.65 for the rest. Not checked: the sheet on a phone, effect on play. Deploy order: the API before the client, because an older API rejects `maxGold` and buying fails until it restarts.
- **2026-12-15 patch note rule for agents (owner asked), branch `docs/patch-notes-rule` off deploy `ce8a6df`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15):** `CLAUDE.md` and `AGENTS.md` (How we work) now require an entry in `apps/client/src/updates/patchNotes.ts` with every player-visible change. Docs only, so no patch note.
- **2026-12-15 patch notes screen and old-version alert (owner asked), branch `feat/patch-notes-update-alert` off deploy `97a4173`, worktree `../Al-Mamalik-updates`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); client only, no migration.** New folder `apps/client/src/updates/`. `patchNotes.ts` holds the player-facing notes (newest first): **each deploy players can notice adds an entry at the top with a new `id`**. The "إيه الجديد" sheet opens by itself once per device after an update, and from a row in المزيد and in the rooms home. Brand-new players do not get it. `updateCheck.ts` compares the entry script of the running page with the one in a fresh `/` (at start, on return to the game, every 5 min while visible, and when a lazy file is missing); server-only or docs-only deploys alert nobody. `UpdateNotice.tsx` is a one-row strip under the HUD; a tap reloads. Verified: client suite 1,412/1,413 (the one failure, `digits.test.ts` on `season/agreementCard.ts`, comes from deploy head `97a4173`); typecheck, ESLint and build clean; 390×844 browser: auto-open once, menu row, back gesture, strip over map and sheets, tap reloads; production preview: the strip appeared in an open page after a second build replaced the first. Not checked: a real phone, an installed iPhone app, live Cloudflare. Known limit: copies already open from before this release have no checker, so they first see the alert on the release after it.
- **2026-12-15 attack card explains the army's pace (owner approved after a player complaint), branch `fix/march-card-pace` off deploy `97a4173`, moved onto `7abf259`, worktree `../Al-Mamalik-march-card`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** Complaint: MN3M's marches looked faster than mosha's between touching regions. Observed on live (season `64ca9b66…`, ×8): both follow the same formula. On the same mountain target, armies without catapults took 38.9 min for both players, and mosha's army with 2 catapults took 58.3. The attack preview now returns optional `slow` (`marchDrag` in `packages/shared/src/march/march.ts`, `apps/server/src/services/march.ts`), and the card shows one line when something slower than a foot soldier is in the army: that unit and the arrival without it (`apps/client/src/season/marchCard.ts`). It is not shown in daily-clash seasons or when a returning army is redirected. The defender-warning line now gives real time for the season speed (×8: 23 minutes, was always "3 hours"); daily-clash seasons say the defender is warned at once. **Catapult pace (owner decision 2026-12-15):** `MARCH_RULES.unitSpeed.catapult` 0.6 → 0.75 (`config/march.ts`), so a catapult makes a spearman-paced march 20% longer instead of 50%. Computed at ×8: one mountain road 58.3 → 46.7 min, one plains road 43.8 → 35 min. **Foot pace (owner decision 2026-12-15):** levy, swordsman, spearman, archer and healer all walk at 1 (spearman was 0.9, healer 0.8); cavalry stays 1.2. Against this faster foot pace a catapult now adds 33% (×8 mountain road: 35 → 46.7 min). **Road on the card (owner asked 2026-12-15):** the preview also returns `legs` (`marchLegs`), and the card lists every region on the way with its ground, river crossing, time and the total; daily-clash seasons list the regions without times. Speeds also apply to moves inside own land; armies already marching keep their stored arrival. Patch note `2026-12-15-march-pace` added. Verified: march tests in shared and server, new `marchCard.test.ts`, all workspace `tsc`, ESLint, Prettier and the client build; the card was seen in headless Edge at 390×844 with the garrison and region owners faked in the map response and the preview from the real local server. A two-region road was seen in the same local browser setup; a mountain or river road and the ×8 times were checked by unit tests only. Full suite, with 4 workers: 2,387 passed, 2 failed; the 600 v 600 speed test passed when run alone (a run at full parallelism had 20 failures that did not repeat). The other failure is `digits.test.ts` (`agreementCard.ts` has Arabic-Indic digits), which also fails on the untouched deploy head. Open: that digits failure, a real-phone check, and confirming that server and client are both redeployed.

- **2026-12-15 mixed-resource agreements (owner asked: one deal should carry food, wood and iron together, each with its own amount), branch `feat/agreement-multi-resource` off deploy `df64685`, worktree `.claude/worktrees/agreement-multi`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** A trade agreement now holds `send` and an optional `want`, each any mix of the five resources with a separate amount (`packages/shared/src/agreements.ts`). A whole load goes on one caravan; if one resource is short, the installment is missed and nothing is debited (as before). Offers saved or sent in the old one-resource shape are upgraded when parsed. The sheet (`agreementCard.ts`) toggles resources and shows one amount control per picked resource, starting at 100. Verified: agreement, diplomacy, politics and schema tests 45/45; `tsc` clean in all 4 packages; local 390×844 browser: bot1 sent 200 food + 100 wood + 89 iron for 100 gold, bot2 accepted through the API, both stocks were debited exactly and two caravans left. Not checked: a real phone. Open: deploy API and client together (an old API rejects the new offer shape; an old client cannot show it properly).

- **2026-12-15 gold market rebalance (owner asked: buying too dear, selling too cheap), branch `balance/market-prices` off deploy `ff581a4`, worktree `../Al-Mamalik-market-prices`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** Buy growth 15% → 3% with a cap of 2× base (new `MARKET.buyCap`); sell share 40% → 70%, decay 15% → 3%, floor 1 → 4 (`config/market.ts`, `market/market.ts`). Computed: 20 bundles in a row cost 270 gold (was 1,026) and sell for 106 (was 31). Verified: market tests in shared, server and client 26/26; ESLint, Prettier and `tsc` (shared, server, client) clean. Not checked: the sheet on a phone, effect on a real season. Open: confirm client and API are both redeployed, since the client quotes totals from its own copy of the prices.

- **2026-12-15 smooth borders and tall sheets restored (owner asked: the pixel borders looked bad; full-height sheets were better), branch `fix/smooth-borders-full-sheets` off deploy `171d699`, worktree `../Al-Mamalik-smooth`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** Reverted `860e350` except the pinned stock-sheet market button: territory borders, the picked-region outline and seams are the smooth glow + inked line + dashed seams again (`season/pixelEdge.ts` removed); sheet heights are back (region 0.7/0.8, army 0.8/0.82, others as before), and a tapped region centres as before. The stock sheet keeps the market button ("سوق الدهب") pinned under the title, with the original 64-px rows and 0.7 height (`buildUi.ts`). Verified: client tsc, ESLint and Prettier clean; client suite 94 files / 1405/1405 (`--maxWorkers=2`). Not checked on screen or on a phone.

- **2026-12-15 Diplomacy phases 1–3 released** on `codex/diplomacy` (rebased onto deploy `bfe76e4`, owner authorized release 2026-12-15). Applied all 5 migrations (`pact_kinds`, `diplomatic_agreements`, `allied_aid`, `shared_scouts`, `campaigns`) to live Supabase `sssmxfuakzooxovzkaju` first. Fixed 3 ESLint `consistent-type-imports` errors in `packages/shared/src/map/seasonMapView.ts`, Prettier formatting in `packages/shared/src/season/politics.ts`, and 390px horizontal clipping on 5-button numeric steppers in `apps/client/src/ui/panel/PanelScene.ts` (`renderStepper`, keeping ≥44px touch targets). Verified: `pnpm -r typecheck` clean (all 4 packages); `pnpm --filter @mamalik/client build` clean (409 modules); ESLint clean on all diplomacy files + `PanelScene.ts`; `git diff --check` clean; full suites — `client` 94/94 files (1,405/1,405; focused `PanelScene`/`seasonM3`/`diplomacyCard`/`aidCard` 18/18 re-verified after stepper fix), `worker` 5/5 files (13/13), `shared` (excl. 118s `engagementExperiment.test.ts`) 66/66 active files (728/728, 4 skipped), `server` 23/24 files (196/197; only intermittent seed-variance raid-loot check in `march.test.ts:282`, which passed 33/33 on isolated rerun; all diplomacy suites `politicsRoutes` 13/13, `agreements` 6/6, `diplomacyRoutes` 1/1, `campaigns` 1/1, `aidClash` 2/2, `schema` passed). Browser check at `390×844` on `--combat-v5 --daily-clash` (`http://127.0.0.1:5291`): Full Alliance propose + accept, Agreements sheet + periodic trade offer (re-verified all 3 5-button steppers fit cleanly with zero clipping and interactive `+10` works), Campaigns sheet + proposal form, and Allied Aid sheet all succeeded with 0 console/page errors and 0 HTTP 4xx/5xx. Open: physical-phone Arabic RTL check, API/worker/Pages rollout check, and balance decision on the provisional 10% joint-attack bonus (sensitivity simulated below, not enabled live).
- **2026-12-15 pack-only art polish (owner asked: market button, smaller sheets, pixel borders), branch `feat/pack-art-polish` off deploy `9830a22` (also carries the docs commit `75e9c2f`: no new drawn art), worktree `../Al-Mamalik-tla`, commit `860e350`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-15); no migration.** No new art; Tiny Swords pack only. (1) Stock sheet: the market button ("سوق الدهب") is pinned under the title, so it is never clipped; rows are more compact (`buildUi.ts`). (2) Sheets over the map stop lower: region 0.58/0.6 (was 0.7/0.8), stock 0.62, Diwan, inbox, away and market 0.7, army and march cards 0.68, my armies 0.66; journal, finale, Book of Kings and editors unchanged. A tapped region now lands at about the upper third of the screen, above its sheet (`focusRegion`). (3) Territory borders and the picked-region outline are pixel-edged bands of 4-unit square blocks with an ink rim (new `season/pixelEdge.ts`); the soft glow is gone; inner and neutral seams are faint pixel dots. Verified: client tsc, ESLint and Prettier clean; client suite 1401/1401 (new `pixelEdge.test.ts` 3/3; the map-scene mock gained `fillRect`). Screenshots at 390×844 in headless Edge: map borders, region sheet with the region visible above it, stock sheet with the market button. Open: phone check; small gaps where two border runs meet at some region corners (they were there with the old lines too).
- **2026-12-14 retention build (owner: "build straight away"), branch `feat/retention-book-of-kings` off deploy `555f3d0`, worktree `../Al-Mamalik-tla`, commits `493582e` + `8538b2e`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-14). Migration `20261214160000_next_season_votes.sql` applied to live first (table and columns confirmed).** Built: Fox title (`الثعلب`: most successful betrayals, where success = the betrayer won the first battle with the victim after breaking the pact); neutral season story (king, top conqueror, biggest battle, best defender, up to 3 dated pact breaks, no counters), stored in the final journal and shown on the finale card and in the WhatsApp share; "أنا معاكم" next-season vote (`POST /rooms/:id/next-vote`, pushes the room owner, shows who is ready); Book of Kings sheet (`GET /rooms/:id/history`), opened from the finale card and from the Diwan (back returns to the Diwan). Files: `packages/shared/src/season/finalStandings.ts`, `apps/server/src/services/seasonEnd.ts`, `rooms.ts`, `app.ts`, `apps/client/src/season/bookOfKings.ts`, `SeasonFinalCard.tsx`, `SeasonMapScreen.tsx`, `diwanCard.ts`, `share/text.ts`, `api.ts`. Verified: tsc clean (shared, server, client); ESLint + Prettier clean on changed files; new tests pass (shared 4/4, client 4/4, server rooms). Full suites: shared 737/738 (perf test "600 v 600 under a second" also fails alone; timing, unrelated), server 183/185 (known schema formations failure; march recall flaky under load, passes alone), client 1398/1398. Playtest (3 bots, season ended by clock) at 390×844 in headless Edge: finale shows story, vote and Book of Kings; vote turns into "انت قلت إنك معاهم ✓"; the sheet lists the season. Open: the Merchant title has no honest source (caravans removed in v2; asking the owner); story seen only in a no-battle season (battle lines covered by unit + server tests); phone check of the Arabic text.
- **2026-12-14 TLA+ model of the war core (owner asked for a TLA+ review), branch `feat/tla-war-core` off deploy `a0b5c7a`, worktree `../Al-Mamalik-tla`, commit `3c81631`, fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-14); no migration. Open: API/worker redeploy check and a real-game check of a pact signed mid-march.** Configs: `Fairness_current`, `Fairness_fixed`, `PactFix`, `Structure`, `Liveness`. `specs/tla/WarCore.tla` models `startMarch`, `completeArrival`/`occupy`, `rerouteOrphanedReturns`, `completeReturn` (`march.ts`) and `changeShield`, `respondToPact`, `betrayPact` (`politics.ts`); each event or command is one atomic step, in any order. Model: 3 kingdoms, 5 regions, 3 armies. TLC 2.19 on Java 17 (`~/tools/tla`), run with `sh specs/tla/run.sh <cfg>`.
  - **Passed (full state space, 9.87M states):** absence shield is never fought; armies only stand on own land; no returning army heads to lost land; capitals never fall (raid-only).
  - **Violated on current code (observed in the model, then confirmed by reading the code):**
    1. *Pact signed mid-march:* A marches on B, B accepts A's pact offer, the battle still runs with no betrayal mark (`pactActionError` checks only an existing pact; `completeArrival` never checks pacts). 4-step trace.
    2. *Unwarned defender:* B and C both march on A's region; B wins and takes it; C's army then fights B, who never got a warning (`completeWarningFor` warns once, against the owner at send time). Breaks the 3 h warning rule (GDD §3).
  - **Gap 1 fixed (owner decision 2026-12-14, "pact sends army home"):** `respondToPact` accept calls new `recallPactArmies` (`march.ts`): every army either side has marching on the other's land turns home as if recalled (recall body extracted to `turnHome`, same behaviour), with a push. TLC then found a leftover path: two pact partners attack the same third-party region, the first takes it, the second would fight its partner. So `completeArrival` now also sends the army home without a battle when the target's owner is an active pact partner (return leg extracted to `sendHomeFromTarget`, same behaviour). Hesham confirmed the arrival part on 2026-12-14; both parts are in `decisions.md` and GDD §10. Model with the pact fix only (`PactFix.cfg`): pact rule, own-land and returning-home invariants pass over 4.46M states. Tests: 2 new in `politicsRoutes.test.ts` (accept mid-march; target taken by a partner) pass; `march.test.ts` + `politicsRoutes.test.ts` 41/41 before the arrival change; server `tsc` clean. Full run after both changes: server 181/182, worker 12/13; the 2 failures are the known ones (`schema.test.ts` formations ≤8 squads, worker bot-season determinism) that fail on deploy head too. Prettier and ESLint clean on the 3 changed files.
  - **Gap 2 fixed (owner decision 2026-12-14, "army goes home"), branch `fix/unwarned-defender-goes-home` off `b80d4a7`, commit `431d098`; migration applied to live `sssmxfuakzooxovzkaju` first (0 marching armies, column confirmed nullable `uuid`), then fast-forwarded to `codex/deploy-playtest` (owner authorized 2026-12-14). Open: API/worker running the new code, real-game check:** migration `20261214150000_army_warned_kingdom.sql` adds `armies.warned_kingdom_id` (backfilled for marching armies already warned: the target's current owner); `completeWarningFor` stores the warned kingdom, a new leg clears it; `completeArrival` sends the army home without a battle (push) when the target's owner is not the warned kingdom. Daily-clash effect: a later attack on a region the first attack just took goes home. Model of the deployed code (`Deployed.cfg`, arrival check matched to code): shield, pact, warning, own-land, returning-home, capitals and orphan rules all pass over 2.17M states. Tests: 2 new in `politicsRoutes.test.ts` (owner changed mid-march goes home; warned owner still fought) pass, file 11/11. Event order: at the same `fires_at`, `army_warning` now runs before other army events (`events.ts`), so a warning tied with its arrival is never skipped. Direct `completeArrival` calls in `combatV3/V4/V5.test.ts` now fire the warning first, as the worker does (24/24). Full server run: 182/184; the 2 failures are `schema.test.ts` (known) and `march.test.ts` raid-loot, which passed 33/33 twice when the file ran alone (load flake). Worker: only the known determinism failure; bot season has 0 violations.
  - **Not verified:** liveness (no army stuck on a road) ran 3.4M states without a violation before the time limit; incomplete. Not modelled: vassalage/new capital (not in code), daily-clash staging order, economy.

- **2026-12-14 P0 logic/V5 fixes (`fix/p0-tla-logic-v5`) + P1 game feel, V5 HUD & Diwan (`feat/p1-sfx-v5hud-diwan`)** off `origin/codex/deploy-playtest` (`2f1858e`), worktrees `.claude/worktrees/p0-logic-v5-fixes` and `.claude/worktrees/p1-gamefeel-v5-hud`; owner authorized commit, merge, and push to `codex/deploy-playtest` on 2026-12-14.
  - **P0 (`a67b15b` — TLA+ state-machine audit fixes, V5 wall approach & lobby default):**
    - `apps/server/src/services/{train,build,march}.ts`: added `cancelTrainingIn` on region occupation and on level-0 barracks burn; scoped `orderTrain` and `advanceBarracks` by `kingdom_id` and stopped ghost-barracks scheduling; added `cancelBuildsForTarget` on site/slot burn; called `refreshSightings` on occupation; rescheduled starvation/desertion after `orderBuild`/`orderTrain` stock spend; added `ratePerHour >= 0` guard in `completeStarvation`.
    - `packages/shared/src/economy/economy.ts`: `retuneStock` now trims over-cap amounts only when `cap[k] < s.cap` (cap shrank), preserving raid loot and cancel refunds above cap.
    - `apps/server/src/services/{march,politics}.ts`: `previewMarch` returns active pact info in `dailyClash` seasons; `betrayPact` requires matching `previewPactId` (`pact_confirmation_required`) so omitting it cannot silently betray a pact.
    - `packages/shared/src/battle/{v5/sim,replay}.ts` & `apps/server/src/services/battles.ts`: V5 attackers blocked from enemies now walk toward and break the nearest blocking enemy wall instead of idling to timeout; removed impure `globalThis.__v5stat`; V5 training/compare preserves submitted V5 squad coordinates via `deployFormationV5`.
    - `apps/client/src/screens/Rooms.tsx` & `apps/client/src/season/seasonInfo.ts`: defaulted new rooms to `combatV5: true` (`V5 (الجديد)`), added `navigator.share` with clipboard fallback on room invite, and rendered `combatV4`/`combatV5` badges in `seasonInfoSheet`.
  - **P1 (season SFX, V5 battle HUD/scars/synergies, Diwan hub & UX polish):**
    - `apps/client/src/season/{seasonSfx,SeasonMapScreen}.ts`: wired existing SFX (`buildStart`, `buildDone`, `train`, `march`, `coin`, `confirm`, `error`, `arrival`) across season actions and delta inbox/warning alerts.
    - `apps/client/src/arena/ArenaSceneV5.ts`, `apps/client/src/formation/{synergiesV5,FormationSceneV5}.ts`: added live owner-coloured `30×16` squad count pills with `2 px` charge bar, capped persistent battle scars (`MAX_SCARS = 24`), opening V5 synergy pulse (`650 ms`), and dashed synergy tethers/labels (`تلاحم`, `حماية`, `حرم الحكيم`) in the V5 formation editor.
    - `apps/client/src/season/{diwanCard,seasonNav,inboxCard,journalCard,SeasonFinalCard}.ts` & `apps/client/src/share/text.ts`: added live "الديوان" standings & diplomacy sheet (from `المزيد` and `الأخبار` tab) and `navigator.share` (`shareOrCopy`) on daily journal and end-of-season finale (`ابعت للواتس`).
    - `apps/client/src/season/{marketCard,pushView,bottomNav,mapArmies,regionBuildCard,trainCard}.ts` & `apps/client/src/screens/Login.tsx`: changed non-war Sell / "إيميل تاني؟" buttons from red to blue, labeled market buy/sell prices and showed refusal reasons when either side is blocked, converted `pushView` numbering to Arabic-Indic digits, and raised sub-12px labels to `12px`.
  - **Verified:** P0 focused suites (`shared` 48/48, `server` 80/80, `client` 6/6) + P1 focused suites (`client` 11 files / 818/818) + ESLint/Prettier clean on all 41 touched/new files; combined merged tree `pnpm -r typecheck` (all 4 packages), `pnpm --filter @mamalik/client build` (401 modules, 6.58s), and `git diff --check` clean. Open: visual phone/browser check of Diwan sheet & V5 HUD after Pages rollout; Northflank `VAPID_*` env vars still needed for live push.

- **2026-12-14 World map polish + Tiny Swords 9-slice UI + hand-crafted site art (`feat/map1-ui1-real-preview`)** off `origin/codex/deploy-playtest` (`9326eb5`), worktree `.claude/worktrees/map1-ui1`; owner authorized merge and push to `codex/deploy-playtest` on 2026-12-14.
  - **World map (`SeasonMapScene.ts`, `mapGround.ts`, `mapLife.ts`, `mapDeclutter.ts`):** grounded capital courtyards, baked meadow grass tufts & wildflowers, trimmed soft dirt footpaths (`trimPolyline`), 3-layer cartographic kingdom frontier + dashed inner/neutral seams (`strokeDashed`), upper-arch site layout + paired forest groves, mid-zoom kingdom titles, far-zoom gold dashed alliance lines, ~12 FPS open-map living diorama (visible chimney smoke, 7 drifting cloud shadows, 4 bird flocks, commuting villagers, resource/river glints), and tactile tap ripple + landmark pop.
  - **Tiny Swords 9-slice UI (`PanelScene.ts`, `parts.ts`, `regionBuildCard.ts`):** rolled-parchment `'banner'` sheets (`0.5` scale) with scroll viewport cleanly clipped above the rolled bottom curl (`sidePad = 30`, `bottomPad = 50`); centered 3-slice blue title ribbon (`kitBanner`) with expanded text padding and no overlapping drag pill; real 9-slice `Patch` (`btnBlue`, `btnRed`, `paper2` with cream text) for tabs, chips, inputs, steppers, and `actionPill` upgrade buttons clamped cleanly inside card bounds via `fitPatch` (`p.scaleX * sx, p.scaleY * sy`).
  - **Hand-crafted resource site art (`siteArt.ts`):** redrew `v2:farm` (wooden-fenced golden wheat field + sheaf), `v2:quarry` (stepped limestone quarry + cut stone blocks + wooden hoist), and `v2:ironmine` (slate hill + oak tunnel portal + glowing lantern + iron veins + rails) in Tiny Swords pixel style.
  - **Verified:** `PanelScene.test.ts`, `regionBuildCard.test.ts`, `seasonM3.test.ts`, `SeasonMapScene.test.ts` (29/29 tests) + `mapDeclutter.test.ts` / `mapDeclutter.geo.test.ts` passed; `@mamalik/client` `tsc`, ESLint, Prettier, `vite build` (398 modules), and `git diff --check` clean; visually verified on `390×844` at `http://127.0.0.1:5186/?playtest=bot1` (`0` console/page errors). Open: real-phone touch/RTL check after Pages rollout.

- **2026-12-14 Combat V5 battleground floors overhaul (`arenaGroundV5.ts`, `ArenaSceneV5.ts`, `FormationSceneV5.ts`)** on branch `feat/arena-battlegrounds-art` off `origin/codex/deploy-playtest` (`38cf267`), worktree `.claude/worktrees/arena-art`; owner authorized merge and push to `codex/deploy-playtest` on 2026-12-14.
  - Replaced flat per-cell `fillRect` grounds in both `ArenaSceneV5` (replay) and `FormationSceneV5` (planning) with a shared high-craft Canvas-baked Tiny Swords renderer (`paintArenaGroundV5`) using all 5 `Tilemap_color1..5` tilesets (`plain` summer meadow, `river` lush meadow + sculpted banks/shallows/deep current + hand-crafted timber plank bridges with rails/posts/shadows, `forest` mossy woodland floor + dappled canopy shadows + 4 swaying tree variants, `mountain` slate highland + textured stone cliff faces/drop-shadows + unified dark-slate rock crags), plus worn curved central clash trail, meadow grass tufts/wildflowers, animated `T_FOAM` & `ts:waterrock:1..4` (with frame-count-safe `playLoopSafe`), framing bushes, and subtle drifting cloud shadows.
  - **Tower perch & stone walls (`ArenaSceneV5.ts`):** squads manning an intact `tower` (`intactTowerAt`) are now lifted onto the battlements (`towerLift = F * 0.76`) with depth strictly above the tower (`py + F * 0.58`) and elevated arrow origins so archers visibly stand on top of the tower; upgraded stone wall barricades to Tiny Swords ashlar masonry with sunlit merlons/crenellations.
  - **Verified:** `apps/client/src/arena/` + `apps/client/src/formation/` Vitest 20/20 files / 222/222 tests passed; `@mamalik/client` `tsc`, ESLint, Prettier, `vite build`, and `git diff --check` clean. Visually verified in headless Chromium at `390×844` on `http://127.0.0.1:5188/?demo=v5&terrain=river`, `mountain`, and `forest`: `0` console/page/network errors on all three; confirmed defenders perched cleanly atop the tower battlements, upgraded stone battlement walls, river foam/bridges, unified slate crags, dense forest groves, highland cliff plateau, and full replay HUD/soldiers. Open: real-phone check, user visual sign-off, commit/merge authorization.

- 2026-12-14 **Loading screen uses the Mamluk swordsman (owner requested)**, branch `fix/loading-screen-mamluk` off deploy `bf595fc`, worktree `Desktop/Al-Mamalik-loading`; owner authorized merge and push to `codex/deploy-playtest` on 2026-12-14. `ui/LoadingScreen.tsx` draws `unitArt` swordsman `walk` in place of the Tiny Swords warrior, at a slower even pace; the castle, clouds and water stay Tiny Swords. Verified: Prettier and ESLint on the file, client `tsc --noEmit`, `roomsM4.test.ts` 3/3, client production build. Observed at 375×812 in the browser pane: the new loading screen, the training strip and unit card, and the region forces list all show Mamluk soldiers, no console errors. Still Tiny Swords: map workers (pawns), buildings, terrain, UI, healer effect. Pushed as `fc25ef9`; observed the Pages bundle (`index-k7FycV63.js`) serving the new walk. Open: phone check.

- 2026-12-14 **Combat V5 full integration (owner chose "full V5 before any season")**, branch `feat/combat-v5` off deploy `94f4227` + duel prototype, worktree `Desktop/Al-Mamalik-v5`, not pushed. Commits: `d1caa44` shared sim (`battle/v5/{arena,nav,sim,types}.ts`, `config/battleSimV5.ts`, `simVersion` 8, 36×48 fine-cell portrait arena, K=3, all V4 units/abilities/synergies/cohesion/forts/terrain, region-stable geometry key `seasonId:regionId`, geometry stored in the log); `284a790` server/worker (`combatV5` season flag exclusive with V2–V4, `formationV5.ts` auto/deploy/validate, V5 formation shapes `{unit,size,x,y}` / `{piece,x,y}`, `GET /rooms/:roomId/regions/:regionId/arena`, migration `20261214120000_combat_v5_formations.sql`, saved formations re-fit at battle time, `--combat-v5` for playtest and bot season); `d00b864` client planning (`FormationSceneV5.ts` free drag with snap and Arabic refusal reasons, lobby ruleset chips, attack planning on the target arena); `0e97bdc` client replay (`ArenaSceneV5.ts`, `timelineV5.ts`, `v5Adapter.ts` for insight/moments/narration/share, `?demo=v5&terrain=river|mountain|forest|plain`); `75959d8` duel digits fix. Verified: shared V5 tests 30/30 and server `combatV5.test.ts` 12/12 (rerun by main session); subagent runs: shared 730 pass, server 172/173 and worker 12/13 (only the known `schema.test.ts` and bot-determinism failures), client 1370/1371 before the digits fix, `pnpm -r typecheck` clean; 7-day 5-player bot season 24 battles all `sim_version` 8, 0 violations. Observed in browser 390×844: V5 defence editor drag, refusal, save accepted by server; river replay start/mid/result at 60 fps. Simulated (balance, not fun): mirrored attacker win rate 0.46–0.52 per terrain at 180 men; forts with 3 walls + tower drop attacker wins 52% → 10% (likely too strong, open). Playtest (2026-12-14): bot season `--players 8 --days 10 --seed 11 --combat-v5` 65 battles all `sim_version` 8, 0 violations, attacker wins 80% (same seed `--combat-v4`: 73 battles, 75%). Observed real-UI flow at 390×844 on a `--combat-v5` harness: lobby V5 chip (wraps to 2 rows) → defence editor drag+save (PUT 200) → "رتّبها بإيدك" attack editor on target arena → `POST /armies` 200 with V5 cells → battle resolved → replay in `ArenaSceneV5` → result card and "ليه خسرت؟" overlay, no console errors; demo replays mountain/forest/river-big render with no console errors. Released 2026-12-14 (owner authorized "ادمج وارفع"): migration `combat_v5_formations` applied to live `sssmxfuakzooxovzkaju` first (36 existing formations checked, none over the new limits), `codex/deploy-playtest` fast-forwarded `94f4227` → `2e4b86d`. Observed: Pages bundle contains `combatV5`; API `/health` 200 and `/rooms/x/regions/y/arena` 401 (route present); no overdue `scheduled_events`. Open: create the new season with the V5 lobby chip, real phone (Arabic text, drag), fort balance (walls+tower likely too strong), units face left/right only. Note: the migration drops any old col/row and count checks on formations/templates and re-adds shape-agnostic ones.

- 2026-12-14 codex/soldier-motion from deploy 94f4227 with standalone duel e92ebee, presentation checkpoint only. Run pnpm --filter @mamalik/client dev --port 5301 then /duel.html?river. Vertical views and projectiles available. Next integrate V5 room settings, formation validation, server resolution and stored replay before any V5 season. Phone review of cavalry turns and bridge crowding remains open.

- 2026-12-14 codex/v5-duel from deploy 94f4227, prototype checkpoint. Isolated V5 trial now has four terrains, four opponent presets, rerouting and drag guides. Run pnpm --filter @mamalik/client dev --port 5297 then /duel.html?river. No season changes. Verify lobby rules and roster before launch. Next test free drops near guide boundaries on phone, elevated archers and timeouts. The V5 design and river study remain in the recovery and v5-arena-pacing checkouts.

- 2026-12-13 Hesham approved merging and pushing the visual changes to codex/deploy-playtest.
  Release base fd46790. Next verify remote HEAD and deployment status after push.

- 2026-12-13 Healer label updated to إسعاف ميداني on the same uncommitted branch. Refresh arena to review.

- **2026-12-13 Shared unit integration** on codex/mamluk-pixel-prototype, fd46790 with uncommitted edits.
  Hesham explicitly included formation and battle art only. Local isolated six-player PGlite season:
  PLAYTEST_DIR=.playtest-art13, PLAYTEST_API_PORT=3187, PLAYTEST_CLIENT_PORT=5287,
  pnpm playtest:start --players 6 --speed 1 and pnpm --filter @mamalik/client playtest.
  Browser /?playtest=bot1. For all seven use .playtest-artvthree on 3189/5289 with --combat-v3
  added to the start command. Chrome verified active combatV3=true. The separate --combat-v4
  trial on 5288 returned combatV4=true without combatV3. Keep roster rules unchanged.
  Client suite, typecheck, build and V4 demo replay passed. Next verify on physical mobile
  and review with Hesham before any release. No production launch.

- **2026-12-13 Swordsman actions** on codex/mamluk-pixel-prototype at fd46790, uncommitted.
  Hesham requested animation of the new guard. Review /?gallery&moves&sword on port 5180.
  Eight DEV previews only. Await review before wider adoption. Real phone still untested.

- **2026-12-13 Swordsman redesign** on codex/mamluk-pixel-prototype at fd46790, uncommitted.
  Review /?gallery&sword on port 5180. Original on left, new guard on right. Pending Hesham's
  feedback before any rollout. This study covers walking only. No live or combat integration.

- **2026-12-13 Cavalry motions** on codex/mamluk-pixel-prototype, fd46790 plus uncommitted work.
  Open http://127.0.0.1:5180/?gallery&moves for the eight-action study. Next review with Hesham.
  No gameplay, formation or battle scene integration. Physical device review remains open.

- **2026-12-13 Rider review** on codex/mamluk-pixel-prototype at fd46790, uncommitted.
  DEV /?gallery&rider on port 5180 shows the revised horse and original procedural swordsman.
  Append &first for the earlier walk. /?gallery&trial preserves the rejected sword experiment.
  Next review the new trot with Hesham before rollout. Real phone remains untested.

- **2026-12-12 Gallery** on codex/mamluk-pixel-prototype from fd46790, uncommitted alongside the diorama.
  Run pnpm --filter @mamalik/client playtest and open /?gallery (127.0.0.1:5180 here).
  Hesham approved a standalone gallery and two samples. Review motion with him before broader rollout.
  Hesham approved continuing after the two samples. The other five roles now render in the DEV
  gallery. No combat integration or rollout.
  Verified 2026-12-12 (Claude Code): gallery+diorama vitest 19/19; client tsc, ESLint, Prettier clean.
  Edge via Playwright at 360×740, 390×844, 430×932: no page errors; pair, old/new compare, kingdom
  switch, ×0.25, pause and frame stepping (فريم 8 من 36) observed; reduced motion starts paused.
  Captures and two 390 videos in .playtest/review/claude (ignored). Browser pane draws black (WebGL).
  Open: Hesham's motion review, real phone, faint seam in the compare button at 430.
  Friends found the new sprites less soft than Tiny Swords. A chibi swordsman trial was rejected by
  Hesham ("ugly; want handsome and strong, not playful") and deleted. An adult procedural swordsman
  was also rejected ("very bad") and deleted. Hesham chose: start from the Tiny Swords warrior and
  give it a Mamluk pass. Current trial, swordsman only: gallery/mamlukWarrior.ts edits the pack's run
  sheet per frame (plume → turban on steel helmet with gold spike, cross → eye slit, kite → round
  kingdom shield with gold rim, green blade → silver bent sabre); kingdom sheets are palette swaps,
  so parts are found on the blue sheet. Pack animation kept (6 frames). Gallery default; tapping سياف
  shows الجديد / الحاد / القديم. Tests 27/27 (decodes the real PNGs, all 4 kingdoms), tsc, ESLint,
  Prettier clean; mamluk-warrior videos in .playtest/review/claude. Open: double ground shadow on the
  stage, only the run sheet is converted, Hesham's verdict before other roles.
  Hesham then rejected the Tiny Swords pass too ("a near copy of Tiny; we want our own identity") and
  asked for a fresh direction. Concept canvas (not in the repo, private claude.ai artifact
  https://claude.ai/artifact/DrAa4pa1WEqdYw7fxpW7cN): one vector rig of a Mamluk swordsman with a CSS
  walk loop, in three proposed identities — shadow play (perforated leather puppets on a lit screen),
  furusiyya miniature (flat colours, fine gold line), blazon (bold flat blocks, thick outline). Each
  shows 4 kingdoms and map/formation/battle sizes; checked at 390 in Edge. Proposals only; awaiting
  Hesham's pick. Generator script lives in the session scratchpad, not the repo.
  Hesham rejected all three. Round 2 on the same canvas (page "الجولة ٢", round 1 kept on its own
  page): a new heroic rig (~6.5 heads, cape, mail, nasal helmet under a turban, full beard) in four
  directions — brass chess piece on a kingdom-enamel base with a hop motion, epic (gradient shading,
  no outlines, dusk light), ink and gold (brush-edged ink on parchment, kingdom colour only on cape
  and shield), faceted (hard two-tone facets, clean modern). Checked at 390 in Edge. Proposals only.

- **2026-12-12 Mamluk Pixel Art**. Approval supersedes the pending visual choice below. Review edits carried
  to `codex/mamluk-pixel-prototype` from deploy `fd46790`, uncommitted. Reference in docs/visual-refs,
  guide and decisions updated. Isolated Phaser region at `?diorama` via `pnpm --filter @mamalik/client playtest`.
  Preview on loopback port 5279. Owner found the initial movement choppy. Review the revised prototype and
  proposed shared soldier/terrain sample next. Physical phone and cross-worktree handoff remain open.
  Shared assets are in scope. Combat agent owns battle and formation map integration.

- **2026-12-12 shared visual identity** on `codex/visual-review-dec12` at `fd46790`, docs only, uncommitted.
  Scope confirmed in decisions.md and visual-language.md, mirrored in AGENTS.md and CLAUDE.md.
  Combat planning through results stays with the combat agent. Share the guide across worktrees before
  integration. Next decision is the non-combat style sample. No new artwork adopted.

- **2026-12-12 visual review** on `codex/visual-review-dec12` from deploy `fd46790`, uncommitted review only. See Design review below. Pending Hesham's choice of cleanup alone or an Egyptian gateway comparison for one region. No game changes.

- **Gold market (2026-12-12, owner authorized merge):** Owner approved the market (decisions.md 2026-12-12). Built on `feat/gold-market` (rebased onto deploy `5a7c50b`; migration renamed from `20261212120000` to avoid colliding with push presence), worktree `Desktop/Al-Mamalik-market`. Shared rules `packages/shared/src/market/market.ts` + config `config/market.ts`; migration `supabase/migrations/20261212130000_gold_market.sql` (`market_counters`); server `services/market.ts`, `GET /rooms/:roomId/market`, `POST /rooms/:roomId/market/trade`; client Phaser sheet `season/marketCard.ts`, opened from the المزيد menu and the stock sheet (bottom nav unchanged). Tests: shared 672/672; server 158/159 (only `schema.test.ts` formations ≤8-squads fails, pre-existing since the 15-cell migration; run with `--maxWorkers=2 --testTimeout=60000`); client 1274/1274 with `--maxWorkers=2 --testTimeout=60000` (default parallel run times out under load). Not verified: Arabic Phaser text and layout on a real phone; no market in `?demo` or the bot CLI. Merged to `codex/deploy-playtest` with the migration applied first to live Supabase `sssmxfuakzooxovzkaju` (owner authorized). Open: physical-phone check of the market sheet; API, worker and client redeploy. Gold value depends on the uncommitted `balance/economy-v2` changes.

- **No push while the game is open (2026-12-12, owner requested after player complaints):** Implemented on `fix/push-suppress-when-open` (worktree `../Al-Mamalik-push`) from deploy head `250f847`. The client (`startPresence` in `apps/client/src/push.ts`, started in `main.tsx`) sends `PUT /presence {active}` when the page becomes visible and every 30 s while visible, and sends `{active:false}` when hidden or closed (keepalive fetch). The server stores `players.app_active_until` = now + 75 s (new migration `20261212120000_push_presence.sql`). `drainPushOutbox` marks a push for a player whose report has not expired as done, without sending it (`last_error = 'in_app'`), so it is not retried later. As a second layer, `sw.js` shows nothing when a focused, visible game window exists, except on Apple WebKit, where a push that shows nothing can cost the subscription. Verified: `apps/server/src/push.test.ts` 9/9 (held back while open, expires after 76 s, sends after close, 401 without login), `apps/client/src/push.test.ts` 6/6, typecheck clean. Fast-forwarded to `codex/deploy-playtest` as `09c1035` (owner authorized 2026-12-12). The migration was applied to live Supabase `sssmxfuakzooxovzkaju` (owner authorized), and the column was confirmed as a nullable `timestamptz`. Full server and worker run: 165/167. The 2 failures (`schema.test.ts` formations, worker bot season determinism) fail the same way on `250f847`. Open: API, worker and client running `09c1035`, and a physical-phone check. If a phone kills the app without a hidden event, pushes stay held for up to 75 s.

- **Full V4 battle deployment (2026-12-10, owner requested):** Implemented and verified locally on `codex/no-battle-reserves` from deploy head `091bb86`. All selected attackers, stationed defenders and free guard start on the board. The formation editor removes V4 reserve controls. Older saved V4 reserves and reinforcements are allocated from the current roster. PGlite verified the migration for saving 15 squad tiles and the 600-soldier training replay. Chromium at 390×844 saved a dragged defence layout of 4,000 troops and dispatched 2,400 attackers from the formation editor. Both orders used only starting cells. The local arrival replay (11:10 Cairo, regular arrival mode) showed all 842 surviving attackers and all 40 bandits on the board at the opening, with zero reserve-entry events. Travel starvation and desertion reduced the artificial 2,400-soldier attacking roster before arrival. Next for rollout is owner authorization to deploy API, worker and client with the database migration applied first. Physical phone and active hosted room config still need verification. Worktree edits are uncommitted.

- **Orphaned returns go to the capital (2026-12-10, owner proposed, branch `fix/orphaned-returns-to-capital` off `051d960`, worktree `../Al-Mamalik-orphan`, commit `3a28abc`; fast-forwarded to `codex/deploy-playtest` as `42dcdbb`, owner authorized 2026-12-10):** Player report: a region fell while its army was walking back to it, and the army looked stuck. Observed on live: MN3M lost غابة السراب at 18:48 UTC while one army was returning there and another was marching from it. `completeReturn` already settled survivors in the capital on arrival, but until then the map showed the lost region as the destination, and `redirectRoute` needs one friendly end of the current road, so redirect (and recall of a diverted army) failed with `no_road`. New `rerouteOrphanedReturns` (`apps/server/src/services/march.ts`) turns every returning army whose road ends on land the kingdom no longer owns toward the capital at once, by the shortest road over any land, with a new return event, border events and a push ("الجيش غيّر طريقه"). It runs after an occupation (for the defender), after an attacker turns home, and after a recall; recall of a diverted army also falls back to any-land roads. If the capital is gone too, behaviour is unchanged (return event retires the army). Redirect leg writing was extracted to `startReturnLeg`/`returnLegTimes` (same behaviour). Verified: server typecheck; `march.test.ts` 29/29, including 2 new tests (reroute after the home falls; recall after the home fell); server+worker 23 files / 165 tests, with 1 playtest route test timing out at 5 s under load that passes alone (2/2); ESLint and Prettier clean. Open: own-land `moving` armies still fall back on arrival only (target → origin → capital); deploy and live check.
- **Live-season feedback fixes (2026-12-10, branch `fix/season-feedback-dec10` off `abbbe9e`, worktree `../Al-Mamalik-season-fix`; commit `7385a36` fast-forwarded to `codex/deploy-playtest`, owner authorized 2026-12-10):** From Hesham's phone screenshots.
  - **Gold-free construction:** carried the owner-approved economy v2 code (`balance/economy-v2`, uncommitted in the main checkout) onto this branch: `config/economy.ts`, `economy.ts`, `config/training.ts`, `config/mapgen.ts`, `mapgenV2.ts` + tests; GDD §5 line and the 12-07 decision copied too. Stale tests updated to the new numbers (`trainView`, `train`, `politicsRoutes`, `march`).
  - **Capital start (owner decision 12-10):** capital = farmland/forest/quarry/iron_mine/gold_vein all 2★ (`config/mapgen.ts`, test in `mapgenV2.test.ts`, GDD §4 العاصمة item 6). Applied to the live season too (see below).
  - **Region sheet:** `regionBuildCard.ts` level reads `مستوى N`, stars captioned `غنى الأرض` + hint line, button `رقّي لمستوى N (time)` or `ناقص <resource>`, lane chips `بنّايين شغالين`/`بنّا العاصمة`. The `·` separator in the button was observed rendering level and time digits together, so parentheses are used.
  - **Map borders:** root cause observed in the playtest client: `strokePoints(line, false, true)` closed every open frontier run, drawing a thick segment back along the inner seam. Now `closePath = run.closed`; inner same-owner seams are no longer drawn in owner colour (`SeasonMapScene.ts`). Real-geometry classifier test added (`mapDeclutter.geo.test.ts`).
  - **Verified:** vitest shared+server+client 152 files / 2,083 tests passed; client build, ESLint and Prettier clean; shared/server/worker `tsc` clean. Playtest client (4p, 390×844, from the worktree): capital sheet showed 5 sites at 2★ with the new labels; close map showed the blue line on the kingdom's outer frontier only. Not checked: two kingdoms touching, a `ناقص` button, real phone.
  - **Open:** `apps/worker/src/season/season.test.ts` "same seed gives the same report" fails at committed deploy head too (run-to-run non-determinism, likely `randomUUID` region ids changing bot order); not caused by this branch, needs a decision. Real-phone check of the new labels and borders.
  - **Live season fixed (owner asked 2026-12-10):** Pages client observed serving the new strings. On `sssmxfuakzooxovzkaju`, season `86e74c7c…` (8 kingdoms, all holding their original capital, 4 sites each), one atomic SQL statement raised 16 capital sites (quarry and gold_vein) to 2★ and inserted 8 `iron_mine` 2★ L1 sites at position 4. Rates were refreshed through the worker, not hand-edited: 8 extra `daily_decree` events (`idempotency_key` `econ-refresh-2026-12-10:<kingdom>`) fired at 15:00 UTC, all `done` with no error. Observed: the all-L1 kingdom `55a9c22f…` now produces food 224, wood 192, stone 112, iron 144, gold 288 per real hour. These are the new `perStar` values at 2★ and speed 8, which shows the deployed worker runs the new config. Other capital extras were not changed on live.

- **Rooms music toggle + push "unsupported" fix (2026-12-09, branch `fix/room-music-push` off `07090db`, worktree `../Al-Mamalik-wt-music-push`, uncommitted):** Rooms home now ends with the music row (`musicRow` in `ui/panel/shared.ts`, same `mamalik.music` setting as the season menu). Push: live API `GET /push/key` returned `{"publicKey":null}` (observed), so `enablePush` reported "browser unsupported" on every browser. New `server-off` PushState with its own copy (`push.ts`, `pushView.ts`, `Notifications.tsx`); SW registration no longer hangs on `ready` (5 s timeout, registers if missing). Client typecheck + 73/73 files / 1263 tests pass; focused 3 files 13/13. Real-phone rendering not checked. **Open:** owner must set `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` on the Northflank API and worker; until then players see "server-off".
- **Review bug batch (2026-12-09, branch `fix/review-bugs-2026-12-09` off `ca4b71b`, uncommitted):** Bugs from the 2026-12-09 whole-game review, rechecked on deploy head.
  - **Fixed:**
    - Bots now attack from region forces: `POST armies` with `fromRegionId`/`units`. Inland regions use `troops/move` toward the frontier (`apps/worker/src/season/bots.ts`). Seed 7, 6p, 21d, `--daily-clash` went from 0 battles/stalemate to 68 battles, 9 moves and 0 violations. New flag: attackers win 85% on plains (41 fights), balance evidence only.
    - Sheet, plan and replay close buttons are now blue, not red. Per the visual-language Button rule, red is for war only (`PanelScene.ts`, `PlanHud.ts`, `ReplayHud.ts`).
    - Push-row subtitles in More are shortened to ≤28 chars so they no longer wrap over the title (`pushView.ts`, guard test). Observed at 360×640 in the browser.
  - **Not reproduced on deploy head:** `train_complete` "Invalid time value" and the 622/284 `clash_pending` refusals. Both came from the `balance/economy-v2` checkout at `0e476aa` with WIP; rerun that branch after it is rebased.
  - **Not a bug:** the journal "quiet day". The 09:00 journal covers the previous 24h, and a 12:30 battle lands in the next one.
  - **Not attempted:** the gold "-36" flash and the arrival-time mismatch (no repro).
  - **Verification:** focused vitest (pushView, ui/panel, replay, worker) 13/13 files, 58/58 tests; ESLint/Prettier clean on the 6 files; worker `tsc` clean.

- **V4 open reserves (2026-12-09, owner approved, branch `feat/v4-open-reserves` on `0404a4d`):** observed that V4 counted reserves inside the 8-squad cap, so a 600-troop mixed army fielded only 375. Hesham approved: board stays 8 squads, reserves unlimited, V4 seasons only. Implemented in shared `formation.ts` (`openReserves` option on `autoFormation`/`expandTemplate`/`fitToGarrison`), `battle/v4/sim.ts` validation, `config/battleSimV4.ts` `maxSquadsPerSide: 96`, server `formations.ts` (V4 home guard as levy reserve squads, no `capSquadsForGuard`), `march.ts`, client formation editor (stacked reserve tiles "×N"). V1–V3 goldens untouched. Verified: typecheck clean; focused shared/server/client 38 files / 418 tests passed; client build, ESLint, `git diff --check` clean. Simulated 600 v 600 mirror, 200 seeds: 96/104, median 10.2 s (legacy 5.9 s), ~1.2 ms per sim; 56 squads ~18 ms. Hesham approved the 96-squad ceiling, leftover troops auto-joining saved formations as reserves, and the stacked "×N" reserve tile; recorded in `decisions.md` and GDD §8. Open: phone check of the formation board and a 20+ squad replay; hosted rollout check. Merged (fast-forward, owner authorized) to `codex/deploy-playtest` as `817d3f6`.

- **Map declutter phase 1 (2026-12-09, owner approved, branch `feat/map-declutter` on `ed950d7`, not merged):** close-zoom nameplates show the region name only (outlined text + owner-colour dot, no per-region owner/"ناقض العهد"), fade in between zoom 1.0–1.2; ★ site badges and level discs show from zoom 1.4 or on the picked region; owned land gets an owner-colour tint with a thick outer kingdom border and faint same-owner inner edges (`mapDeclutter.ts` pure helpers + `SeasonMapScene.ts`). Client Vitest 73 files / 1,254 tests and client `tsc --noEmit` passed. Visual check not done: the first playtester run served the main checkout (old code) by mistake, and a run from the worktree (`PLAYTEST_DIR=.playtest-md`, ports 3130/5200) drew a black map in the browser pane with the old scene file too, so that is an environment issue, not this change. Open: on-screen check (phone or deployed preview) of names, badges and tint alphas; phases 2–4 (mid zoom tier with large kingdom names, info lenses, art calm pass) not started.

- **Regression cleanup (2026-12-09, `codex/regression-cleanup` based on returning-army commit `737ded4`):** all four reported failures resolved. Client, server and worker suites passed together (95 files / 1,405 tests). All workspace typechecks and the client build passed. Hesham authorized merging this branch and its two map features into `codex/deploy-playtest` on 2026-12-09. The merged tree preserved both sets of documentation and passed 55 focused tests, all workspace typechecks and the client build. Hosted rollout verification remains open.

- **Returning army redirect (2026-12-09, owner approved, branch `codex/returning-army-redirect`):** implemented and verified owned diversion and direct attack atop `fix/map-region-picker` (`8254cc2`). Pushed to its feature branch as `737ded4`. Physical-phone verification is still open.

- **Map region picker (2026-12-08, `fix/map-region-picker`):** pushed as `8254cc2` to `origin/fix/map-region-picker`. The picker commit is included in the authorized deploy merge.

- **Reviewer craft checks + Gemini mirrors (2026-12-09, owner approved; merged straight into `codex/deploy-playtest` without a PR at Hesham's request):** added a "Craft checks" section to all six reviewers in `.claude/agents/`, `.codex/agents/` and new `.gemini/agents/` (paired-seed measurement and effects-only-watch for `combat-designer`; blast radius and Go/Park/Reject for `cross-reviewer`/`game-director`; user flow and clarity map for `art-director`; real-number economy sims for `game-designer`; fixed pass order for `playtester`). `.gemini/settings.json` loads `AGENTS.md`; `CLAUDE.md`/`AGENTS.md` updated together. Verified: the new section is byte-identical across the three sets, Gemini bodies match Claude bodies, Codex TOML still parses (`developer_instructions` extracted), `git diff --check` clean. Not yet checked: Gemini actually loading these subagents in a real session.
- **Unified region forces — no reserve, no standing armies, no caps (2026-12-06, owner approved & implemented):** Hesham approved removing the reserve-soldier concept, named standing armies, and all army/march caps so every trained soldier immediately belongs to its region's forces and can move freely to any connected owned region or attack directly.
  - `packages/shared`: removed `ARMY_RULES.maxArmies`, `canRaiseArmy` always returns `true`, added `MoveTroopsCommand` in `commands.ts`.
  - `apps/server` & `supabase`: `armyRoster.ts` (`receiveTraining`, `standArmy`, `settleDefenders`, `takeRegionTroops`) stores all stationed forces in `garrisons` (and transparently folds any pre-migration standing armies on read/deduction); `freeArmies.ts` adds `moveTroops` (`POST /rooms/:roomId/troops/move` in `app.ts`); `march.ts` musters attacks directly from region forces without a cap and `readArmies` returns only in-transit armies (`moving`/`marching`/`fighting`/`returning`); added live-season migration `supabase/migrations/20261206180000_region_forces_no_reserve.sql`.
  - `apps/client`: `api.ts` (`moveTroops`), `trainCard.ts` (`garrisonBlocks` shows "قوات الإقليم" without "احتياطي"), `armyView.ts` (`regionMoveTargets`, `regionMovePreview`), `armyCard.ts` (`moveTroopsSheet`), `marchView.ts` (`availableAttackRegions`, `attackOption`), `myArmiesCard.ts` (shows "قوات في الطريق" + "قوات الأقاليم", no 3-army cap or reserve), `regionCard.ts` (adds "تحريك قوات لإقليم تاني" + "هجوم: ابعت قوات من هنا"), `SeasonMapScreen.tsx` (region-forces march & move flows).
  - `apps/worker`: removed `maxArmies` invariant check from `season/report.ts`.
  - Verification: `packages/shared` & `apps/server` typechecks passed (client typecheck has 2 pre-existing V4 `AnySimLog` errors in untouched `ArenaPlayer.tsx`/`TrainingArena.tsx`); focused 7-file regression (`march.test.ts` 25/25, `train.test.ts` 10/10, `freeArmies.test.ts` 5/5, `armyCard.test.ts` 7/7, `armyView.test.ts` 14/14, `bottomNav.test.ts` 3/3, `marchView.test.ts` 23/23) = 87/87 passed; worker suite 5/5 files (13/13 tests, including 4-day bot season) passed; ESLint on all 23 touched files 0 errors/0 warnings; Prettier formatted; `pnpm --filter @mamalik/client build` passed (367 modules).
  - Live rollout (owner authorized 2026-12-06): applied `region_forces_no_reserve` migration to live Supabase (`sssmxfuakzooxovzkaju`); verified 12 standing armies (91 soldiers) folded cleanly into `garrisons` (`standing_armies: 0`, `standing_total: 0`, `garrison_total: 1324`, `transit_armies: 4` untouched). Pushed isolated 27-file commit `0ba5b2b` to `origin/codex/deploy-playtest` (`56221dc..0ba5b2b`, non-force); local `v2-combat-v4` working tree and uncommitted Combat V4 files preserved untouched.
- **Army attack availability and errors (2026-12-06):** observed region attack used reserve garrison counts while server legacy march required one standing army and could attempt a forbidden split at the 3-army cap. Region/foreign attack now selects actual reachable standing armies by ID, shows whole roster, allows switching armies, and links unavailable attacks to the existing armies overview; the overview separates ready/away and reserve troops, and error copy explains the cap without promising a slot frees on return. Server map now reports the original home region as returning destination, not the hostile target. Existing cap, split and march rules unchanged. Focused client 42 tests and server march 24 tests passed; return ETA/destination and returning-vs-reserve availability covered. Final focused client regression 42/42 and client/server typechecks passed; git diff --check clean. A changed army roster now requires reselecting it before sending, and rejected sends refresh the map. Live phone/authenticated verification and deployment not done. Parallel V4 and construction changes preserved on v2-combat-v4. Owner authorized deployment; GitHub commit 56221dce34d2e0f521e6d6c2dff5369f94de7b6d verified as codex/deploy-playtest head (10 files only, non-force update). Direct Git network unavailable; local branch remains v2-combat-v4 with concurrent changes intact. No deployment status or push workflow reported yet. Next: confirm Cloudflare/Northflank rollout and authenticated player verification.
- **Construction affordability bug (2026-12-06):** observed HUD used live game time while region build previews used the last React timestamp (typically up to a minute stale). `apps/client/src/season/SeasonMapScreen.tsx` now ticks the open region sheet at 1s and refreshes on foreground; `regionBuildCard.ts`, `trainCard.ts` and `buildRing.ts` recheck live shortages on tap for site/slot and barracks build/upgrade. Regression `buildRing.test.ts` covers four stale-option cases; 3 focused client files / 24 tests and server `build.test.ts` / 7 tests passed. Client typecheck passed. No economy rules changed. Live player report not authenticated/reproduced; owner authorized isolated deployment to codex/deploy-playtest. Concurrent Combat V4 work preserved. GitHub deploy head verified at `630c401c0a79da5f913d576d8f6fe26f80b52e02` (six intended files, non-force update); GitHub reports no deployment status or push workflow yet. Local Git index/network unavailable, so reconcile local branch later without discarding V4 work. Next: confirm Cloudflare Pages deployment and affected player.

- **Region-only construction recovery (2026-12-06):** Owner clarified that direct build/upgrade clicks on world-map objects should stay removed. `mapBuild.ts` now requires the pick callback and never falls back to the old spotlight tray; `SeasonMapScene.ts` accepts only the barracks training shortcut, allowing other resource/slot taps to fall through to ordinary region selection without slot preselection. Army ring and work dock unchanged. Regression in `SeasonMapScene.test.ts` verifies site/empty-slot picks are not consumed or routed to the legacy tray and barracks picks route to training. Four focused test files passed (23/23); live URL reached login screen but no authenticated verification. Owner authorized deployment; GitHub deploy branch updated to 4304acec3bad5e6a4046f839db64e4d1462ce6fd with exactly four client files and three documentation files, preserving economy changes. Live deployment/rendering remains unverified. Decisions and visual-language updated.

- **Trainer recovery check (2026-12-06):** Original Zero-scroll trainer from `ac0a12d` remains in the local and remote deploy source (`trainCard.ts`, `regionCard.ts`); GitHub deploy branch still returns the portrait strip, selected-unit quantity card and queue. Fixed a training shortcut in `SeasonMapScreen.tsx` that opened the default build tab when attacking without troops; it now opens the training tab directly. Four focused test files passed (25/25). Live client rendering and the owner-reported missing view are not yet reproduced; confirm which entry point/device shows the wrong UI before any rollback. Existing changes preserved; training shortcut included in deploy commit 4304acec3bad5e6a4046f839db64e4d1462ce6fd.

- **Combat V4 (2026-12-06, owner approved implementation and rollout to the currently running season):** replace global action rounds with independently timed squad actions, timestamped replay and continuous movement over a hidden navigation grid. Retain formation planning and the visual identity.
  - **Stage 1 + Stage 3 checkpoint (`packages/shared`, verified 2026-12-06):** implemented full continuous V4 simulator (`sim_version: 7`, `BATTLE_SIM_V4` in `packages/shared/src/config/battleSimV4.ts`, `packages/shared/src/battle/v4/{types,nav,sim}.ts`, `AnySimLog`/`isSimV4Log` in `battle/index.ts`, `BattleReplayView.log: AnySimLog` in `battle/replay.ts`, `seasonCombatV4` + `combatV4` gating in `time/clock.ts`, `training/training.ts`, `formation/formation.ts`). Covers all 7 units (cavalry Charge after >=2 dry steps, catapult min-range/siege priority), all 4 terrains (plain, forest cover/range, mountain rocks/high ground, river ford/wade/dry), fort placement/wall manning/breakable towers/empty wall hits, reserve entry on vacancy, size-neutral charged abilities (`cleave`, `brace`, `volley`, `massMend`), change-only spatial synergies (`phalanx`, `guardedBackline`, `healerSanctuary`), flanking, periodic rout checks, and cohesion/break with pursuit accounting. Verified: `v4/sim.test.ts` (20/20), `v4/nav.test.ts` (3/3), frozen `golden.test.ts` (5/5), `combatV2.test.ts` (13/13), `combatV3.test.ts` (13/13), `sim.test.ts` (20/20), `clock.test.ts` (8/8), `formation/`+`training/` (37/37) all passed; `@mamalik/shared` typecheck passed. Simulated sanity: 4v4 mirror 200 seeds `112/88` (mean `6582 ms`), `+15%` mirror `80/100`, `+50%` 8-squad catapult fort2 assault `99/100`.
  - **Stage 4 checkpoint (`apps/server` + `apps/worker`, verified 2026-12-06):** wired `seasonIsCombatV4` (`clock.ts`), `combatV4` season setting mutually exclusive with `combatV2`/`combatV3` (`rooms.ts`, `app.ts`), `combatV4` gating in `train.ts`, `formations.ts`, `march.ts`, `--combat-v4` CLI flag (`worker/playtest/start.ts`), V4 battle routing (`sim_version: 7`) in `battles.ts` (training) and `march.ts` (arrival), and R3 `guardRemaining` pursuit accounting for `SimV4Log` events (`march.ts`). Audited `journal.ts`, `share.ts`, `worker/season/report.ts` (all read `log->'summary'`, compatible with both `SimLog` and `SimV4Log`). Verified: `@mamalik/server` & `@mamalik/worker` typechecks passed (0), `combatV4.test.ts` + `combatV3.test.ts` + `battles.test.ts` + `rooms.test.ts` + `march.test.ts` (56/56) and `journal`/`share`/`train`/`formations`/`playtest` (40/40) passed; `git diff --check apps/server apps/worker` clean.
  - **Stage 2 + Full V4 Verification checkpoint (`apps/client` + monorepo, verified 2026-12-06):** implemented continuous V4 Phaser replay (`apps/client/src/arena/timelineV4.ts`, `ArenaScene.ts`, `timeline.ts`, `moments.ts`, `narration.ts`, `insight.ts`, `dressing.ts`, `sceneryArt.ts`, `hybridStage.ts`, `hybridCamera.ts`, `share.ts`, `ArenaDemo.tsx` `?combat=v4`). Preserves v4/v5/v6 round-based replay unchanged; for `sim_version: 7`, runs continuous float interpolation along `move` spans (`t..arriveT`), timed projectiles (`hitT - t`), `1x/2x/4x` speed, elapsed Arabic-Indic clock (`formatV4Clock`), interactive scrub bar (`seekV4`), hit-stop, reduced-motion gating, factual V4 `whyBullets`, and V4 narration/moments. Verified: `pnpm -r typecheck` passed (`0`), ESLint on all V4 files passed (`0` errors/`0` warnings), `pnpm --filter @mamalik/client build` passed (`368` modules), `apps/client/src/arena/` `12/12` files (`161/161` tests) passed, full monorepo regression (excluding known 118s `engagementExperiment.test.ts`) `151/153` passed (`2,039/2,041` tests; the 2 failures were `cors.test.ts` load timeout which passed standalone `1/1`, and `digits.test.ts` on pre-existing `format.ts` plus a JSDoc comment in `timelineV4.ts` which was fixed and re-verified), `git diff --check` clean. Visual/mobile browser check of `?combat=v4` and live deployment/rollout remain open.
  - **Next step for rollout:** (1) visual check of `?arena=balanced&combat=v4` and `?arena=walled&combat=v4&v3army` in browser/phone; (2) owner authorization to commit/push compatible V4 code to `codex/deploy-playtest` (keeping live season on `combatV3` during deploy so old/new code stay compatible); (3) once Cloudflare/Northflank deploy is live and healthy, switch the active running season config to `{"combatV4": true, "combatV3": false}` so future battles use V4 without resetting the season or touching resolved battles.
- **Execution/handoff:** (1) isolated shared simulator/log version, plain 4v4, deterministic independent clocks and legal paths; (2) Phaser replay and V3/V4 comparison, continuous interpolation and elapsed clock; (3) all seven units, terrain, forts, guards/reserves, time-based abilities and morale, balance and historical goldens; (4) server/worker routing and all log consumers, verify pending events and rollback, deploy compatible code first, then enable V4 for future battles in the running season without resetting it or rewriting resolved battles. Verify exact live season and health at rollout.
- **Git reconciled (2026-12-06):** verified all 24 dirty code files were byte-identical to `origin/codex/deploy-playtest` `4304ace`; local `v2-balance` moved to `4304ace` with `git reset --mixed` (working tree untouched). Only the V4 docs (GDD, decisions, visual-language, progress) were new; committed and pushed to `codex/deploy-playtest` and `v2-balance`. Docs-only, so deploy changes no gameplay.
- **Resume point:** begin in packages/shared/src/battle/ and config/battleSim.ts; cross-check apps/client/src/arena/timeline.ts, ArenaScene.ts and server services/march.ts. V4 work on branch `v2-combat-v4` off the docs commit. Record every verified checkpoint immediately here and in relevant history, including paths, tests/results, blockers and exact next step so Neon or Claude Code can resume. No V4 tests run yet.

- **Economy rebalance (2026-12-06, owner approved implementation and deploy):** `config/economy.ts`, `economy/economy.ts`, `config/training.ts` transfer ~10% of wood/stone into gold for site upgrades L2+ and all slot-building levels; spearmen/archers transfer 5 wood to gold per recruit. L1 sites, levy, total nominal costs, production, upkeep, build times, and growth unchanged; stored `cost_paid` still drives refunds. 21-day matched PGlite 6-player seed 1 daily-clash runs: baseline gold cap/empty 46%/8%, initial 20%+10/recruit candidate 7%/25% (rejected), final 10%+5/recruit 20%/19%; upgrade refusals 564→533, slot 28→12, train 156→165, site 1→0; all three runs zero invariants. Final 59 focused shared/server/client tests passed; regression run excluding the known long engagement experiment: 144/144 files, 1977/1977 tests passed. Client build, typecheck, formatting/lint verified. Bot runner defaults to legacy combat units; more seeds, V3 and human playtest pending. Only prices change, effective for new orders in existing seasons; no migration or rate changes. Local Git metadata blocked; remote deploy head `694df21` confirmed with prior Gemini updates, direct Git upload blocked by DNS/index permissions; owner confirmed exact destination/payload; GitHub commit `1ee12820725225c217c89ece4da060bf6b0860a8` pushed via non-force ref update to `codex/deploy-playtest`, verified remote head and exactly nine economy files. Northflank API and worker builds pending at verification. Local branch still needs reconciliation once Git metadata is writable (this push confirmation is local).

- **Deployment push confirmed (2026-12-06):** GitHub commit `694df21fe77af56093ee7a601bc2bc301ae36b44` contains the 19 verified local files, and `origin/codex/deploy-playtest` was confirmed at that SHA after a non-force ref update. Northflank API/worker builds reported pending. Local `v2-balance` still needs reconciliation once `.git` metadata is writable; this checkpoint is local and was added after the remote commit.

- **Deployment follow-up (2026-12-06):** full client/server regression passed (`88/88` files, `1,369/1,369` tests). Hesham explicitly authorized pushing the reviewed changes to `atout811/Al-mamalik`, `codex/deploy-playtest`. Remote head rechecked at `cc8faf3`; local Git metadata write restriction remains. Publishing via GitHub is being attempted without changing existing history.

- **Deployment verification checkpoint (2026-12-06):** reviewed 17 pending Gemini files on `v2-balance` (map bake/flight, build/train cards, panel and arena changes, M5 probes). Fixed a concurrent season-end read in `apps/server/src/services/rooms.ts`: re-read season status at the cutoff even if another request handled the event. Corrected the new `gate2M5.test.ts` DB mock, pre-existing garrison fixture, sightings table and lint assertions. Targeted six-file regression: 31/31 passed; workspace typecheck, client production build, client/server ESLint and touched-file Prettier passed. Local Git index is read-only; remote deployment branch verified at `cc8faf3`, but GitHub source upload was rejected pending explicit destination/payload authorization. No commit or deployment occurred. Next: obtain authorization for source upload to `atout811/Al-mamalik`, branch `codex/deploy-playtest`, and reconcile local `v2-balance` when Git writes are available. Physical-phone and friend playtests remain open.

- **Implemented scope (observed in code):**
  - `packages/shared`: `BATTLE_SIM_V3` (`simVersion: 6`, `COHESION_V3` `{ casualtyK: 1.6, pursuit: 0.02, wallStart: 0 }`) with `BATTLE_SIM` (`simVersion: 4`) and `BATTLE_SIM_V2` (`simVersion: 5`) kept byte-for-byte frozen; Heavy Cavalry (`cavalry` / `فارس`, `CAVALRY_V3` `{ hp: 44, attack: 6.5, range: 1, siege: 0.4, moveSteps: 2, chargeMultiplier: 1.5, chargeMinSteps: 2 }`, `TRAIN_UNITS.cavalry`, `squadMax: 10`, speed `1.2`, carry `16`); 4 Charged Abilities (`ABILITIES_V3`: `cleave` zero siege bonus, `brace`, `volley`, `massMend` `+4` cohesion cap `100`; `levy`/`catapult`/`cavalry` passive; size-neutral charge `0..100`, `canonicalSquadSize: 15`, round caps); 3 Spatial Synergies (`SYNERGIES_V3`: `phalanx`, `guardedBackline` excluding tower/highGround, `healerSanctuary`); `COUNTERS_V3` multi-target counters (`spearman > swordsman & cavalry`, `cavalry > archer & catapult`); `seasonCombatV3`, `validateTemplate` ruleset gating.
  - `apps/server`, `apps/worker`, `supabase`: `supabase/migrations/20261206120000_combat_v3_cavalry.sql` + `supabase/apply-live-catchup.sql` (adds `'cavalry'` checks and enables `combatV3: true` / `combatV2: false` on active running seasons); `apps/server/src/services/march.ts` R3 per-guard-squad `{ alive, active }` pursuit-death fix + `formations.ts` `capSquadsForGuard` (`<= 8` total defender squads); `rooms.ts` / `clock.ts` / `train.ts` / `formations.ts` / `app.ts` / `errors.ts` `combatV3` gating (mutually exclusive with `combatV2`, `POST /api/rooms` server default stays `v4`); `worker/playtest/start.ts` `--combat-v3` flag.
  - `apps/client`: `ui/cavalryArt.ts` procedural warhorse (`52×38`, 2 gallop poses) + `Lancer` rider (`0.56×`); `ArenaScene.ts` / `hybridStage.ts` / `sceneryArt.ts` / `dressing.ts` default Living War-Front Diorama + Persistent Battle Scars (`MAX_SCARS = 24`) across terrains/versions, `2 px` gold charge bar inside `30×16` badge + `0xf2c14e` ready aura, sequential 2-step cavalry walk, `650 ms` Round-0 synergy pulse + pills, `timeline.ts` / `moments.ts` / `narration.ts` `v6` playback, `insight.ts` 100% factual `whyBullets`, `ArenaDemo.tsx` `?combat=v3`; `formation/layout.ts` & `season/trainCard.ts` `4+3` 2-row RTL reflow (`>= 44×44 px` touch targets at `360 px`); `FormationScene.ts` `3 px` dashed synergy tethers; `screens/Rooms.tsx` ruleset selector (`CreateRoom` applies `{ combatV3: true }`).
- **Verification (observed at 2026-12-06 01:12 UTC+2):**
  - **Full suite:** `132/132` test files / `1,933/1,933` tests passed (`client` `54` files / `1,162` tests, `server` `16` files / `135` tests, `worker` `5` files / `13` tests, `shared` `57` files / `623` tests — pre-existing note: `pnpm exec vitest run --project shared --maxWorkers=2` passed all `57/57` files / `623/623` tests but exited `1` solely due to pre-existing `engagementExperiment.test.ts` `16 passed` in `118.67s` triggering Vitest's `onTaskUpdate` RPC timeout).
  - **Typecheck / Lint / Format / Build:** `pnpm -r typecheck` passed (`0`); scoped `pnpm exec eslint packages/shared/src apps/server/src apps/worker/src apps/client/src` passed (`0` errors, `0` warnings; `pnpm lint` exited `1` solely on pre-existing untracked `apps/client/.playtest/offline-arena.ts:8:16`); `pnpm format:check` passed (`0`); `pnpm --filter @mamalik/client build` passed (`355` modules, `4.89s`); `git diff --check` passed (`0`).
  - **Key test files:** `golden.test.ts` `5/5` passed (v4 byte-identical), `combatV2.test.ts` `13/13` passed (v5 unchanged), `combatV3.test.ts` `13/13` passed (`simulated`: `pools +15%` diff-comp `plain 75.63% / forest 75.47% / mountain 71.41% / river 77.19%`, same-comp `94.17 / 94.17 / 90.83 / 89.58%`, `fort +0% f2/f3 <= 1%`, `fort +50%+catapult f2` `plain 99% / forest 99% / mountain 53% / river 84%`, parity `1×60 vs 4×15` `swordsman 93.0% / archer 48.5% / sword+support 60.0%` & `2×60 vs 8×15` `68.5%`, feel & comeback `v5` `22.39%` [`45/201`] vs `v6` `34.95%` [`72/206`], median `8` rounds, loser alive `36.38%`), `arena/layout.test.ts` + `formation/layout.test.ts` `72/72` passed (`59 + 13`), `digits.test.ts` `3/3` passed.
  - **Playwright visual verification (`observed`):** inspected at `360×640`, `390×844`, `430×812` with `0` console/page errors; screenshots saved in `.playtest/review/v6/` (`01`–`13`, covering plain/mountain/river/forest arenas, Why Card, attack/defence formations, live map, capital sheet, 7-unit zero-scroll trainer, no-barracks CTA).
- **Zero-Cost ($0) Visual, Shader & Animation Upgrades (2026-12-06, client-only):**
  - **Implemented scope (`apps/client` only; `shared`/`server`/`worker`/`supabase` untouched):**
    - _Shaders & 12-Kingdom Identity:_ `ui/shaders/paletteSwapFilter.ts` (`FilterPaletteSwap` WebGL `BaseFilterShader` + GPU `DynamicTexture` one-time baking with CPU `swapPixels` fallback), `ui/shaders/waveShaders.ts` (`FilterWaterRipple` + `FilterWindSway`), `ui/emblemArt.ts` (12 distinct kingdom emblems + `emblemIconKey`), `season/factionArt.ts` (`colorTexture` GPU-first bake + `CanvasTexture` guard), `screens/roomArt.ts`, `formation/FormationEditor.tsx` & `FormationScene.ts` (12-color palette swap, header emblem, WebGL gold selection glow).
    - _Battlefield & Combat Upgrades:_ `ui/cavalryArt.ts` (5-frame gallop + deeper pixel shading), `ui/catapultArt.ts` (reinforced timber, torsion skein, spoked wheels, Mamluk pennant), `arena/arenaParticles.ts` (leaf scatter, hoof dust, metal sparks, river splash, persistent smoke capped at `4`), `arena/arenaAtmosphere.ts` (Cairo-time `day`/`dusk`/`night` ColorMatrix + Vignette on world camera + additive torch pools + water/banner wave shaders), `arena/hybridStage.ts` (`tilesetTexture(1..5)` per terrain), `arena/dressing.ts`, `arena/ArenaScene.ts` (40–60 ms tactical hit-stop coexisting via `stopUntil`, bounded shakes, squash & stretch, `FILL` white hit flash, ability/charge glow, Arabian gatehouse overlay preserving `fortTexture()`), `arena/ArenaDemo.tsx` & `arena/ArenaPlayer.tsx`.
    - _World Map Upgrades:_ `ui/arabicDioramaArt.ts` (procedural Tiny Swords date palms, sandstone dome, fortified Arabian gatehouse, Mamluk swallow-tail banners `0..11`), `season/mapAtmosphere.ts` (Cairo/truce `day`/`dusk`/`night` world-camera grading + torch pools, keeping `this.ui` HUD unfiltered), `season/mapGround.ts` (all 5 tilesets, mountain plateau relief, Arabesque sand patches, citadel plaza, `FilterWaterRipple` on sea `TileSprite` with `setFiltersFocusContext(true)`), `season/mapLife.ts` (`fire1..3`, `goldglow`, grazing/wandering sheep), `season/mapArmies.ts` & `season/mapArmyUi.ts` (emblems + close-zoom forest leaf scatter), `season/SeasonMapScene.ts` (props, up to 3 `FilterWindSway` banners, emblem nameplates, full `prefers-reduced-motion` gating).
  - **Verification (`observed` 2026-12-06):** `pnpm -r typecheck` (`0`), `pnpm exec eslint packages/shared/src apps/server/src apps/worker/src apps/client/src` (`0` errors/`0` warnings), `pnpm format:check` (`0`), `pnpm --filter @mamalik/client test` (`71/71` files, `1,222/1,222` tests including `16/16` files / `144/144` M1–M3/Arena/Formation/Shader boundary tests), `pnpm --filter @mamalik/client build` (`362` modules, `0`), `git diff --check` (`0`); Playwright Chromium WebGL + `reducedMotion: 'reduce'` verified across Arena (`balanced`/`walled`/`mountain`/`forest`/`river`, `mood=night`), Formation (`renderOnDemand`), isolated World Map (`.playtest-gate2`: day close/far, `20:30` Cairo dusk, `03:00` truce night) with `0` console/page/shader errors, plus GPU `DynamicTexture` vs CPU `swapPixels` parity (`32,939` opaque pixels, `0` mismatched).
- **Open gates & live deploy note:**
  - **Live Supabase migration applied (`2026-12-06`):** `combat_v3_cavalry` (`20261206082653` in `supabase_migrations`) applied to live Supabase (`sssmxfuakzooxovzkaju`); all 5 unit-type CHECK constraints (`garrisons`, `army_units`, `training_queue`, `formation_templates`, `formations`) verified with `'cavalry'`, and active running season `0d299ae7-32f7-404d-9ddf-23d7d11a92de` switched to `{"combatV2": false, "combatV3": true}` (keeping `days: 21`, `speed: 8`, `truce: false`, `dailyClash: false`).
  - **Human / mobile validation (`needs real friends`):** friends playtest for combat fun & pacing, plus physical phone check for Phaser Arabic RTL rendering and touch feel.
  - **Branch state:** committed on `v2-balance` and pushed to `origin/codex/deploy-playtest` (`origin/v2-balance` still at `ac0a12d`; also note earlier staged daily-clash production activation gate remains open until live Postgres concurrency/recovery is verified).

### Completed in code

- 2026-12-23 · Added manual guide replay in the season menu and lobby. `pnpm --filter @mamalik/client test` passed 1,206 tests including the new `guide/guide.test.ts` regression for training reset and existing barracks.

- 2026-12-14 release check for soldier-motion. Client vitest run src/duel src/gallery 64/64 and shared DUEL_MATRIX=all vitest run src/duel 18/18. Client build passed but omits duel.html. Duel start.ts runs locally with seed 42. Server app.ts room settings and services/battles.ts stop at V4. No live V5 season support.

- 2026-12-14 V5 duel art trial, apps/client/src/duel/{vertical,flight,flight.test,figures,motion,motion.test}.ts. Seven roles face along movement or aim. Arrows, arcing stones and healing lights arrive on recorded ticks. Observed Chrome 360x680 river seed 42 at 1x, all three in flight, no page errors. Cavalry silhouette changes abruptly on side turns. Client vitest run src/duel src/gallery 64/64, typecheck, ESLint apps/client/src/duel passed. Phone and accelerated browser review pending.

- 2026-12-14 V5 duel prototype only. apps/client/src/duel/{motion,motion.test,figures,start}.ts sample preparation, recovery, idle loss reactions and falls from replay time. Observed Chrome 360x680 river 1x movement and healing without page errors, crowded middle bridge before final archer adjustment. Client vitest run src/duel src/gallery 60/60 including sampled arrow release at 1x/2x/4x, client typecheck and ESLint apps/client/src/duel passed. Physical phone pending.

- **V4 full deployment checkpoint (2026-12-10):** `formation.ts` uses legal free tiles before increasing squad sizes. `services/formations.ts`, `march.ts` and the training endpoint use roster-aware deployment. `FormationScene.ts` removes the reserve strip and uses the available space for the board. Migration `20261210210000_full_battle_deployment.sql` expands the persisted formation limit. The focused formation, arena, replay, march and compatibility suites passed 327/327 tests across 27 files. Workspace typecheck, client production build, touched TypeScript lint and formatting, and `git diff --check` passed. Verified 600 vs. 600 starting placement, exact accounting, saved reinforcements, 12,000 levies above the old ceiling, and separate guard pursuit accounting across raids. Simulated 100 seeds per side in the swordsman comparison. With 120 soldiers on each side on plains, two concentrated squads beat eight spread squads 100/100 when attacking and 100/100 when defending. At 600 each, both plans deploy ten squads and the same comparison on plains returned 52/100 attacking and 49/100 defending. In the level-3 fort fixture at 600, the attacker won all runs with either plan. These are scenario results. Broader balance is open.

- **Regression cleanup (2026-12-09):** `format.ts` formats the legacy error count through `arDigits`, `arena/insight.ts` explicitly types an inactive synergy timestamp, and `visualUpgradeBoundary.test.ts` verifies daylight for normal play and explicit demo overrides. `combatV4.test.ts` fixes terrain to plains and uses a level-3 fort so the guard actually loses a soldier to the existing 2% pursuit rule while surviving into the next raid. The test also verifies that paid levies stay separate. `pnpm exec vitest run --project client --project server --project worker --maxWorkers=4` passed 95 files / 1,405 tests. Final client rerun passed 72 files / 1,246 tests. `pnpm -r typecheck`, client build, touched-file ESLint and Prettier, and `git diff --check` passed.

- **Returning army redirect checkpoint (2026-12-09):** `march/redirect.ts`, `time/clash.ts`, the server march service/routes and Phaser map sheets now replan from the current road position. A fresh route supersedes the old scheduled return and preserves carried loot. `pnpm exec vitest run apps/server/src/march.test.ts packages/shared/src/march/redirect.test.ts packages/shared/src/time/clash.test.ts apps/client/src/season/armyView.test.ts apps/client/src/season/seasonM3.test.ts --maxWorkers=4` passed 5 files/54 tests. Shared, server and worker typechecks, touched-code ESLint, and the client production build passed. Edge touch at 390×844 issued both orders against an isolated PGlite game, including the exact road-end position during truce. Both confirmed with HTTP 200, unchanged road position, and retained cargo. The fresh attack exposed an immediate defender warning. The route planner now drops a completed first road at a junction so PostgreSQL's `start_fraction < 1` constraint is satisfied. The broad server/worker run passed 158 tests and reproduced the existing R3 Combat V4 guard failure on the picker branch. Client typecheck still reports the existing `arena/insight.ts:188` error. Physical phone and live deployment are pending.

- **Map region picker (2026-12-08):** `SeasonMapScreen.tsx`, `armyCard.ts`, `marchCard.ts`, `seasonNav.ts` and `styles.css` reuse highlighted Phaser regions for troop transfer and attack source/target. Transfer starts with no selected destination; cancel restores the draft, and changed attack targets request a new preview. `pnpm exec vitest run --project client src/season` passed 22 files/894 tests. Edge touch at 390×844 transferred 4 levies through the isolated server after checking cancellation and invalid taps; 360×640 and 390×844 verified changing attack origin and target with live previews. Physical phone unverified. Full client suite still reports the existing digit and night-mood boundary failures; typecheck still reports the existing `arena/insight.ts:188` error.

- `packages/shared/src/battle/normalize.ts` and `normalize.test.ts`: opt-in candidate using 15-person
  normalized squads, preferred placement, a board cap of 8 per side, overflow and explicit reserves.
  All input troops accounted for; candidate logs use a separate version. Exported via `battle/index.ts`;
  candidate config in `packages/shared/src/config/battleSim.ts`. The production simulator is unchanged.
- `apps/client/src/arena/ArenaDemo.tsx`: DEV-only comparison flag `combat=v2` (no server or login required).
- `apps/server/src/services/formations.ts` and `apps/server/src/formations.test.ts`: fixed home guard leaking
  into editable formations and template unlink. Guard remains separate in the editor and still fights.
- Validation: 95 test files / 1,627 tests passed; all workspace typechecks and touched-code lint passed.
  Visual/mobile gate remains open (earlier local browser attempts blocked).
- Replay/formation UX checkpoint (2026-12-04): `arena/narration.ts` no longer gives the attacker credit for
  tied kills; `ArenaScene.ts` shows the terminal reason and recorded broken defenses or rout count on the
  existing paper result card. `formation/layout.ts` reflows the reserve strip into two rows and increases
  tray spacing; all 1–8 slots are at least 44 px at 360/390/430 width in geometry tests. No new art or
  components. `arena.test.ts`, `formation/layout.test.ts` and `battle/golden.test.ts`: 24 tests passed;
  touched-code ESLint passed. Rendering/Arabic/touch interactions not verified: browser navigation denied.
- Final regression after expanded diagnostics and UX: 96 test files / 1,633 tests passed (`pnpm exec vitest
run --reporter=dot --silent`), all four workspace typechecks and touched-code ESLint passed; production
  golden fixtures passed. Branch creation retried and failed (read-only `.git/refs`); still on `v2-balance`,
  uncommitted, with prior user changes intact.
- Post-option-B regression (2026-12-04): 98 test files / 1,636 tests passed (`pnpm exec vitest run
--reporter=dot --silent`), all four workspace typechecks, touched-code ESLint and legacy golden fixtures
  passed. New reserve/target diagnostics and retry regression are experimental; default production unchanged.

### Evidence and decisions still open

- Foundation diagnostic checkpoint (2026-12-04): added opt-in `experiment` flags in `battleSim.ts` / `sim.ts`
  and reproducible `battle/foundation.test.ts` (11,200 runs, 100 common seeds per cell, 4 terrains, 7 matchups,
  4 variants). All troop accounting checks passed. Plain mixed mirror permanent loss A/D 92/91%; attack
  floor 25% = 92/91%, 50% = 93/92%; neither solves attrition. Fixed-deployment ~+10% still wins 96–99%
  on plain. Greedy-stall detour reduces mountain sword mirror timeouts from 99% to 88%, insufficient;
  river sword attacker wins 2% baseline / 0% detour. No variant selected; default simulator config unchanged.
  The early-leader metric is net casualty share at round 5, not engaged combat power.
- Combat reviewer independently ran 13,600 exploratory simulations: guaranteed rout at 50% reduces plain
  mirror losses to ~69/68%, but normalized +50% attacks versus level-2 fort fall from 17% wins to 0% on
  plain; reject as-is. Normalization ordering/overflow and missing squad orders can confound size comparisons.
  Cross-review: the detour is only a stall fallback to the same foe, not full pathfinding; add reachable-target
  routing, reserve retry, deployed/reserve counts and fort breach tests before proposing rules. All findings
  are simulated/code-observed, not friend-playtest evidence.
- Follow-up reachability checkpoint (2026-12-04): experimental `reachableTarget` performs weighted search
  to any reachable attack cell with existing water delay; expanded `foundation.test.ts` to 24,000 runs
  (5 variants, 4 terrains, 12 scenarios, 100 seeds). Includes mirrored careless formations, wall breach at
  +50%, fixed vs pre-normalization size changes, and legal board/rock move checks. Passed accounting and
  movement checks. Plain mirror win 42% -> 49%, but permanent loss 92/91% -> 93/93%; mountain sword
  mirror timeouts 99% -> 90%, river sword wins 2% -> 1%. +50% normalized into 3 walls: plain wins 26% ->
  44%, forest 79% -> 94%, mountain 3% -> 0%. Pre-normalization +10% remains 99% wins on plain (114 vs
  113 initially deployed soldiers; rest are reserves). This is a diagnostic, not a viable final rule.
  Movement legality checks do not prove no oscillation or that wall interactions are optimal.
- 30,900 prototype runs across the three experiments (8,100 + 8,400 + 14,400), plus earlier review sweeps.
  Normalization reduces 2x60 vs 8x15 sword stacking from 100% to 47% attacker wins on plain; no claim that
  all battles are balanced. At +10% mixed troops, wins still 98–99%; equal-army attacker casualties ~92%.
  Rough terrain sword-only attacks win ~1% due to pathing/timeout. All candidate sizes and numbers remain
  experimental; do not silently change GDD or connect the candidate to real battles.
- Prior damage caps and power-curve variants either preserved or reversed the dominant stacking strategy.
  Do not rerun the same narrow tests as a substitute for fixing attrition, targeting and timeout.
- Owner approved option B (2026-12-04): modest numerical advantage remains tactically contestable.
  GDD §8 and decisions updated: exploratory 65–80% at +15% comparable armies; 90%+ at substantially
  greater advantage, not a guarantee across terrain or forts. Specific candidate mechanics still unapproved.
- Reserve checkpoint (2026-12-04): `battle/reserveExperiment.test.ts` adds 86,400 held-out runs (4 variants,
  4 terrains, forts 0/1/3, +0/10/15/30/50%, mirrored sides, 200 seeds/cell). Retry blocked vacancies and
  delay reinforcement 2/4 extra rounds are opt-in flags; direct 1x1-board test reproduces a lost entry
  and confirms retry enters on round 2. Plain equal baseline 48.5% attacker wins, 92/91% permanent loss.
  +15% stronger side wins 100/99.5% (attacker/defender); retry unchanged on highlighted cases, delays still
  98.5–99%. +50% attack into level-3 fort on plain drops from 4% to 0–0.5% with delays. Reject delays as
  a balance solution. Accounting checks and legacy golden fixtures pass; no live rule change.
- Combat specialist held-out allocation sweep (11,200 runs): cap 20 vs 15 improves +50% attacks against
  level-2 fort from 17% to 92% plain, but +15% plain win stays 98–100%, mountain fort remains difficult.
  Separate 3,200 run replay-only army-morale threshold study at 50% depletion reduces plain equal losses
  to ~51%, but ends after ~5.6 rounds and harms fortress attacks; reject as universal rule. Wounded vs
  permanent casualties is a distinct future hypothesis, not approved.
- Targeting checkpoint (2026-12-04): `battle/targetExperiment.test.ts` compares baseline vs predicted
  damage reservation across 16,000 held-out runs (4 terrains, 10 matchups, 200 seeds, 2 variants). The
  opt-in candidate respects focus/archer priorities, avoids predicted overkill when alternatives exist,
  and exposes skipped-attack diagnostics separately from stored logs. Plain equal wasted attacks per
  side drop 5.57/5.29 to 2.16/2.12, but +15% larger-side wins remain 97.5–99%; plain +50% against
  level-2 fort drops 17.5% to 0%. Equal losses rise 91/91% to 93/92%. Reject as standalone balance
  change; accounting and production golden fixtures pass. No proof of fun or usability.
- Cross-review/director synthesis: do not combine rejected variants or continue blind parameter tuning.
  Reserve retry is a liveness candidate only; idle rounds mean no decisive logged event, backtracks mean
  immediate return to a prior cell, neither proves a stall. Next isolate new engagement model with
  per-round deployed strength, reserve timing, suppression and combat-capacity feedback; separately assess
  wounded/persistent losses. New rules need owner approval before wiring live combat. Approved daily clash
  and existing UI verification can proceed independently.
- Combat specialist continuation (2026-12-04; simulated, scratch only): 37,600 held-out runs across
  retarget/spillover, replay-only breakthrough conditions, and six varied placements. +15% larger attacker
  still wins average 91–99% across terrains with varied plans. Conserved spillover reduces wasted hits but
  worsens fortress attacks; micro reserve waves did not outperform concentrated reserve; discard as balance
  fixes. Breakthrough criteria rarely trigger because current movement chases elimination. Candidate objective-aware
  movement/engagement requires a distinct prototype before a rule recommendation.
- Engagement-model checkpoint (2026-12-04, Claude; simulated): combat-designer proposed M1 (effective strength
  `min(frontCap, size×(men/size)^0.5)` + archer suppression ×0.85) and M2 (side cohesion, break + 15% pursuit,
  back-column push, flank ×1.3). Both opt-in in `battleSim.ts` (`experiment.effectiveStrength`, `.cohesion`) and
  `sim.ts`; `types.ts` adds `cohesion`/`break` events and reason `broken`. New
  `battle/engagementExperiment.test.ts` (4 same-composition plans, 16 pairs, 4 terrains, +0/15/30/50, forts
  2/3, 100 held-out seeds/cell, ~26k runs/variant). Baseline/M1/M2/M1+M2: plain +15 larger wins 96/95/88/87%;
  equal plain loser dead 74/74/76/76%, winner dead 41/41/38/37%; +50 vs fort2 plain 9/46/5/25%, mountain 0%
  everywhere; M2 ends every equal plain fight by break (~round 14). No variant passes the +15%, fort or
  loser-dead thresholds; no rule proposed. Verified: experiment + golden 13/13 tests, shared 554 tests,
  `pnpm -r typecheck` clean; default sim unchanged. Cross-review: all plans share one composition, so the
  test cannot measure counters; "same-plan ≥85%" conflicts with plan-averaged 65–80%; dead/wounded split is a
  fixed diagnostic formula, not sim output. Observed fort confound: the defender "line" plan puts squads on
  wall cells [0,1–3] and tower cells [1,1],[1,3]; `validateSide` never rejects squad-on-piece (GDD §8 says
  archers stand on towers; squads on walls unspecified). Fort numbers unreliable. Director recommendation
  (not approved): settle squad-on-piece rule, add asymmetric compositions, re-measure baseline vs M1+M2,
  tune M2 only against an owner-stated battle-feel target. Owner answered 2026-12-05 (decisions.md, GDD §8).
- Fort placement + re-measure checkpoint (2026-12-05, Claude via Sonnet agent; verified by orchestrator):
  new `battle/placement.ts` (one rule for sim, server, client): only archers on towers, nobody on walls. Sim
  `validateSide` rejects violations; server save returns `formation_bad_placement` (409, Arabic text in
  `format.ts`); `formationToSimSide` deterministically relocates legacy illegal squads (nearest free legal
  cell, else reserve; totals exact); client `formation/draft.ts` blocks illegal drops. Arena dummy `walled`
  made legal; `sweep.test.ts` wall test now puts guard behind the wall (break-rate threshold 0.9 → 0.6);
  golden `assault-on-wall-mountain` fixture repaired through `relocateIllegalSquads` and regenerated (only
  that golden changed). Known gaps: in-battle movement still lets defenders step onto their own wall (golden
  round 3 shows it) and the `noRout` exemption for defenders on a standing piece (`sim.ts` ~696, GDD §8
  rout line) conflicts with the new rule: owner question pending. UI `resolveDefence` cells not relocated
  until next save; fence allows a squad on it (unchanged); no trap piece exists in code.
  Re-measure (simulated, legal forts, 4 compositions, roles alternate): +15% different compositions
  plan-averaged plain/forest/mountain/river: baseline 95/93/97/93%, M2 83/83/84/79%, M1+M2 84/82/82/79%
  (target 65–80%: fail except river). Same comp+plan: M2 87/93/93/87%. +0 vs fort2/3: 0% everywhere (pass).
  +50 vs fort2: baseline plain 63%, forest 76%, mountain 31%, river 27%; M2 drops to 19/26/3/3%. M2 grid
  (k, pursuit): chosen 1.6/0.05 → median 8 rounds, loser alive 35% (target 40%: fail); k 1.8 reaches 41% at
  7 rounds. Full regression 101 files / 1,666 tests passed; `pnpm -r typecheck` clean.
- Wall rule follow-up (2026-12-05, owner approved "nobody steps on a wall; the squad behind it holds"):
  `battleSim.ts` adds `blocksOwn` (wall true) and `noRout` now means the friendly squad one cell behind;
  `sim.ts` `passable` blocks own side on a standing wall, rout check uses the cell in front. Typecheck clean.
  **Observed consequence:** walls lose almost all value, because their damage shield (`bleed`) and melee
  contact only applied to a squad standing on the wall. `sweep.test.ts` "a wall needs a much bigger army":
  +15% attacker vs `walled` now wins 89.6% (expected < 10%); golden `assault-on-wall-mountain` changed.
  Owner chose (2026-12-05) "the squad behind mans the wall"; implemented in `sim.ts` (`mannedWall`, `fightX`,
  `shelterOf`): the defender one cell behind a standing wall targets and is targeted as if from the wall cell,
  takes the wall's existing `bleed` shield (wall hp absorbs the rest), holds on `auto`, never routs while the
  wall stands; that wall gives it no extra arrow cover (avoids double counting). `sweep.test.ts` `walled` is now
  a player-like legal setup (melee/archer behind the walls); original thresholds restored and passing (+15%
  < 10% wins, +50% ≥ 90%, wall-break > 0.9); new test: no move onto a standing wall and zero routs behind one
  across 200 seeds. Golden `assault-on-wall-mountain` regenerated again. Full regression 101 files / 1,666
  tests passed; typecheck clean; touched files lint/prettier clean. GDD §8 and decisions updated. Not live;
  replay/UI rendering of "manning" not checked on a phone. Engagement experiment rerun after the change
  (10/10 tests; simulated): +15% tables unchanged (no forts there; +15 grid uses 20 seeds/cell). +50 vs
  fort2 per plain/forest/mountain/river: baseline 83/67/28/57%, M2 24/26/1/3%, M1+M2 31/41/5/4%; +0 vs
  fort2/3 still 0%. M2 still makes forts near-impregnable; likely suspect its +12 cohesion per wall
  (hypothesis, untested). Next: isolate that before any M2 recommendation.
- Wall-cohesion ablation (2026-12-05; simulated, owner asked to run it): new forts-only describe in
  `engagementExperiment.test.ts` (fort 1/2/3 × +0/+50 × 4 terrains, 4 attacker plans × rotating defender
  plans, 100 seeds per plan; M2 uses calibrated k 1.6 / pursuit 0.05). Run with `pnpm exec vitest run
packages/shared/src/battle/engagementExperiment.test.ts -t "calibration|ablation"` (2 passed). +50 vs fort2
  plain/forest/mountain/river: baseline 83/70/27/60%; M2 23/26/3/1%; M2 wallStart 0 84/82/38/58%; M2 without
  both wall terms 81/78/36/58%; M1+M2 wallStart 0 92/90/43/67%. +0 vs fort2/3 ≤ 9% in every arm. Confirms the
  +12 per-wall defender cohesion caused the fort collapse; `wallBrokenLoss` barely matters. Mountain/river
  +50 vs fort2 stays < 50% in every arm, baseline included (terrain issue, not M2). +0 vs fort1 (all plans
  averaged) plain 10–18%, forest 31–40%, mountain/river ≤ 6%. Removed `Date.now` timing from the test (lint).
  No rule change; M2 still experimental.
- Codex-review correctness fixes (2026-12-05, Sonnet agent; verified by orchestrator): `sim.ts` `passable` and
  `freeCellNear` now take the squad, so non-archers never move or enter from reserve onto a tower; client
  `draft.ts` swap checks the swapped-away piece's landing cell; `normalize.ts` keeps squad orders and skips
  illegal fort cells (still opt-in); experiment uses explicit `CHOSEN_COHESION = { casualtyK 1.6, pursuit 0.05,
wallStart 0 }` (no shared mutable state); `simVersion` 3 → 4 (server only stores it, client accepts ≥ 2;
  all five goldens regenerated, the four untouched ones changed only the version tag). New
  `battle/towerRule.test.ts`, normalize and draft regressions. 103 files / 1,697 tests passed, typecheck clean.
  Stale wall-entry counter remains in `engagementExperiment.test.ts`.
- Combat-designer proposals for the three remaining gaps (hypotheses, not run): shared cohesion denominator
  (gap 1, +15% too high), convex cohesion drain `casualtyK 1.2 × (1 + 1.5 × cumLost%)` (gap 2, loser alive),
  mountain rocks only at x=3 (gap 3; river already passes at 58% under the new base).
- Arms A–F sweep (2026-12-05, Sonnet agent; re-run and confirmed by orchestrator; simulated): opt-in
  `experiment.sharedDenominator`, `experiment.mountainRocksX`, `COHESION.casualtyConvex` (0 = unchanged);
  describe "arms A..F" (`ARMS_SEEDS=100 pnpm exec vitest run …engagementExperiment.test.ts -t "arms A..F"`).
  A (base M2): +15 diff-comp plain/forest/mtn/river 81/83/85/79%, same comp+plan 88%, equal median 8 rounds,
  100% break, loser alive 35%, +0 f2/f3 ≤ 8%, fort1 best template 13%, +50 f2 85/81/40/57%. B shared
  denominator: +15 54–59%, +50 f2 0–8% (size becomes a liability; cross-review: drop B/D). C convex: +2 pts
  alive. E (rocks x=3 only): mountain +50 f2 40 → 81%, nothing else moves. Grid: ≥ 40% alive only at 6–7
  rounds. +15 grids use ~14 seeds/cell (±12 pts noise). Cross-review: gap 2 near-structural (per-round
  lethality); fort1 "smart plan" not measurable by 4 templates. Director brief (not approved): freeze A,
  E as candidate, gap-2 lever, keep M2 experimental. Owner questions asked 2026-12-05.
- Owner answers 2026-12-05 (decisions.md): loser ~35% accepted; +15 gap worked via formation/composition;
  rocks unchanged (E rejected), siege weapon instead (sim-only, minimal barracks unit, breaks walls and
  out-ranges archers, rocks still block; catapult art first if it passes); M2 stays experimental.
- Pools harness (2026-12-05, Sonnet agent; re-run and confirmed; simulated): describe "pools: +15 composition
  and planning" — 40 seeded random comps (≥1 of each counter type, ~120 men), rule plans line/fist/wing/kite
  - scouted counter-lane, best response chosen on tune seeds and judged on held-out. M2 base A0: +15 larger
    side (random comps × plans) plain/forest/mtn/river 70/70/68/71% (target 65–80 ✓); best-response smaller
    side 27–32% (25–40 ✓); same comp+plan 86–91%. **The earlier 81–85% gap was a harness artifact
    (near-identical comps).** Opt-in `experiment.counterSeeking` (T) adds 3–5 pts to best response but drops
    +50 vs fort2 plain 84→71, river 59→30; counterMultiplier 1.75 (K) changes little. Neither needed.
    `pnpm exec vitest run src/battle/engagementExperiment.test.ts -t pools` (in packages/shared): 3 passed;
    full suite 105 files / 1,723 tests passed; typecheck clean. Remaining A0 gap: mountain +50 vs fort2 41%.
- Catapult sim-only experiment (2026-12-05, Sonnet agent; re-run and confirmed; simulated): opt-in
  `experiment.siege` (`SimSiegeConfig`, `CATAPULT` in `battleSim.ts`; unit rejected unless the flag is set;
  live `SimUnit`/goldens untouched). Final stats: 5 men, hp 20, attack 4 (×0.5 vs squads), range 5 (archers 4,
  5 on a tower), min range 2, moves on even rounds only, siege 1.4; prefers the archer on a tower (towers keep
  hp 0; hit uses the siege multiplier — a small rule invention) else a squad sheltered by a wall/fence;
  archers target healer then catapult; no change to rocks/high ground. New `battle/siegeExperiment.test.ts`
  (8 tests). Attacker swaps one 20-man levy squad for the catapult; 400 held-out battles per cell. +50 vs
  fort2: mountain 39.8 → 64.8% ✓, river 56 → 76.8% ✓, plain 83 → 92.3% (designer guard ±5 ✗), forest
  82 → 94%; +0 vs fort2/3 ≤ 4% everywhere ✓; open-field equal 52.8 → 47.8% (not an always-pick) ✓; catapult
  destroyed in 74–100% of fort battles ✓. Tuned siege over 6 values on tuning seeds (3.5 made plain +0 hit
  25%). 106 files / 1,731 tests passed; typecheck clean; goldens unchanged by this work. Owner decision
  pending: accept that it helps every +50 assault, then art (catapult), economy and GDD.
- Owner approved the catapult 2026-12-05 (decisions.md; GDD §7 unit table + bullet; siege no longer
  deferred for the catapult only). **Live-rules gate failed** (Sonnet agent, `SIEGE_LIVE=1` in
  `siegeExperiment.test.ts`, n=400/cell, simulated): without M2 the catapult barely helps or hurts — +50 vs
  fort2 mountain 30.8 → 32.8%, river 58.8 → 52.3% (fort3 55 → 38%), open-field equal 48.8 → 36.6%; plain +0
  stays 0%. Siege 2 fixes mountain (85%) but overshoots river fort2 (92%) and it rarely dies; siege 3 makes
  forts fall almost always; open field unchanged. Its approved numbers only work with M2. Nothing wired.
  Owner decision pending on how to proceed.
- Owner chose 2026-12-05: ship catapult + M2 together as an opt-in "Combat V2" ruleset per test season.
  Backend wired (Sonnet agent; verified 109 files / 1,748 tests, typecheck clean, goldens pass):
  `BATTLE_SIM_V2` (cohesion `COHESION_V2` k1.6/pursuit 0.05/wallStart 0 + `CATAPULT`, simVersion 5),
  `battleSimFor(flag)`; default `BATTLE_SIM` unchanged (v4) and still rejects catapults. Season
  `config.combatV2` (default off) set by `POST /rooms/:id/settings { combatV2 }` (`bad_combat_v2`);
  `seasonBattleSim` used in `march.ts` `completeArrival` (march/raid/bandit/clash) and practice arena
  `battles.ts`. Catapult: barracks level 2, per man food 60/wood 100/iron 30/gold 15, 150 s, upkeep food 3 +
  gold 0.75, squad max 5, march speed 0.6, carry 2 (agent picks: unlock level, speed, carry need owner
  sign-off); auto formation adds column-2 cells. Migration `supabase/migrations/20261205120000_combat_v2_catapult.sql`
  (unit-type checks; not applied anywhere; `apply-v2-live.sql` not regenerated). Tests: shared
  `combatV2.test.ts`, `formation/catapult.test.ts`, server `combatV2.test.ts`. Open: client UI (owner toggle,
  training/formation/march lists, catapult art, cohesion/break replay), practice arena cannot field catapults.
- Combat V2 client (2026-12-05, Sonnet agent; verified 111 files / 1,758 tests, typecheck clean): owner chips
  row "قواعد المعارك الجديدة (تجريبية)" in the Phaser lobby card in `screens/Rooms.tsx` (`api.roomSettings`),
  season-map chip when on; `src/rules.ts` (`setCombatV2`, `rosterUnits`) drives train/garrison/march/formation
  lists so the catapult shows only in V2 seasons; `draft.ts` caps catapult squads at 5. `ui/catapultArt.ts`
  draws the catapult with Phaser graphics (frame, wheels, pennant, arm); arena uses pack Pawn crew,
  `Rock2.png` stone on an arc, `Explosion_02` on wall hits, `Dust_01` on squads, Wood Resource log pile.
  Replay: `arena/timeline.ts` frames carry `cohesion`/`broken` (null for v4 logs), slim gold cohesion bar under
  each strength bar, `break` narration "صفوف جيش X انهارت", ribbon and result reason. Tests
  `arena/combatV2.test.ts`, `rules.test.ts`, draft cap. Not yet seen on any screen: tray of 6 cards at 360 px
  (~50 px), Arabic RTL on new chips/narration, catapult readability at ~44 px, cohesion bar fit/contrast, arm
  and stone timing. Visual-language entry for the catapult not yet written.
- Combat V2 playtest harness (2026-12-05): `apps/worker/src/playtest/start.ts` gains `--combat-v2` (calls
  `setSeasonSettings({ combatV2: true })` before the season starts); `.claude/launch.json` adds
  `playtest-v2-api` (`--players 4 --speed 360 --reset --combat-v2`, `PLAYTEST_DIR=.playtest-v2`, ports
  3110/5190) and `playtest-v2-client`. Orchestrator observed at 375 px: season-map chip "معارك جديدة (تجريبي)"
  renders, no console errors. Playtester (Haiku, HTTP API; the bot CLI does not exist yet): barracks L1 → L2,
  catapult training accepted in the V2 season at food 60/wood 100/iron 30/gold 15 per man (a 5-batch was
  refused for resources: capital has no iron income); 3 catapults alone attacked a bandit wild region at 14:50
  Cairo (daily clash flag not on in this run, expected) and broke in round 2; replay at 375 px showed the
  catapult stack, cohesion bars, round narration and result card. Not reached: train card, formation tray,
  wall/tower drop, stone arc/explosion (no walls), real phone. Reported issues: replay canvas black until a
  resize in a hidden pane (likely pane-only); tapping the capital at 375 px did not open its card —
  diagnosed 2026-12-05 by the orchestrator as NOT a game bug: the card's modal canvas and `mamalikOverlay:
"card"` history state exist after the tap, and the card draws the moment the preview pane is shown (a hidden
  pane pauses Phaser drawing; same cause as the black replay). No code change. Note: `preview_stop` leaves
  `.playtest-v2/running.lock`; remove it before restarting once its PID is gone and ports 3110/5190 are free;
  legacy `config/units.ts` still has an older unchanged catapult entry (siege_workshop) that live
  training ignores. Servers stopped.
- Merged Combat V2 replay check and fixes (2026-12-05):
  - Code fixes: `arena/moments.ts` (`collapse` kind with weight 6, `e.t === 'break'` in `detectMoments` and
    `roundPace` dwell) + `arena/narration.ts` (`momentBanner` `"الصفوف انهارت!"` and `momentLine` `"صفوف ... انهارت"`)
    restore V2 break ribbons/dwelling after the merge; `arena/ArenaScene.ts` aims `breach` zoom at `m.piece`,
    skips `uiCam` under `hybrid` and `punch` under `hybrid`, calls `resetCamera()` in `finish()`, keeps
    fading/routed catapult engines parked (`if (a.gone || !seen.length) continue;`), shows 1 Pawn crewman
    behind the catapult with the machine drawn in front so the silhouette is readable, caps `lob` arc `lift`
    at 75 px, and resets `finished`/`playing`/`round`/`speed` in `create()` so mid-session resize restarts
    complete cleanly; `arena/layout.ts` adds `resultCardLayout` so `showResult` stacks dynamically without
    overlapping `effect`/`evidence` or clipping header/footer at 360–375 px.
  - Live `playtest-v2` browser check (`375×667` and `360×640`, real V2 catapult-vs-L2-fort battle
    `ebf607e7-3661-4752-8b6f-c85b5ae61005`, 0 console errors): verified catapult frame/wheels/pennant/arm/1-Pawn
    crew, arm swing + `Rock2` stone launch + `Explosion_02` wall hit, wall-breach zoom, `"الصفوف انهارت!"`
    ribbon + narration, gold cohesion bars draining to 0, non-overlapping Result Card and Why Card at both
    widths, and clean mid-session `375×667` → `360×640` resize recovery. Servers stopped; stale
    `.playtest-v2/running.lock` removed after verifying PID exited.
  - Verification: `pnpm typecheck` passed; `pnpm exec eslint apps/client/src apps/server/src apps/worker/src packages/shared/src`
    passed (`pnpm lint` only failed on pre-existing ignored `apps/client/.playtest/offline-arena.ts`);
    `pnpm format:check` passed.
  - Sim movement fix (2026-12-05, owner decision in `docs/decisions.md`): removed M2 empty-lane push toward the
    enemy back corner in `packages/shared/src/battle/sim.ts` (`moveOrBreak`), so squads always turn and move
    toward the nearest enemy (`stepTowards(s, foe.x, foe.y, ...)`). Regression test added in
    `packages/shared/src/battle/combatV2.test.ts`. Re-checked simulated balance numbers: `pools A0` +15%
    plain/forest/mtn/river `70.4 / 69.2 / 67.1 / 70.1%`, `eqMedRounds 8`, `loserAlive 35%`, catapult
    `mountain f2 +50` `62.5%` (siege/golden/combatV2 29/29 passed, calibration+pools 4/4 passed).
    Post-fix tests: `client` 50/50 files (1,127 tests), `worker` 5/5 files (13 tests), `shared` battle suite
    7/7 files (56 tests), `server` 14/15 files + `march.test.ts` 23/23 tests on re-run (one seed-sensitive loot
    assertion in `march.test.ts:283` returned 104 < 150 on the earlier run).
  - Open: owner question resolved (see tower follow-up below); real-phone validation (train
    card, 6-card formation tray at 360 px, wall/tower drop refusal, Arabic Phaser text) after the friends' room.
    Uncommitted on `v2-balance`.
- Catapult visual-language entry & Combat V2 breakable towers (2026-12-05, owner decisions in `docs/decisions.md`
  and `docs/GDD.md` §8):
  - `docs/visual-language.md`: added approved Catapult (Combat V2) + Cohesion bar (Combat V2) entries.
  - Shared sim (`config/battleSim.ts`, `battle/sim.ts`, `battle/combatV2.test.ts`): `BATTLE_SIM_V2.pieces.tower`
    set to `{ hp: 90, bleed: 0.75 }` (v4 `BATTLE_SIM` unchanged); `standingTower` updates `passable`, `rangeOf`,
    catapult target priority, `holds`, `strike`, `reserveTargets`, damage/pieceDmg, and `summary.brokenPieces`.
    Empty towers remain ignored and deal no damage; when a tower breaks, surviving archers stay on the ground
    without tower bonuses or auto-hold.
  - Arena client (`arena/ArenaScene.ts`, `arena/combatV2.test.ts`): removed floating grey ellipse under towers,
    grounded tower sprite (`y + cellH * 0.42`), added rubble + slim base HP bar in `drawPiece`, positioned
    tower archers visibly on the wooden roof (`onTower`) with gold `↑` cue, dimmed empty standing towers
    (`refreshTowers`), animated surviving archers dropping to ground (`Bounce.easeOut`) on break, and centered
    catapult/pieceHit FX on the tower.
  - Live `playtest-v2` browser check (`375×667`, battle `873c9fb3-e43a-4b46-9a28-e7ea81ab7495`, 0 console/HTTP
    errors): verified grounded tower, archers on roof with gold `↑`, green->amber tower HP bar, `"البرج وقع!"`
    break + rubble + archer drop, and reserve entering broken cell. Servers stopped and lock cleaned.
- **UI/UX overhaul checkpoint (2026-12-05, client-only):** Hesham approved Option A (Unified 3-tab Region Sheet), Zero-Scroll Training, Fixed 4-Tab Bottom Nav Bar, and Smart Next-Step Advisor Pill (`docs/decisions.md`, `docs/visual-language.md`). Implemented across `apps/client` (`PanelScene.ts`, `regionBuildCard.ts`, `trainCard.ts`, `bottomNav.ts`, `myArmiesCard.ts`, `nextAction.ts`, `SeasonMapScreen.tsx`) with `54` files / `1,143` client tests passing and Playwright visual checks at `390×844` and `360×640` (`0` browser errors).
- **Daily clash staged checkpoints (2026-12-04):** `time/clash.ts`, `config/season.ts`, `services/clock.ts`, `march.ts`, `journal.ts`, `events.ts` implement staged `config.dailyClash` (18:00 cutoff, 21:00 Cairo clash, immediate warning, one free guard pool per region per clash, 5 staged integration tests, 60-battle bot season report `daily-clash-s7`). Remains staged off by default pending Postgres concurrency/recovery verification.
- **Combat V3 (`simVersion: 6`), Heavy Cavalry, Arena Diorama Redesign & R3 Guard Fix (2026-12-06, overnight owner delegation):**
  - `packages/shared`: `BATTLE_SIM_V3` (`simVersion: 6`, `COHESION_V3`), `CAVALRY_V3` + `TRAIN_UNITS.cavalry` + `squadMaxByUnit.cavalry = 10` + `MARCH_RULES` speed `1.2` / carry `16`, `ABILITIES_V3` (4 active, 3 passive, size-neutral charge), `SYNERGIES_V3` (3 spatial synergies), `COUNTERS_V3`, `validateTemplate` ruleset gating; `v4` & `v5` kept byte-identical (`golden.test.ts` 5/5, `combatV2.test.ts` 13/13, `combatV3.test.ts` 13/13).
  - `apps/server`, `apps/worker`, `supabase`: `20261206120000_combat_v3_cavalry.sql` + `apply-live-catchup.sql`, `march.ts` R3 per-guard-squad pursuit-death fix + `formations.ts` `capSquadsForGuard` (`<= 8`), `combatV3` season setting (mutually exclusive with `combatV2`) & `--combat-v3` playtest flag (`server` 16/16 files / 135 tests, `worker` 5/5 files / 13 tests).
  - `apps/client`: `ui/cavalryArt.ts`, default Living War-Front Diorama + Persistent Battle Scars (`MAX_SCARS = 24`) across `ArenaScene.ts` / `hybridStage.ts` / `sceneryArt.ts` / `dressing.ts`, `2 px` gold charge bar inside `30×16` badge + ready aura, sequential 2-step move, `650 ms` Round-0 synergy pulse, 100% factual `whyBullets`, `4+3` formation tray & training strip reflow (`>= 44×44 px` at `360 px`), `Rooms.tsx` `CreateRoom` `{ combatV3: true }`. Verified `132/132` files / `1,933/1,933` tests, `pnpm -r typecheck`, scoped `eslint`, `format:check`, Vite build (`355` modules), and Playwright screenshots in `.playtest/review/v6/` at `360×640`, `390×844`, `430×812` (`0` console/page errors; `needs real friends` for fun & physical phone Arabic check).

### Independent review checkpoint (2026-12-05)

Codex director/combat/art/cross reviewers audited Claude's working changes without editing game code.
See dated independent findings in Design review below. Recommendation: fix tower/normalization/formation
legality, reproducibility, replay and guard accounting before candidate adoption; parallel bounded DEV visual
slice using approved components. Not an approved rule or change to Claude's existing work. No fresh tests
run by Codex; actual mobile gate remains open.

### Parallel visual track checkpoint (2026-12-05; Codex)

Owner authorized parallel client visuals while Claude owns combat engine/shared/server. Codex owns
arena presentation only; coordinate changes to replay log contracts with Claude. DEV-only visual=v2
is independent of combat=v2; default presentation unchanged. First milestone: low-contrast seeded
ground texture, existing wall depth/footing and casualty-driven dust, no defender flash for a zero-kill
piece hit, wider three-figure spacing and smoother coherent squad movement. ArenaDemo/Player/Scene,
layout and figureMotion plus tests. 79 arena tests / 4 files passed, client typecheck and touched-file
ESLint passed; cross-review found no critical new issue. No new assets, rules, production activation
or deployment. Preview on isolated Vite port 5191: ?arena=balanced&terrain=plain&seed=1&visual=v2
(omit visual for baseline); also ?arena=walled&terrain=river&seed=1&visual=v2. Same seed comparison
uses current sim snapshot, not a frozen fixture; Claude may change it. Real rendering, mobile Arabic,
touch and playback comparison still open; wall-hit arrow path still targets actor. Next: verify
screenshots and controls, then refine within approved components or seek approval for new designs.
Vite reported ready; local HTTP probe failed with forbidden socket access; browser playtester did
not return a rendered result. No screenshot/interaction validation claimed.

### Parallel visual track continuation (2026-12-05; Codex)

DEV visual=v2 now uses existing Tiny Swords grass tile on WebGL, deterministic scenery marks excluding
actual features/forts/river columns, layered masonry and palisades with logged HP/wear/rubble
(scenery painter: arena/sceneryArt.ts), accurate active+reserve count in existing wood HUD, and arrow
impact aimed at a logged piece for zero-kill positive piece-damage hits. No simulator or production
activation changes. 84 arena tests / 5 files, client typecheck, touched ESLint and production build passed
(Vite existing bundle-size warning); cross-review found no critical new issue. In-app browser displayed
ERR_CONNECTION_TIMED_OUT and Codex open preview failed; cannot claim screenshot, mobile Arabic or
playback verification. Preview remains on isolated Vite port 5191 if reachable; actual visual validation
is the next gate before further visual redesign. Same seed, not frozen fixture.
Preview connectivity diagnosis: a minimal Node HTTP server on 5192 listened successfully but its own
fetch failed EACCES; shell HTTP probe likewise denied. Stopped Codex-owned 5191 process. Ignored
.playtest/open-visual-preview.cmd launches local Vite on 5193 in a user terminal, waits for HTTP 200,
then opens the visual demo. Host launch not yet verified; no game code changed for this diagnosis.

### Offline visual preview verified (2026-12-05; Codex)

Localhost remains blocked (5193 Vite ready, browser timeout). Built ignored local
.playtest/Combat-V2-preview.html from actual ArenaScene, current shared simulator and 295 embedded
Tiny Swords PNGs using apps/client/.playtest/build-offline.mjs (run from apps/client). Private local
preview, not a deployment; standalone adapter uses plain training seed 1, no audio/share and font
fallback. Native Chrome opened the file and displayed live rounds 2/3/6, Arabic HUD/narration,
troop movement and loss/rout cues; skip displayed final round 18 result, replay button restarted.
Observed at approximately 430x622 canvas, not physical phone. Actual localhost, river/fort mobile,
reduced motion and 360/390 device validation remain open. No tracked game code changed in this step.

### Exact next steps (in order)

0. (2026-12-05, supersedes 1–3 below for Combat V2) The opt-in Combat V2 ruleset (M2 cohesion + catapult)
   is wired end to end behind a per-season flag; default rooms unchanged. Next, in order: (a) local browser
   replay at `375×667` / `360×640` verified (catapult, stone launch, wall explosion, cohesion bars, `"انهارت"`
   narration, Result Card, Why Card); remaining on a real phone in the V2 friends' test season: train card,
   6-card formation tray at 360 px, wall/tower drop refusal, Arabic Phaser text; (b) capital card on tap: done, preview-pane
   artifact, not a bug; (c) catapult numbers and visual-language entry approved by the owner 2026-12-05 and
   written to `docs/visual-language.md` (alongside breakable V2 towers + roof visuals); (d) done 2026-12-05: migration applied to live `sssmxfuakzooxovzkaju` (5 unit checks now list
   catapult) and appended to `supabase/apply-live-catchup.sql`; Combat V2 merged with origin
   `codex/deploy-playtest` (free armies, season end, politics) in merge `ad52131`+, pushed for deploy. Merge
   fixes: army counts/split/merge/scouting use every unit type (catapults were dropped), the staged clash
   passes the army leg id, the V2 badge moved to the season sheet. Full suite 1,865/1,866 (cors.test times
   out only under full-suite load, passes alone); typecheck, lint, format clean; (e) friends test season with
   Combat V2 (and ideally the daily clash) on. Run it with the `playtest-v2-api` / `playtest-v2-client` entries.
1. Combat foundation: failure-mode, reachability, allocation, reserve-entry and targeting sweeps complete.
   Next isolate alternative engagement models and separate combat depletion from permanent loss;
   retain the retry regression as a correctness candidate, not a balance solution. Use held-out seeds.
   Preserve stronger-army value and meaningful defense; don't increase luck to hide a design flaw.
2. Once evidence supports a candidate, propose exact rule changes to the director (normalization/reserves,
   death/retreat, deployment and timeout, numeric superiority target); record approved rules in GDD and
   decisions before wiring production. Reviewers remain read-only; one cross-review round before approval.
3. Tactical movement/targeting: make several plans viable (breakthrough, flank pressure, defensive anchor,
   terrain ambush). Auto stays viable for busy players; avoid adding both per-squad orders and army doctrine.
4. Art/UX review completed; factual result and reserve geometry implemented above. Next verify real UI and
   mobile; formation briefing and tactical key-moment navigation remain proposals pending owner approval.
   No paid assets or proprietary UI copies.
5. Finish staged daily clash activation gates above before a real friend test; mobile gate at 360/390/430px,
   test Arabic on a phone, then blind rematches with friends. Sims establish balance evidence, not fun.

### Reproduce

- `pnpm exec vitest run packages/shared/src/battle/targetExperiment.test.ts` (16,000 diagnostic runs).
- `pnpm exec vitest run packages/shared/src/battle/reserveExperiment.test.ts` (86,400 diagnostic runs + retry regression).
- `pnpm exec vitest run packages/shared/src/battle/foundation.test.ts` (expanded to 24,000 diagnostic runs, passed).
- `pnpm exec vitest run packages/shared/src/battle/normalize.test.ts`
- `pnpm exec vitest run apps/server/src/formations.test.ts apps/client/src/arena/arena.test.ts`
- `pnpm -r typecheck`; full regression: `pnpm exec vitest run`
- Start Vite via repo client scripts / `docs/playtest.md`. Open
  `http://localhost:5173/?arena=balanced&combat=v2&terrain=plain&seed=1`.
  Remove `combat=v2` to see baseline with the same seed; `arena=walled` and `terrain=river` are useful cases.
  Actual browser rendering is not yet verified.

**Session checkpoint (2026-12-04, documentation only):** added identical documentation guardrails and mandatory
verified-milestone checkpoints to `AGENTS.md` and `CLAUDE.md` at the director's request. No game code, mechanics,
or design rules changed in this session. Combat V2 resumes at the exact next steps above.

**Session checkpoint (2026-12-04, AI Game Director):** added read-only AI game director definition in
`.claude/agents/game-director.md`, updated both project instruction files and recorded the user decision.
The native Codex mirror `.codex/agents/game-director.toml` could not be created because that directory is
read-only in this session. Use the Claude agent definition as the canonical instruction for a delegated
Codex reviewer until the mirror can be added. No game code or rules changed.

**Promo checkpoint (2026-12-23).** In `../Mamalik-Promo23`, `node render.cjs` then `node mix.cjs` produced 28 s of Egyptian Arabic captions, gameplay and game audio. ffprobe confirmed 720×1280 H.264/AAC. `node verify.cjs` played through in Edge at 360×640 with one dropped frame. Reviewed sampled frames and battle audio. Ready for owner sharing.

## Where we are (2026-12-01): design v2 reset

- 2026-12-20 — Integrated Claude motion `3e31206`, V6 footwork `806d9b2` and Hex lab `2946768` at `fde7195`. Lab TypeScript now uses repository dependencies. Passed pnpm typecheck, client build, isolated client Vitest (1516/1516), lab tsc, node build.ts and node --test sim.test.ts motion.test.ts (16/16). Merged lab Chrome replay matched the guarded log. Full pnpm exec vitest run --testTimeout=30000 --maxWorkers=5 reported 2638 passed and four opt-in DUEL_MATRIX tests skipped, then exited 1 on a Vitest worker onTaskUpdate RPC timeout.

- 2026-12-20 — Client replayV6 figureMotionV6, ReplaySceneV6 and logPlayback separate crowded poses before boot placement, keep feet planted through mirrors, align shots and charge contacts, distinguish blocked horses from actual movement, add hoof dust and weighted recoil. Forest-7 at 390×844, 50 ms samples of visible living pairs under 28 CSS px between token centres fell from 637 to 1 out of 87,288 (a proximity measure, not silhouette intersections). Same boot check as below averaged 0.035 px over 4,896 pairs. Client typecheck and pnpm exec vitest run apps/client/src --testTimeout=20000 passed 1516/1516, including replay 36/36. Added missing-sample checks and verified ESLint on figureMotionV6, its test, ReplaySceneV6 and logPlayback. Crowded artwork can still overlap.

- 2026-12-20 — V6 replay `figureMotionV6.ts`, `ReplaySceneV6.ts`, `characterArt.ts` now anchor boots on the curved path in both axes, let the body recoil independently, turn front/back on movement and attacks and respect Shoela's right-facing back art. `pnpm exec vitest run apps/client/src/replayV6` 34/34 including curved walking and seeking. Chrome 390×844, `?replayv6=battle&terrain=forest&seed=forest-7`, rendered at 20 ms intervals. Mean planted boot pivot drift fell from 0.563 to 0.074 CSS px across 4,924 adjacent pairs (rig visible in both, walk ≥0.95, same stance leg, token displaced ≥0.55 px). Excludes horses and full-body action poses. Residual movement on turns and when reach is capped.
- 2026-12-20 — Hex lab `view.ts`, `motion.ts`, `build.ts` and local rig assets. Distance-based supporting feet on hex edges, quiet idle breathing, smaller silhouettes, grounded rings, shorter lunges, timed charge, hoof dust and rear on spear stop. `node --test sim.test.ts motion.test.ts` passed 16/16 and strict `tsc -p tsconfig.json` passed. Chrome 390×844 riders vs guarded, seed lab, charge, current rules. Before and after logs and all 906 playback timestamps matched byte for byte, defender win at 25,650 ms. Rendered at 30 fps, smoke checked 360 and 430 widths. Close combat can still obscure parts of sprites.

- 2026-12-15 — apps/worker/src/playtest/start.ts adds opt-in --daily-clash. Real Phaser browser at 390×844, bot1 chose full 24h and bot2 accepted, more terrain visible (.playtest/review/dip-full2.png, dip-incoming.png, dip-accepted.png). Sorted bot choices by map order instead of random road IDs in season/bots.ts. Vitest --project worker --maxWorkers=1 passed 13/13 including the repeated four-day seed.
- 2026-12-15 — Aid preview and stale-clash guard in aid.ts/app.ts. Vitest aidClash and diplomacyRoutes passed 2/2 including travel/return times and competing requests. Original full server/worker run failed schema inventory, legacy 8 limit (both since fixed) and seeded bot season.
- 2026-12-15 — Updated schema.test.ts table inventory and checked the existing V5 48/49 storage boundary. Vitest schema + diplomacyRoutes 11/11 including remembered partner sight on expiry. Full shared/client run 2145 passed, 4 skipped but Vitest onTaskUpdate RPC timeout.
- 2026-12-15 — Vitest agreements + politicsRoutes 19/19, including revisions, mixed protection results, passage, interception and exchanges. Campaign service integration passed with two confirmations, unilateral withdrawal and battle attribution (20261214200000_campaigns.sql). No combat power change.
- 2026-12-15 — Campaign endpoints and map in app.ts and seasonMap.ts. Vitest diplomacyRoutes 1/1 including stale terms rejection, private invitation, acceptance and a real scoped march tied to its campaign. Both-player resolution pending.
- 2026-12-15 — services/agreements.ts and 20261214173000_diplomatic_agreements.sql. Initial Vitest agreements 5/5 and pnpm -r typecheck passed. Per-clash escrow and stale counteroffer checks pending.
- 2026-12-15 — Client agreement/scout UI and transit eligibility passed targeted Vitest 44/44 and client typecheck. Simulated V5 bonus via Node stdin, buildArenaV5 key campaign, layoutSide attacker mixedSpecs(120,8), mirrored defender, seeds campaign-0..49. Attacker wins without/with jointAttack on plain 37/45, forest 26/41, river 21/32, mountain 20/26 out of 50 each. Single-battle sensitivity only. No live bonus change pending balance approval.
- 2026-12-15 — services/passage.ts and march.ts. Vitest diplomacyRoutes verifies blocked defensive transit then full alliance transit and warned third-party owner. Combined march + diplomacyRoutes 33/34 (raid-loot cap assertion, previously intermittent). Reran Vitest -t "preserves raid loot|keeps requests" with one worker, 2/2 including new directional passage counteroffer and expiry assertions.
- 2026-12-15 — services/aid.ts, march.ts, journal.ts and 20261214180000_allied_aid.sql implement allied movement, defense and return. Vitest V5 aid lifecycle 1/1, march and diplomacy routes 34/34 before transit edits. Server typecheck passed at that checkpoint.
- 2026-12-15 — Phase 1 client aid and treaty changes (politicsCard, aidCard and SeasonMapScreen) passed focused Vitest 20/20 and client typecheck. services/intel.ts and seasonMap.ts with 20261214190000_shared_scouts.sql keep dated copies separate from scout cooldowns. Vitest diplomacyRoutes 1/1 checks direct full vision without garrison/economy access, no forwarding or unauthorised sharing. Real phone unverified.
- 2026-12-14 — Treaty tiers, consent upgrades preserving the active ID and term, defensive limit 2 including full allies and connected full group limit 3. services/politics.ts and migration 20261214170000_pact_kinds.sql. Vitest politicsRoutes 13/13, politicsRules 5/5, shared typecheck passed.
- 2026-12-14 — Added strict request and dispatch contracts in packages/shared/src/aid.ts. pnpm exec vitest run packages/shared/src/aid.test.ts passed 10/10 including troop/slot boundaries and forged server fields. pnpm exec vitest run apps/server/src/diplomacyRoutes.test.ts passed 1/1 through app.ts and seasonMap.ts against the local test DB (alliance acceptance, private aid, duplicate dispatch rejection).
- 2026-12-14 — Simulated a single V4 scenario via Node stdin: simulateBattleV4(standardArmy(1.1), standardArmy() plus one spearman squad at col 2 row 2, plain, seeds aid-0 through aid-99). Defender wins for 0/20/30/40 reinforcements were 7/70/90/95 of 100. This is a sensitivity check, not a balance conclusion or a test of the server.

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
- 2026-12-02: `v2-map-art-batch3` (client only) makes the season map the same Tiny Swords world as the arena: ground painted from the pack tiles with a bushy edge and cliff, terrain read from the tileset colour, animated foam ring, sea glints and water rocks; pack shadows, swaying trees, grazing sheep, glinting gold, chimney smoke, fire on burned sites and a few wanderers in your land (on-screen only, off under reduced motion); truce-night wash and vignette, cloud parallax, stepped fog; waving flags with a symbol per player; colours 4–11 as a palette swap of the blue sheets on castles, houses, soldiers and pawns; armies 30% larger; farm and iron mine composed from pack pieces; stars and level badges 12 px; HUD bars on the palette. Mobile gate checked headless at 360/390/430 × 812 and 390 × 640; Phaser Arabic text still to check on a real phone.

## Design review (2026-12-04): open findings, nothing approved or built yet

### 2026-12-28 · Next season opening and battle preparation

- **MAP-01 · 2026-12-28 preview only.** Same thread directory as map-71 below, external `serve.mjs` +
  `mock.ts` supplied candidate geometry and revealed fixtures to the real SeasonMapScene via local Vite.
  Node + Playwright Edge WebGL, all roads at 0.86 and 390×730 far/close captures (`islands.png`,
  `phone-wide.png`, `phone-close.png`). Both have 11 seats, 33 held regions, 5 landmarks, 28 bridges.
  All centres hit their own cell. BFS first shared target at equal pace 3 vs 4, castle 6 vs 7 roads.
  Observed some borders touch without connecting roads and far labels crowd flags. Physical phone, HUD,
  fog and server generation untested. No game edits or patch note.

- **MAP-01 · simulated alternatives, no approval.** Same thread, `kingdom-roads.html`. Node + Playwright
  Edge (`page.setContent`, seat and route controls, 320–1024px) checked 7 graphs of 93 regions. BFS from
  all 11 cores finds first possible shared targets at step 3 at equal speed. Removing each tower alone
  preserves shortest castle distance in every trial for 4/11 original ring seats, 8/11 with redistributed
  tower links (+4) and 8/11 on equivalent four islands. No isolation. River seats vary from 5–10 roads.
  Direct island tower access raises potential rivals to 2–3 and worst detour to 2 roads with border links,
  4 without. No gameplay, economic or phone validation. No game edits or patch note.

- **MAP-01 · simulated wider starts.** Same thread, `first-contact.html`, independent of game code.
  Node + Playwright Edge (`page.setContent`, 320/360/390/430/1024px, all neighboring pairs and steps).
  BFS for all 11 seats on 70/71/93/115 regions gave nearest capitals 6/6/8/10 roads apart and first
  common targets at expansion 2/2/3/4 after Sanad with equal advances. Two neutral lanes per core,
  no extra protection. In the 70 variant one frontier doubles as a tower, favoring seats 1 and 2.
  Economy, real pace and physical phone untested. Larger sizes are proposals only.

- **MAP-01 · simulated, comparison only.** Thread visualization `01a2be49-23ab-7261-83e8-b3a5b8f79cb3/map-71.html`.
  Node + Playwright Edge (`page.setContent`, all seats, widths 320/360/390/430/1024) checked layout and selections.
  Each graph has 11 numbered capitals, 22 adjacent reservations and 38 connected contested regions including
  4 towers and a castle. Identical illustrative site budgets by role. BFS from capitals to castle excluding
  other cores gives islands 3–5 roads, continent 1–5, ring 4. Vertex-disjoint exits to distinct landmarks
  after both conquests (unit capacity flow) are 3, 2–5 and 2 respectively. Shared first targets possible
  after one simultaneous successful expansion (assumed 1h). Actual contact, late return and phone untested.

- **Observed** in تيست via read-only SQL joining both directions of region_adjacency to kingdom capitals.
  49 regions, 11 capitals, 5 landmarks. Of 24 distinct first neighbors, 9 touch multiple capitals.
  Seven capitals have one unshared neighbor and four have two. All have a neighbor two roads away.
  At 762ab4b mapgenIslands.ts starts with empty extras, rooms.ts protects the initial holdings and
  guideSteps.ts allows a different neutral target. Do not assume the current guide reserves land.
- **Earlier proposals before owner review.** Compare 60 vs 71 regions (27 vs 38 contestable including landmarks), two reserved
  conquests, late entry, income and separate exits without crossing another core. Test board-first preparation,
  optional orders and no-spend preview on phones. Test counters and trap activation separately from effect.
  No new map, UI or balance variant has been built or tested.
- **2026-12-28 · Team reference.** Added [الممالك Version 2](../al-mamalik-version-2.md) and matching agent
  instructions. Updated decisions, GDD and visual-language for approved MAP-01, MAP-02 and UX-01 scope.
  Node checks verified 12 unique items with matching sections, relative links and agent guide body parity.
  `git diff --check` passed. Layout, loot policy, skills, fortifications and balance values remain open.
- **Observed, same 153-fight sample below.** Read-only SQL on PvP raid results and battles.effect found
  21 holds, 10 wins with positive loot and 5 wins with lootShielded. Delivery and net value unverified.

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

### 2026-12-27 · Trial battles on 26 December and the following night

- **Observed** via Supabase SELECT on battles, march with a defender kingdom, Cairo dates, season f373e839.
  Grouped counts checked against individual logs. On 25 Dec 6 PvP battles, on 26 Dec 35 (16 attacker wins,
  15 occupations), then 12 through 01:15 on 27 Dec (6 wins, 5 occupations). Across the last 47, MN3M
  launched 26 and defended 10. Attackers won 10/12 against fewer than 100 and 12/35 against 100+ including aid.
  At 17:16 بر الكرمة Atout won with 3 standing vs 0, though survivors were 16 vs 46. At snapshot, kingdoms,
  regions and score_events with aa41cb5 scorePointsV6 give Atout 213, mosha 203, Tarek and MN3M 190 each.
- **Simulated** using git archive aa41cb5 packages/shared/src and Node simulateCombatRanks, seeds review26-0
  through review26-39. Rebuilt initial squads from logs excluding born splits, rotating defenders and reversing
  left/right orders, using logged terrain, fort and kit. At بر العقيق MN3M won 2/40 on the 20:14 setup,
  40/40 at 21:14. Replacing only the later defending squads with the earlier ones gave 6/40, replacing only
  sandstorm with victory_call gave 31/40. At 00:57 Atout won 40/40, 17/40 without drums, 19/40 changing
  sandstorm to victory_call. Synthetic seeds, no exact original-seed verification or player intent inferred.

### 2026-12-26 · C season, five wins and a finite map (review only)

- **Observed** via `git show aa41cb5:<path>` in `packages/shared/src/config/eras.ts`, `apps/server/src/services/eras.ts`
  and `apps/server/src/eras.test.ts`. The opening era awards 3 points for each of the first 3 neutral acquisitions
  per kingdom. This limits the bonus, not land take. The 25 Dec snapshot below had 31/35 ordinary neutrals taken.
- **Arithmetic, not simulation** For 11 kingdoms the bonus covers up to 33 acquisitions, comparable to the
  whole ordinary pool. With five distinct neutral wins per active player per day, 5 active players could
  claim 25 in a day and 7 could clear 35. Even 1 claim/day × 11 could clear 35 on day 4. Conversely a permanent
  3-land cap outside the capital × 5 expanding kingdoms covers at most 15. These bounds ignore roads, losses,
  special sites and collisions. A globally free region does not ensure a reachable one.
- **Hypothesis** Separate slower economic land acquisition from a repeatable shared front. Reserve a reachable
  first opportunity, stagger expansion and its incentives, and test one neutral crossing open to distant players.
  Each kingdom backs a route with at most one counted live result per round. No extra income, rerolls, conquest
  or stacked power for repeat wins. The chosen route changes the next field. Keep actual PvP timing unresolved.
- **Needs friends** Compare a short visit with five matches, sparse and full rooms, blocked starts, absent
  partners, alliance dominance and endgame relevance. Check whether the fifth match is wanted without a reward.
  No prototype, simulation, new tests or change to the B discussion.

### 2026-12-26 · C PvP, what if the other player never opens?

- **Observed, developer accounts.** Supercell described [waiting and weak feedback for strong attacks](https://supercell.com/en/games/clashofclans/blog/news/whats-next-for-builder-base-2/)
  and [removed paired Builder Battles](https://supercell.com/en/games/clashofclans/blog/news/attacking-and-defending-in-builder-base-2-0/).
  [Warships](https://support.supercell.com/boom-beach/en/articles/intro-to-warships.html) pairs live attackers.
  [Cosmic Crucible](https://scopely.helpshift.com/hc/en/46-marvel-strike-force/faq/6855-cosmic-crucible-trials/?l=en)
  compares attacks on prepared rooms over 24h. [Call of War](https://bytro.helpshift.com/hc/en/4-call-of-war/faq/245-release-notes---2022-08-16-1660655154/?p=web)
  changed AI takeover to preserve coalitions. These precedents do not measure retention here.
- **Observed** via `git show aa41cb5:apps/server/src/services/march.ts` and GDD §§3, 7–8. Protection can delay
  arrival, pacts or owner changes can cancel combat, and the actual garrison is read at resolution. Freezing it
  at dispatch could leak hidden information and invalidate the warning. In `services/beastEvent.ts`, orders
  arrive at finish. Recovering a live attempt on disconnect would require additional server support.
- **Hypothesis, unapproved** Test a live attack on a friend's published training defence, with the return
  attack independent. One objective per attack, no simulated missing attack or overall forfeit. Equal borrowed
  forces, neutral pass, no season stakes. Freeze both presets before play and withhold rival runs until both
  finish or the challenge closes. Label a missing preset as practice. No live garrison snapshots.
- **Needs friends and engineering validation** Swap roles and reserve positions. Check that orders change,
  defenders want to revise, and each side understands the result. Try no-show, simultaneous starts, duplicate
  submissions and disconnect after losses. No reroll, double settlement or forced session at arrival.

### 2026-12-26 · C discussion, live command drives the shared map

- **Observed** via `git show aa41cb5:<path>`. The scorpion has squad gestures in `apps/client/src/beast/beastControls.ts`
  and server replay in `apps/server/src/services/beastEvent.ts`. Attack orders in `packages/shared/src/battle/beast/live.ts`
  target boss sides. Convoy movement, enemy squad orders, securing positions and handing off a result need new work.
  Exported `git archive aa41cb5 packages/shared/src` to a temporary root. `vitest run --root <root> packages/shared/src/battle/beast/beast.test.ts`
  passed 24/24 for existing mechanics only, including replay from orders.
- **Hypothesis, unapproved** «عدّي القافلة». Commit Barq during the crossing to take the archers' hill or cut off
  riders at the ford. Cover the other threat with Sakhr or Sanad. The secured position carries a named flag and
  changes the next player's opening. Test two preset states on one field, equal squads, viable solo start, no
  waiting, rewards or season writes. One result per leg, practice cannot overwrite it.
- **Needs friends** Try three pairs at different times. Switch the remaining threat. Look for an unprompted
  change of orders, recognition of the friend's role and voluntary return the next day. Revise if one opening
  always works. No prototype or device test yet. No duration or PvP decision.

### 2026-12-26 · B discussion, live practice and async decisions

- **Observed** via `git show aa41cb5:apps/client/src/guide/{trainingBattle,guideSteps,guide.test}.ts` (read
  individually): the existing training fight teaches archers behind shields. None of the three recommended first
  armies includes archers. The guide tests cover each separately. This gap does not establish why people leave.
- **Hypothesis, needs friends:** try one live spear-versus-cavalry encounter, then test whether players apply
  it unaided in a separate planned fight with a changed opponent. Compare against teaching it by planning alone.
  `packages/shared/src/battle/beast/live.ts` targets one boss, so a live squad opponent needs new work.
  No implementation, device test or season-duration decision. Scope applies to this discussion only.

### 2026-12-26 · Complexity, battle choices and pace (review only)

- **Reported by Hesham:** some returning players feel lost, players rely on automatic plans, upgrades feel
  inconsequential and the live scorpion fight draws repeat attempts. No measured dropout or automatic-plan rate.
- **Observed** at aa41cb5: `FormationEditorV6.tsx` teaches auto then save for home defence. `draftV6.test.ts`
  documents 30 shields + 20 archers failing all four other ready-plan checks. Review eligibility before hiding plans
  (ambush includes a hold order). In contrast, `beast/lessonCourse.ts` teaches escaping a telegraphed hit.
- **Simulated** via `git archive aa41cb5 packages/shared/src` and temporary `tsx` script. Use `planFormation`,
  `toCombatRanksSide`, `simulateCombatRanks` version 15, 100 per side, no forts, aid, traps or paid preparation.
  For each of the four terrains and seven rosters in `apps/client/src/replayV6/TrialBattle.tsx`, defend on auto
  at level 1. Attack with the first (mixed) roster, default buffs both sides, seeds `kit-review-0` to `kit-review-4`.
  Auto wins 89/140, anvil 85, pincer 89 (12 gains and 12 losses vs auto), waves 97, ambush 87. At least one
  alternative flips 55/140. Auto with all attacking types level 2 wins 99, level 4 wins 130, both sides level 4 wins 99.
- **Sensitivity check:** same matrix without buffs, seeds `review-0` to `review-19`. An alternative flips 274/560.
  Auto wins 415, pincer 453, auto with attacking types level 4 wins 534, both sides level 4 wins 441. This second
  sample also changes seeds, so the difference between samples does not isolate buffs.
- **Matched roster check:** same buffs, auto, level 1, seeds `swap-0` through `swap-9` per terrain. Against a
  mirror of 25 shields / 50 cavalry / 25 archers, replacing 20 attacking cavalry with 20 spears changes wins
  from 3 to 33 of 40. On plain vs 25 shields / 50 swordsmen / 25 archers, wins fall from 10 to 7 of 10.
  These are selected matchups including automatic repositioning, not player win rates or proof of enjoyment.
- **Needs friends:** try one immediate decision before vs during the same encounter, alternating order, no rewards.
  Check explanation, voluntary replay and transfer to a changed opponent. Separate non-openers from people who
  start and leave. Test a week and returns on days 3/5/7 before retiring durations. No phone or player test run.

### 2026-12-26 · Day-three surplus in a seven-day season (findings only)

- **Reported by Hesham with friends' feedback:** most stores full, preferred units and lands developed by day 3,
  little left beyond attacking people. Comeback feels viable. This updates the priority of the short-visit review.
- **Calculated, not live telemetry:** `git diff aa41cb5` showed no changes to the relevant shared rules. Ran
  `node --input-type=module` over `training/unitLevels.ts` planUpgrade for all 7 types at levels 1–3 using
  `time/clock.ts` realMs(pacedSettings(7), durationMs). 35,000 s of occupied time, excluding unlocks, funding and idle
  time. Food/wood/stone/iron/gold total 6160/2800/0/2380/1400. Checked all 11 capitals of
  generateIslandsMap(11, 'review-day3') with `economy/economy.ts` kingdomEconomy and realRate. At site level 3,
  no other lands or producers, hourly gross 327.6/280.8/163.8/210.6/280.8. Production equivalence excludes upkeep,
  build costs and overflow. Actual surplus by kingdom remains unmeasured.
- **Hypothesis, needs friends:** test a persistent expedition with limited cargo. Fund a bridge and bypass guards who
  reinforce the final fort, or take medical supplies and fight them early. Keep losses inside the expedition and allow
  missed chapters to accumulate. Compare route changes and saving for the next stage. Park a points-for-deliveries
  caravan due to pact farming. No rule, price, reward or public castle change approved. No playtest yet.

### 2026-12-26 · Neon's short-visit proposals (review only, no approval or implementation)

- **Observed** at aa41cb5 in `apps/server/src/services/expeditions.ts` and `packages/shared/src/config/ruins.ts`:
  a ruin repeats with the same guards and seasonal seed. In battle-kit seasons each win pays 1 or 2 kits and
  only wins use a charge. A secret objective worth 15 would exceed a normal castle reading of 12
  (`config/landmarks.ts`). The 25 Dec snapshot shows one late player boxed in. A 12–18 h reservation would
  miss a first visit after 24 h. Bridge timing alone cannot cover rooms under 10 (`services/seasonMap.ts`).
- **Hypothesis, needs friends:** try «عدّيها لو تقدر» for two days. Rotate who sets one public training defence,
  require a demonstrated solution with the same roster, keep real garrisons private and let the author see the
  winning replay. No prizes or speed ranking in the test. Compare voluntary retries, replies and next-day returns
  with a regular puzzle. Separately try «لو كنت مكاني» by sharing only owner-selected attack details on WhatsApp.
  Did advice change an actual plan? Only the owner sends. Neither test solves access to a first neutral land.
- **Cross-review:** easy setups could farm kits. Defer rewards, stacked advisers and gold auctions. Keep immediate
  warnings and avoid giving combat power for most damage in an hourly event. No simulation or player test run.

- **2026-12-24 · Whole-game review for the owner (Claude), findings only, nothing approved, no code changed.** Code read at
  b7d5523; read-only counts from the live database. The game was not opened on a screen in this review.
  - **Observed, live, the three ended seasons with battles between players (5 to 17 December, x8, older rules):** the top
    kingdom ended with 29 of 34, 23 of 49 and 38 of 61 owned regions, and made 61 of 77, 37 of 90 and 56 of 103 attacks on
    players. 13 of 24 kingdoms ended with one region. No season has started since; two rooms have a second season waiting in
    the lobby. No season has been played on the rules, map, eras or politics released since 21 December.
  - **Observed, code:** `CATCH_UP` (bottom three build faster and train cheaper, GDD §11) and `repairQuote`'s bottom group have
    no caller, and the last stand of 2026-12-14 is not built. The betrayal mark does not double the cost of a new pact (GDD §10).
  - **Proposed:** stop adding features; connect the approved catch-up, design the last stand, then play one season with
    friends before anything else. After it: a real cost for betrayal, the bounty with a use for gold, fewer choices at first.
  - **Hypothesis:** the square-root land points and once-a-day goals may already soften the runaway leader; unproven with people.

- **2026-12-23 · Politics review, findings only, nothing approved.** Code at 9e82e14; live counts from the three ended friend
  seasons of 5 to 17 December (8x, before the current scoring and eras). Message text was not read. No screens were opened.
  - **Observed, code:** `requestAid`, `planAid`, `proposeCampaign` and `setupProtection` need `config.dailyClash`, and the
    client hides their buttons without it. `LIVE_SEASON` never sets it, so all three are off in every live season. The 10%
    joint-attack bonus of GDD §10 is not in the code. A second army reaching a region waits out its protection hour.
  - **Observed, code:** the betrayal mark is display only. In the pact era a kept alliance and a won betrayal both pay 10 in
    the same daily slot, so breaking it adds no points. The Diwan shows only the player's own pacts.
  - **Observed, live:** 78 offers: 31 accepted (one an upgrade), 39 expired, 8 declined. 30 pacts, 2 betrayed, 0 cancelled;
    3 of the other 28 were followed by a fight between the pair within 6 hours. 0 aid, 0 campaigns, 3 trades fulfilled. In the
    season of 14 December the defender had a defensive or full ally in 29 of 103 player battles.
  - **Simulated, allied squad (9e82e14, scratch copy, 200 paired battles per case, about ±7):** attacker wins, with nobody /
    30 for the defender / 30 for the attacker / both. 70 v 70: 41, 16, 74.5, 39%. 100 v 100: 41.5, 17.5, 66.5, 37.5%.
    100 v 70: 86, 59.5, 96.5, 79.5%. Ten soldiers at 100 v 100: 25.5% defending, 56% attacking, so a smaller squad does not
    solve it. Random mixes and quick plans, level 1, 4 grounds, the squad at the back centre. No forts, buffs or traps.
  - **Observed, code:** `defendingAid` and `settleAid` have no caller, so battles ignore allied soldiers. Dropping the clash check
    alone would not revive aid; the battle, losses and return need rebuilding.
  - **Hypothesis, proposed to Hesham:** (1) aid and joint attacks that work on arrival time; (2) one chosen main alliance with
    a points pot, shared if kept and taken by the winner if betrayed; (3) a public gold bounty on a region; (4) everyone's
    alliances in the Diwan. Numbers, collusion and the effect of aid on defence are not simulated.

- **2026-12-23 · WalkPaint, unapproved study.** Observed with `node compare.cjs` at common scale against WalkClaude F00 and F03. Silhouette heights differ by 1 px per pose at 448, far boot still partly concealed at contact. Median absolute diagonal travel angle in both distance logs was 45° vs 34.8° drawn. Reran WalkClaude `node slip.cjs` on existing logs. Net planted anchor drift relative to body travel was 43% timed vs 21% distance in 6v6 and 45% vs 23% in 24v24. No measurement of shipped art or full painted cycle. Revisit foot path and cadence before commissioning 12 frames.

- **2026-12-23 · Rejected gait review.** Observed in `Diagonal/contact.png`: front poses 2–3 scarcely change leg placement before a high kick, 1 and 5 splay outwards. In `new.json`, mean positions for squad 3 at samples 24 and 42 move 8.9 right and 15.2 down in 720 ms. This measures travel only. Review [weight transfer](https://www.animationmentor.com/blog/tutorial-animating-human-walk-cycle/) and [foot contact at game speed](https://en.esotericsoftware.com/forum/d/17130-character-walks-i-see-that-it-slides-) on the next candidate. Local skill passed `quick_validate.py`, instruction files match except intended titles, `git diff --check` clean.

- **2026-12-23 · Diagonal motion (simulated and observed).** In `Diagonal/`, `node atlas.cjs` builds 8 frames each for front/back diagonal walk and attack. Vite dev replay, seed `haddam-study-23`, Playwright Edge preview overrides only in browser. `video.cjs` and `video6.cjs` old/new validated identical logs for 26 vs 26 and 6 vs 6, matching movement and attack samples every 40 ms. Checked Phaser loaded replacement sheet. `node film.cjs` combines cropped excerpts and closeups. FFprobe 542 frames / 21.68 s, FFmpeg decode clean. Visible separation at melee in both versions. No live room or phone test.

- **2026-12-23 · Haddam frame-by-frame study (observed).** Reviewed 18–20.5 s of [Great Alaskan Lumberjack Show](https://commons.wikimedia.org/wiki/File:Great_Alaskan_Lumberjack_Show_2019_performance.webm) for weight transfer. Imagegen used side-2 and corrected grips for eight full poses. In `Eight/`, `node play.cjs` anchors front boot and plays discrete drawings for 60/100/80/140/40/80/120/140 ms beside shipped 10 frames (760 ms each cycle). Inspected all poses and sampled comparison including 29/64 px. FFprobe 456 frames / 9.12 s, FFmpeg decode clean. Rear foot spacing and blade detail vary. No client or phone test.

- **2026-12-23 · Haddam side strike (local prototype).** `node motion.cjs export` combines painted head, hair and locked grip/axe from `Haddam-grips.png` with redrawn articulated limbs and outfit. Compared to live side attack at 760 ms and one third speed including 29/64 px previews. Checked sampled poses, all 114 samples within frame, ffprobe 456 frames / 9.12 s and FFmpeg decode clean. Review elbow and face occlusion before integration. No client or phone test.

- **2026-12-23 · Haddam grip revision (static).** Imagegen revised the far hand in both lower poses. Checked `grips.html` via Edge headless at 2×. Thumb above shaft, fingers underneath, far cuff visible. Three fingertips visible during downswing vs four at finish. Earlier board preserved.

- **2026-12-23 · Haddam (observed, static only).** Inspected Edge capture of `review.html` with original side-2 cutout and three imagegen proposals from the painted reference. Second pass corrected swapped hands overhead. Check blade scale, handle length and boot alignment before motion. Installed ProkStudio sprite-animation (version moved into metadata) and local mamalik-character-animation in Codex skills, both passed `quick_validate.py`. Krita AI Diffusion 1.53.0 official archive SHA-256 matched, enabled in kritarc and Python import confirmed. Krita UI and ComfyUI connection untested. No animation or phone test.

- **2026-12-23 · Haddam 2D research.** Observed via `nvidia-smi`, file inventory and visual inspection of `art-src/premium/raw-units/edits/` against `picks.json` and `tools/art/build_soldiers.py`. At 832 px, `haddam-side-wind-2.png` shows an extra bent arm shape and a much wider grip than `haddam-side-blow-4.png`. Alternate wind-1 has a double blade. Fix poses before interpolation. Local Krita 5.3.5, ComfyUI portable, FLUX.2 klein 4B weights, RTX 5070 Laptop 8 GiB, 32 GiB RAM.
  - **Proposed, untested.** Keep painted layers, key the axe as one piece in [Krita](https://docs.krita.org/en/reference_manual/dockers/animation_curves.html), redraw grip and occlusions with [onion skins](https://docs.krita.org/en/reference_manual/dockers/onion_skin.html). Optional [OpenToonz IK](https://opentoonz.readthedocs.io/en/latest/creating_cutout_animation.html), [ProkStudio timing guide](https://github.com/ProkStudio/skills/blob/main/skills/game/2d/sprite-animation/SKILL.md), [Krita selection edits](https://github.com/Acly/krita-ai-diffusion), [Wan 2.2 5B](https://docs.comfy.org/tutorials/video/wan/wan2_2) for motion reference with offloading. [Klein](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) lists ~13 GB VRAM and [ToonCrafter](https://github.com/Doubiiu/ToonCrafter) ~10 GB even with community optimization. No benchmark or phone test.

- **2026-12-23 · Haddam (observed, local prototype only).** Blender 5.3 Cycles, `Haddam.blend`, 5 views × 86 frames (idle, walk, attack, hit, fall), mirrored to 8 directions. `python show.py` exported `Haddam-128.webp` and compared against the shipped 64 px sheet with staged duels and 20 per side. Checked poses and group frames, ffprobe 1200×880 / 1240 frames / 24.8 s, `ffmpeg -v error -i Haddam.mp4 -f null -` clean. Enlarged view favors the higher resolution. No simulator, phone or performance validation.

- **2026-12-23 · Short promo.** Local invitefilm.cjs combines a map view, staged territory capture and actual battle replays with new Gemini 3.8 Egyptian narration. Listened to the full mix and reviewed frames at 1 fps. ffprobe confirmed exactly 20s / 600 frames at 1080×1920 and 720×1280. Both passed `ffmpeg -v error -i FILE -f null -`. No audience test.

- **2026-12-23 · Last Night trailer.** Local film.cjs and flag.cjs combine staged game-art scenes and replay footage across the three eras with Gemini 3.8 Egyptian narration. Reviewed the mix, 1 fps contact sheet and revised castle payoff. ffprobe confirmed 1,380 frames and 46s audio/video for 1080×1920 and 720×1280. Both passed `ffmpeg -v error -i FILE -f null -`. Audience response untested.

- **2026-12-23 · Era and excitement review (player's view; findings only, nothing approved, no code changed), checkout `codex/crown-branding` 04ed707:**
  - **Observed in code:** the third era adds nothing of its own. `contestedShrinesOpen` and `comebackBonusCharge` (`config/eras.ts`) are read only by a test, yet `ruinsCard.ts` shows players "فتح المعابد الوسطى المتنازع عليها". `decisions.md` 2026-12-22 says the castle and double last night replaced the shrines, while GDD §3 still lists them and the castle opens in era 2.
  - **Observed in code:** an era change has no event handler, push, report, journal line or map change; the era shows only in المزيد ← الأطلال والعصور. The three ruins have a fixed seed, guards and practice roster, so one solution can be repeated.
  - **Simulated:** `pnpm playtest:season --players 6 --seed {7,11,12,13} --days 7 --combat-v6 --map kingdoms --landmarks`, 0 violations. 156 battles, 41 against players, 32 of those 41 at the castle or towers. Battles per day by era: 3.4 / 7.0 / 5.6. Lead changes 3 to 5 per season. Resources at cap in 74 to 100% of kingdom-days. Bots do not use ruins, relics or traps.
  - **Rechecked on the deployed code (1a797ff, `sim_version: 15`); replaces the simulated numbers above, which came from the older checkout.** Same command, seeds 7, 11, 12 with 6 players and seed 7 with 5: 139 battles, 41 against players, 24 of those at landmarks, only 9 at the castle. Per day by era 2.6 / 6.6 / 4.9. Lead changes 1 to 5. Gold at cap in 97 to 100% of kingdom-days, so the castle's market power may be worth little (hypothesis).
  - **Exists and passes its tests:** castle opening in era 2 and its three powers, double last night, relics and traps in battles between players, ruins, era 2 soldiers. **Does not exist:** any era notice, a "first tower" record, a rival rule. Towers are absent with 3, 5, 7 and 9 players. Map lighting was fixed to day by the owner (2026-12-07). Screens not tried on a phone in this review.
  - **Needs real friends:** whether any of this is fun. No season with friends on this map yet.
  - **Gold needs tuning (Hesham calls it important, 2026-12-23).** In the four bot seasons on 1a797ff gold was at cap in 97 to 100% of kingdom-days, so gold rewards may be worth little. Studied below, no fix approved. A gold bounty on a player waits for this.
  - **Gold study, 2026-12-23 (nothing approved, no code changed):**
    - **Observed in code:** in a 7-day season the 2-star capital vein makes 108 gold an hour at level 1; wages of a mixed 100-soldier army are about 4.4. Only Barq, Shoela and Balsam cost gold to recruit or upgrade, and all their upgrades together cost 1,400. The growing cost from the seventh region (GDD §5) is not in the code. Bots never call the market or scouting, so their full gold is partly the bots.
    - **Observed in the live database (read only, 4 ended seasons on older rules):** 27 of 29 kingdoms ended with gold at cap, but at speed 8 the store fills in 1.5 real hours, so that snapshot is weak. In the last season 6 of 10 players used the market, and about two thirds of the bundles they bought were food.
    - **Simulated on 1a797ff, 6 players, seeds 7 and 11, temporary copy only:** gold at cap / empty by kingdom-days: now 98% / 0%; wages x8 95 to 100% / 0%; veins halved and wages x8 79 to 93% / 0 to 2%; veins halved and wages x16 62 to 64% / 19%. Numbers alone leave most kingdoms full and break the ones with big armies.
    - **Proposal:** give gold things worth buying (upgrades of every soldier, a spy, a bounty), then cut vein output to fit.
  - **Era redesign, Hesham's feedback the same day:** he likes the direction but has not approved it. Proposal: عصر الأرض (day 1, no attacks between players), عصر العهود (days 2 to 4, war and the castle open, double points for keeping a pact), عصر التاج (days 5 to 7, the leader wears a crown that whoever beats them takes). He rejected the side ideas "التوقعات" and "الإشاعة", and was lukewarm on "صانع الملوك" ("ممكن شوية"). Nothing is built.

- **2026-12-23 · Gemini narration.** Two local Gemini 3.8 Flash TTS Fenrir takes edited into one Egyptian male read with the gameplay music and cues. Listened to the final 19s mix. Both MP4s passed ffprobe duration checks and `ffmpeg -v error -i FILE -f null -`. Video stream hashes matched the corresponding Hype originals.

- **2026-12-23 · Observed voice edit.** Local `trailer/hype.cjs` recut replay footage with a group voice message, male Egyptian commentary, game audio and crown-splash.webp finale. Reviewed the full mix and one frame per second. ffprobe confirmed 19s video and audio at both 1080×1920 and 720×1280. Both passed `ffmpeg -v error -i FILE -f null -`. No phone or audience test.

- **2026-12-23 · Observed promo export.** Local `make.cjs` used guide-skip.png, Mamalik-motion-23 replay clips and game audio for an 18s Egyptian Arabic friendship/rivalry spot. Checked six frames and ffprobe (1080×1920, 540 frames, H.264/AAC). Both Al-Mamalik.mp4 and the 720×1280 WhatsApp copy decoded with `ffmpeg -v error -i FILE -f null -`. Audience response untested.

### 2026-12-25 · Soldier price study (nothing approved, no code changed)

- Hesham feels training became too cheap. **Observed in code:** the 2026-12-21 rescale split the 12-fighter cost over 100
  soldiers. A mixed 100 costs 190 food, 110 wood, 40 iron, 20 gold and trains in 73 s (7 days, barracks level 1).
- **Simulated** on a scratch copy of deploy `319c4a1`: `pnpm playtest:season --players 6 --seed {11,12,13} --days 7 --combat-v6
  --map kingdoms --landmarks --eras --kit --plan --keen`, 0 violations. Now / cost x3 time x5 / cost x8 time x5:
  soldiers trained 14.1k / 14.6k / 12.0k; mean army 438 / 415 / 354; weakest kingdom's mean army 303 / 288 / 198; army after
  one day 233 / 150 / 75; battles 149 / 158 / 126; food at cap 75 / 53 / 38% of kingdom-days. One 10-player pair (seed 7,
  now and x3) agreed.
- A flat price rise mostly slows day one, and x8 costs the weakest most. x3 does not meet the goal.
- **Limits:** three seeds each; bots train small batches on hourly visits, so refill time and the x5 training time are not
  really tested. Whether losing an army hurts needs real friends.
- **Open, not simulated:** keep the first soldiers cheap and raise the price as the kingdom's army grows. Not during the trial season.

### 2026-12-25 · Season monster «أم العقارب» (Claude; released into the trial season on the owner's word)

**Released 2026-12-25 19:11 Cairo** as 791baca on `codex/deploy-playtest`, migration `beast_event` on the live database. Storm at 19:15, she comes at
22:00, ends 22:00 on the 26th. The statements about "local only" and "uncommitted" below are from before the release.

Hesham's idea: a monster with a large shared health pool stays one day, kingdoms send waves of real armies, more damage earns
more resources, and if it survives, everyone loses half of their occupied lands. Everything below is Claude's proposal around that.

- **When and where (7-day season):** 21:00 on day 3 to 21:00 on day 4, on the closed castle; news 12 hours before.
- **Waves:** at most 6 per kingdom, up to 100 soldiers, half an hour's march for everyone. Half of the fallen return.
- **Fight:** claw sweep, tail strike on the most crowded squad (then the tail sticks and the belly is open), burrow, brood; three
  phases of shared health; at each new phase it resists the soldier type that hurt it most. Needs a new battle mode and one new cue.
- **Reward:** resources by each wave's damage, the same scale for every kingdom size; a kill bonus; titles for total damage and best wave.
- **Penalty:** half of the lands outside the capital, rounded down, a quarter if 25% health or less is left. They turn neutral, and
  kingdoms that never attacked wait 6 hours before taking any of them.
- **Hypothesis:** 11 kingdoms, health of 55% of all possible average waves. A turnout model with assumed plan values (not the battle
  simulator) gave a win in 36% of cases at 75% turnout with 4 waves each, 96% at 85% with 5, about 0% at 50% with 3.
- **Main risk:** a kingdom with only a capital has nothing to lose if the monster survives. No battle has been simulated.
- **Concept art (Codex, not approved):** `../Mamalik-Beast/boss_battle.png` and `boss_sheet.png`. The shared counter and news card
  could be reused from `feat/ghost-ship`. Not for the running trial season.

**Trial page, now a live fight (owner, 2026-12-25: "ابني المرحلة الأولى").** Branch `feat/beast-trial`, worktree `../Al-Mamalik-beast`,
from 23eb61f, uncommitted. Launch entry `beast-trial`, then `http://localhost:5299/?beast=1`; development builds only. No server,
database, season rule or patch note. Phases 2 and 3 and their art are not built, as asked.

- **Owner's steering the same day:** (1) never hand players the winning plan; they find it. (2) Choosing a time in seconds was rejected as
  too systematic. (3) Real time instead: lead the squads during the fight, with a limited number of tries. (4) A better looking battle interface
  (buttons, frames), leaving soldiers and arena alone.
- **Play:** pick 4 of 7 squads (25 men each), 90 seconds. Drag a squad to a place or onto her; one skill per squad with a cooldown. Each blow
  except the call of her young is shown at least 2 seconds ahead by her body and the ground, never in words. Her health carries over
  between 3 tries; leaving early uses a try.
- **Pointed skills (owner, 2026-12-25):** Shoela's fire and Balsam's cure are swiped from their button to the place or the squad (or tap the
  button, then the place); a finger brought back to the button lets go. Fire used to fall on the nearest young or 70 ahead, and the cure went
  to everyone near. The cure now goes to one squad. Power, reach and cooldown are unchanged; simulated damage of the healing team moved by
  0 to 2k a try. Seen with real touches at 390x844 and 360x640.
- **Fire on her, pointed charge and arrows (owner, 2026-12-25; no crack for Haddam):** fire now burns her too (`fire.her` 30 a tick, less through
  the closed shell). The charge is swiped: at a side of her it goes round to that side, elsewhere it rides to the place, and it tramples young
  on the way (`charge.trample` 80). The volley is swiped to a place, lands 0.8 s later, once, on her or the young (`rain`). Simulated
  damage a try (16 fights, before to after): fire team slow 5.9k to 7.3k, good 10.4k to 13.2k, quick 31.5k to 37.6k; shooters 3.6k to 6.6k, 9.6k to
  13.1k, 13.8k to 16.1k; the other teams about the same. The stand-in players do not aim, so aimed play is not simulated.
- **Announcement and lesson (owner, 2026-12-25; built on the trial page only).** Owner's outline: a sandstorm at the castle with Sanad
  and a camera flight; 3 hours later, for example at 22:00, she appears and Sanad explains; one attack every 3 hours; a lesson before a
  player's first fight; hard but well beatable when 60% of the players attack. `?beast=1` now runs storm, a button in place of the 3 hours,
  her arrival, Sanad's account, the lesson, then the fight. The lesson teaches moving, attacking, a tapped skill, a swiped skill and
  leaving marked ground; nobody falls, it can be skipped, and it names no way to beat her. The map is a copy of a local season.
- **Event numbers.** Owner, 2026-12-25, after seeing 3 hours and 30,000: one attack every 2 hours, more health, always in proportion to the
  number of players, a challenge that can be lost but is not impossible; losing half of the taken lands is wanted, to renew the game.
  Proposed from that, not yet approved: 24 hours and 50,000 per player (`BEAST.event`, `beastHealth`; 500,000 for 10). Turnout model
  (`playBeast` damage, 10 players, 8 waking windows, guessed skill mixes), wins at 40/50/60/70% turnout: ordinary group 23/57/81/95%, new
  group 1/4/19/45%, skilled group 87/99/100/100%. Ordinary group at 60%: 70% with 4 players, 92% with 20. How good the group is matters
  more than its size, and is not known yet.
- **Server part, local seasons only (owner, 2026-12-25: "ابدأ ومعاه الاقتراحين", shared health, two hours and the loss, counting active
  players and health that learns from the group).** Same branch, uncommitted, not on any live database. A season gets the event only from
  `playtest:start --landmarks --beast <minutes>` (storm after that many minutes, she comes 3 h later; use `--speed 1` and skip with `/dev/clock`).
  - **Behaviour:** health is set once, 50,000 for each player seen in the 24 h before she comes. The server gives the seed, the client sends
    only its orders, the server replays them and takes the damage off. A fight cut by a closed game or a lost connection is sent on
    return. Slain: resources by damage share. Survived: half of the taken lands go to bandits, soldiers walk home, nobody dies.
  - **Claude's numbers, not approved:** reward base and its x0.5 to x2 range, half rounded down, furthest lands first, 3 minutes' grace for a last
    fight, learning steps (x0.6 to x1.5 a time, x0.4 to x3 in all), at least 2 players counted.
  - **Observed** (local seasons, headless Edge, touch, 390x844 and 360x640): storm, arrival, account, sheet, a full fight and its damage on the
    server, the two-hour wait, closing and losing the connection mid-fight, back, tapping her, the time running out. **Only in server tests:**
    a real victory with rewards and a real loss of lands; their sheets were seen with made-up data.
  - **Tests:** shared 547, client 1,312 pass. Server and worker together 292 of 297: five setup steps passed their 10 s limit while suites ran side by
    side; those five files alone passed (54). Types, lint and formatting clean.
  - **Absence shield (owner, 2026-12-25: "اعفيه"):** a kingdom whose shield is up when the loss falls keeps all its lands, whenever the shield was
    raised. Sanad and her sheet say so. Server test: raised in the last minute keeps, ended before the end loses, no shield loses.
  - **Open:** the castle can still be fought over during the event; real soldiers
    are not spent; schedule in real seasons; push notices; a real phone; the branch is behind `codex/deploy-playtest`. The trial season's freeze still stands.
  - **Files:** `packages/shared/src/season/beastEvent.ts`, `apps/server/src/services/beastEvent.ts`, `supabase/migrations/20261225180000_beast_event.sql`,
    `apps/client/src/beast/{BeastEvent,BeastTelling,BeastLessonFight}.tsx`, `beastSheet.ts`, `beastState.ts`.
- **New files:** `apps/client/src/season/castleOmen.ts` (`setOmen`, `focusOmen` in `SeasonMapScene`), `apps/client/src/beast/`
  (`BeastStory.tsx`, `beastLesson.ts`, `lessonCourse.ts`, `sampleMap.json`), `tools/art/build_storm.py`, `assets/beast/storm.webp` (GPT image through Codex).
- **Files:** `packages/shared/src/config/beast.ts`, `packages/shared/src/battle/beast/{live,players}.ts`, `apps/client/src/beast/`,
  `apps/client/src/replayV6/liveHud.ts` (painted interface, only for battles led by hand), `tools/art/build_beast.py` and
  `build_battle_ui.py`. Optional hooks in `ReplaySceneRanks`, `ReplayPlayerV6`, `ranksSound`, `ending.ts`, `resultV6.ts`.
  The earlier wave version is kept in `../Mamalik-Beast/old-wave-version/`.
- **Simulated with stand-in players** (damage in one try, of 60,000): charging in 1-3k, tapping every button 2-6k, slow reactions 4-20k,
  good 22-36k with shields and cavalry or swordsmen (9-10k with shooters), quick 14-49k.
- **Observed:** headless Edge at 390x844 and 360x640 with real touch input: all blows but thrown stones, the skills of four kinds, win, three used tries,
  watching again, 57-59 frames a second on this computer. `?trial=1` was played to its result and looks as before.
- **Checked:** 1,308 client and 539 shared tests, types, lint, format, a throwaway build.
- **Open:** fun and thumb control on a real phone, frame rate and sound there. The owner kept the 2 seconds of warning and all numbers as they are (2026-12-25). Not built: the hours between
  tries, and the server replaying the orders to check the damage (`replayBeastFight` gives the same log from seed and orders).
  The painted interface could later serve ordinary battles; not proposed for the trial season.

### 2026-12-24 · Ideas list for short visits (owner liked four; design only, nothing built)

Players of the trial season asked for something quick to do several times a day. Hesham asked to put these on the list of
things we want to add. No number or detailed rule below is approved, and no features ship during the trial season.

- **Kingdom stance (وضع المملكة):** one tap picks careful (stronger defence), work (more production) or alert (faster
  army), each with a cost. Hesham: it needs good balance.
- **Sea monsters (from the daily challenge idea):** hard places beside the map, for example in the sea, with valuable
  rewards such as resources or an extra advantage. Optional: an alliance goes together and every winner gets the same reward.
- **Strange caravan (قافلة غريبة):** appears at random and repeats, so everyone gets a chance; 2 or 3 on big maps by
  player count. Hesham's example: it carries 1000, one attacker takes at most about 33%, so at most 3 attackers. Open:
  what happens when two arrive together.
- **Council vote (تصويت المجلس):** everyone votes on tomorrow's law, for example faster attacks on the castle.
- **Still looking for its shape:** sending soldiers or a scout somewhere and having them come back with something.
  Hesham's worry: too many details would turn the game into a big RPG and bore people.

### 2026-12-23 · Mobile icon and splash proposal

- Cloudflare Pages succeeded on 1c98646. The public root served index-C_CJun4v.js with both crown and battle-plan patch IDs. Five PNGs, the splash WebP, manifest and service worker matched the release. Follow-up only wraps the patch note for Prettier.

- Owner authorized merge and publish. Integrated in separate worktree `../Al-Mamalik-crown-release`. Merged client `pnpm --dir apps/client` typecheck, build and test (1,210 passed). Cloudflare Pages succeeded. Fetched `https://al-mamalik-playtest.pages.dev/` and verified `index-C_CJun4v.js` includes crown and battle-plan patch IDs. All five served PNGs, splash WebP, manifest and service worker matched the release files.

- Final Edge mobile check via Playwright at `http://localhost:5359/?loading` (360×640, 390×844, 430×932) recorded one splash request per load after switching Phaser to image preload reuse. Short-screen preview showed full width and the long Arabic status below the compass. Added padded maskable export. Checked built manifest dimensions from PNG headers with Node. Client typecheck, 1,206 tests, build and targeted ESLint passed again.

- **Approved and implemented locally** — option 4, crown. `apps/client/public/crown-*`, manifest, index, duel, push icon, Phaser `ui/LoadingScreen.tsx`, patch note `2026-12-23-crown`. Client `pnpm --dir apps/client` typecheck, test (1,206 passed), build passed. Edge `/?loading` showed the crown and status at 360×740, 390×844 and 430×932. Initial 360×640 had side margins. Installed launch and physical phone untested.

- Hesham requested alternatives without letters in the icon. Compared 1 gate, 2 banner, 3 falcon and 4 crown with matching splash illustrations in the same local folder below. Edge `--headless --window-size=1296,684 --screenshot=compare.png` on compare.html shows 48 px square and circular previews. The circular crop cuts the flagpole tip, while the crown and falcon face remain clear. No selection yet.

- Observed in `apps/client/public/icon.svg` and `apps/client/src/ui/LoadingScreen.tsx` that the crown and island capital use different silhouettes. Proposal only — echo the crown in the battlements of `season/capital-b.png` and repeat the gate below two rival flags at dawn. Local concept and HTML preview in `~/Desktop/myshemsi/.codex/visualizations/2026/12/23/01a2a2e4-ca86-7132-800d-080059b22ef4/`.
- Observed with Edge `--headless --window-size=480,780 --screenshot=test.png` on preview.html. At 48 px the circular mask clips the tower bases. At 360×780 the title reads but ribbon tips crop. Allow more margin if approved. Physical phone and installed launch untested.

### 2026-12-23 · Battle motion preference session

- Owner direction, 2026-12-23. Pursue both individual soldier decisions and tactically distinct forces. A rebuild is acceptable if needed. No specific architecture or roster chosen. Director’s proposed test (unbuilt): at a river crossing one spearman protects archers from cavalry while another holds the crossing. Compare with a landing behind the archers. Check at phone size and normal speed whether viewers can explain both individual choices and the effect of the landing without narration.

- Owner clarification, 2026-12-23. Hesham leans toward an organized approach followed by individual fighting. Regrouping should not interrupt a more useful action. Arena richness means varied forces and what they can do in battle (soldiers and boats were examples). No new units or mechanics approved.

- Owner feedback, 2026-12-23. In Age of Empires II each fighter seemed to be following orders as battle began. Mechabellum felt close to Al-Mamalik in concept. Hesham highlighted soldier intelligence and liked the richness of its arena. These are preferences, with no decision yet on individual simulation or interactive terrain.

- Hesham found the initial Steam snippets too sparse to judge. Replaced them in the local review with timestamped YouTube gameplay. Observed at multiple points in Edge, including Age of Empires II (0–22 s) and TABS (29–53 s). Local `test2.cjs` confirmed four playback starts and `vote.cjs` verified four choices after moving the buttons. File mode offers direct links. No preference inferred.

- Observed in Edge at 390×844. Local `capture.cjs` used the client Vite demo `?replayv6=battle&terrain=T&seed=motion23-T` (plain, river, forest), 100v100 simulated armies, no injected events. Captured the replay canvas at a fixed 30 fps without audio through the end beat. `ffprobe` confirmed 16.8, 21.6 and 35.2 s. Local `test.cjs` verified playback of these MP4s and four streamed Steam references, half speed and timestamp selection. Scripts and media stay beside the review page in Downloads. Preferences pending.

### 2026-12-21 · Top-down army sketch (training prototype only)

- **2026-12-21 4-terrain hybrid rules (owner-approved prototype direction, training only)** — `apps/client/src/ranks/{terrain,shape,sim,field,main,terrain.test}.ts`. Added symmetric hybrid terrain rules matching all 4 painted arenas: `plain` (open `400px`, charge `+15%`, healer `+10%`), `river` (dry central ford `x=126..274`, water wings `y=232..308` slow `-40%`, cancel charge, `-20%` damage, spears `+10%`, horses `-10%` speed, non-flank infantry funnels to ford), `mountain` (narrow `280px` pass `x=60..340` with auto-fit deployment and zero overlaps, archers `+15%` range, axes `-10%` speed), `forest` (tree wings `x<=92`/`x>=308` give `-38%` arrow cover and slow/cap cavalry charge `-30%`/`0.35`, axes `+12%`, bows `-12%`). UI adds tappable planning terrain banner, planning-only zone overlays, unit-button `▲/▼` badges, 2s start banner, river water ripples, and forest leaf-cover glints. Simulated `100v100` (`72` matchups across 6 plans) + `80v100` oblique (`12` foes): `plain` `W=42/72` (`to=6`, `oblique80=5/12`), `forest` `W=45/72` (`to=5`, `oblique80=4/12`), `mountain` `W=38/72` (`to=11`, `avg=34.1s`, `oblique80=2/12` — narrow pass forces tight frontal formations `plan 0/1` up to `9/7`), `river` `W=47/72` (`to=13`, `oblique80=4/12`, `plan 1` formation up `4→8`). All 4 arenas mirror-symmetric (`|a-b|<=4`). Verified: `tsc`, `eslint src/ranks`, `vitest run src/ranks` `34/34` (`7/7` files), headless Edge 360×738 (`.playtest/review/terrain-{river,mountain,forest}-plan.png`, `terrain-river-fight.png`, 0 errors). Real phone open.

- **2026-12-21 tactical pass (experimental, training only)** — `apps/client/src/ranks/{sim,balance,field,main,tactical.test}.ts`. Preserved `old`, `revised`, and `diminishing` byte-for-byte; added `tactical` (`التكتيكي`, default) + oblique hammer-and-anvil plan `5` (`التفاف`) + 4 painted arenas (`plain`, `forest`, `mountain`, `river`) + vector unit emblems on squad pills + live tactical event VFX/callouts + persistent replay HUD (fixing dropped rapid speed taps). Simulated across the 180 fixed matchups (`old` / `revised` / `diminishing` / `tactical`): at `100` wins `31/35/16/31` and timeouts `12/29/39/5` (`avg 36.2s`, fastest); at `90` wins `5/2/4/8` (`plans 0/0/3/0/5`, timeouts `1/8/25/1`); at `80` lazy plans `0/0/1/0`, while oblique `plan 5` (`80` vs `100` same starter roster across 12 foes) won `5/12` in `tactical` vs `0/12` in `old`/`revised`/`diminishing`. Verified: `tsc --noEmit`, `eslint src/ranks`, `vitest run src/ranks` `30/30` (`6/6` files), `vite build` (`320` modules), headless Edge 360×738 (`.playtest/review/tactical-{start,compare,river,mid,4x,done}.png`, 0 errors, rapid 1×→4× tap verified). Physical phone and human fun open.

- **2026-12-21 diminishing returns (Codex, prior to tactical pass)** — `apps/client/src/ranks/{sim,main,returns.test}.ts`. Added per-type pooled `efficiency = sqrt(15 / (5 + active))`. Simulated 180 matchups: at `80` opened 1/60 win (17–14 timeout), at `90` 4/60 wins (25 timeouts), at `100` dropped player plans to 16W/9D/35L with 39/60 timeouts.

- **2026-12-21 observed** — Edge touch emulation 360×738, pressure 90 variant 2 enemy 1. Revised 19–0 then comparison 0–15 with previous score visible (.playtest/review/retry1.png and retry2.png). Rapid speed taps sometimes reached only 2×. Physical device untested.

- **2026-12-21 experimental rules** — apps/client/src/ranks/{sim,main,field,comparison.test}.ts. Shared edge limits melee files, two spear ranks. Side/rear +35/+65%, stronger counters, morale drops from losses and exposed or multiple directions, recovers without incoming strikes, below 40 damage falls 40%. Client tsc and ranks ESLint passed. `pnpm --filter @mamalik/client test src/ranks` 20/20 including 1,080 paired simulations (5 plans × 12 foes × 3 sizes × 6 settings). At 90 wins out of 60 baseline/frontage/angles/counters/morale/combined = 5/0/1/4/4/2. At 80 all zero. At parity both sides surviving at timeout rose 12→29. Extra combined run without frontage at 90 and 80 gave 5 and 0 wins. Fixed plan comparisons only, no player win-rate inference.

- **2026-12-21 pressure follow-up** — fifth playable plan in balance.ts and main.ts after exploratory 400-candidate search at 80 against two automatic opponents. balance.test.ts isolates its positions and orders. At 90, wins out of 12 for default/positions/orders/combined were 1/2/0/4 (2 combined wins outside the search pair). At 80 all zero. Same-type automatic opponent at 90 gave 0–20, 1–4, 0–25, 12–0 survivors respectively. Client tsc, ranks ESLint and `pnpm --filter @mamalik/client test src/ranks` passed (15 tests). Edge 360×738 touch verified switching to 80 and starting, then 90 pressure replay at 4× ending 12–0. No simulator changes.

- **2026-12-21 simulated balance** — apps/client/src/ranks/{balance,balance.test,main}.ts. Size selector and four fixed plans against 12 opponents (3 rosters × 4 plans). Matched type counts across plans. Vitest src/ranks/balance.test.ts passed 144 deterministic matchups. Wins by auto/formation/orders/both at 100 were 4/4/7/7, at 90 were 1/0/0/0 (only win 6–2 at 45s against oil auto), at 80 all zero. Combined plan reversed three losses at parity only. No combat tuning. Single fixed matchups do not estimate player win rates.

- **2026-12-21 tactical orders** — apps/client/src/ranks/{main,field,sim,sim.test}.ts. Per-squad automatic, hold and fire, direct attack, left/right flank and tap an ally to protect. Numbered targets and dashed link in the order panel. Disband remaps or clears protection. Client tsc, ESLint on ranks and `pnpm --filter @mamalik/client test src/ranks` passed (13/13). Edge 360×738 touch emulation confirmed shield 2 protecting archers 5, return to formation and battle start. Evidence .playtest/review/orders0–5.png.

- **2026-12-21 squad AI** — apps/client/src/ranks/{sim,main,sim.test}.ts. Cavalry seek exposed rear targets via their wing, nearby spears/shields screen archers from horses and axes, axes check for a clear corridor or focus shields. Replay captions follow squad intent and contact. Simulated 100 per side, moving only spears saved 4 left archers at 12s (15 vs 11). Breach axes reached archers at 7.2s, hit shields first with gap closed. Client tsc, ranks ESLint and `pnpm --filter @mamalik/client test src/ranks` passed (10/10). Edge 360×738 touch emulation showed axes crossing the gap. These are fixed drills, not general balance evidence.

- **2026-12-21 formation controls** — apps/client/src/ranks/{shape,main,field,sim}.ts and shape.test.ts. Drag center to move, side to change frontage, bottom for rows and top horizontally for 15° facing increments. Fixed headcount, whole ranks. Facing affects targeting, contact and frontal protection. Collision uses conservative axis-aligned bounds. Client tsc, ranks ESLint and `pnpm --filter @mamalik/client test src/ranks` passed (8/8). Edge 360×738 emulation showed a 45° six-row formation entering battle. Default 12 vs 0 survivors, left shield alone turned 90° gave 1 vs 3, single scenario only.

- **2026-12-21 contact pass** — apps/client/src/ranks/{main,field}.ts use replay strikes and losses for lunges, recoil, sparks, dust, cavalry trails and death clips. Frames and movement rules unchanged. Client tsc, ranks ESLint and Vitest src/ranks/sim.test.ts (5/5) passed. Edge 360×738 emulation showed contact, 4× finish with 12 vs 0 at 37.6s matching simulation, replay at 1×. Fallen soldier locations are representative because the simulation tracks squads.

- **2026-12-21 follow-up** — src/ranks/sim.ts checks occupied space and slides blocked squads sideways. main.ts and field.ts interpolate movement and animate shots toward logged targets. Simulated overlapping frames at 2/4/8 left shield rows fell from 128/85/137 to 0/0/0. Updated survivors 6/12/5 vs 0, superseding initial results below. Client tsc, ranks lint and `pnpm --filter @mamalik/client test src/ranks/sim.test.ts` (5/5) passed. Edge touch emulation 360×738 showed live combat at 6s. Dense traffic and device performance unverified.

- **Implemented** in apps/client/ranks.html and src/ranks/. Local Phaser sandbox, drag, redistribute up to 100, split, edit kind and rows, replay and compare losses. Allied squads can overlap in motion. At 45s survivors decide. No server or economy integration.
- **Simulated** against a fixed opponent with oil on the left. Changing only the left shield from 4 to 2 rows delayed its first strike from 2.4 to 3.2s and reduced survivors from 13 to 7. Single scenario only. Client tsc, ESLint on ranks and Vitest src/ranks/sim.test.ts passed (2 including deterministic 90 vs 100). Chrome 360×738 emulation verified drag, rows, speed and replay on initial mirror matchup. Physical phone and human interpretation open.

- **Observed** — GDD §8 caps each side at 12. The Dec 18 comparison used fixed squads of five. Hesham's sketch places cavalry on both wings, armor in the center and archers behind.
- **Hypothesis** — Dragging 6–8 variable-size groups could make allocation and flanking legible. Compare with Hex at 360px. Start at 100 each, move only spears against a flank, then vary group sizes at fixed total. Check whether players can explain the outcome. Training, saved defense, casualties and garrisons remain open if counts become real.

### 2026-12-21 local rehearsal and combat (observed)

- New SQL 20261221010000, expeditions.ts, march.ts and previewV6.ts. ArrivalV6 tests 13/13, replay + loadout 14/14. Server snapshot survived equipment change. A seeded trap was removed after combat, v12 log matched both sides. PGlite seasonRehearsal.test.ts verified immediate warning outbox, 03:00 Cairo order, no resolution before 09:00, one battle after double processing, protection to 10:00, final votes and season 2. Device delivery unverified. Worker resourceSnapshot.test.ts checks allowed surplus against stored stock. These are internal tests, not live delivery.

### 2026-12-21 local seasons after economy and era gates (simulated)

- From apps/worker run `node --import tsx .playtest/trace.mts --players N --seed S --days 7 --combat-v6 --out .playtest/after-S` (ignored diagnostic copy of src/season/run.ts with 22:00 Cairo ranking samples). Standard 7/8/9 (6/6/8 bots) had 6 PvP in 91 fights, 8/17 pacts accepted. Seven of 20 lost their first two fights to bandits, six later won a fight and two won their season. One late lead change. Seed 7 day 6 bot2 161 vs bot6 157 at 22:00, kept pact +5 tipped final to 162 vs 161. Separate core-priority 10/11 (6/8 bots) had 4 PvP in 60, both winners zero treaty points. No betrayal or coordinated coalition. All five passed report checks. Bots did not use new gear or ruins. Human reactions unknown.

### 2026-12-21 baseline (simulated)

- `pnpm playtest:season --players 6 --seed 7 --days 7 --combat-v6 --out .playtest/season-before` on d997d20. Trace in apps/worker/.playtest/season-before-trace. Bot2 recovered from two day-four losses. No opening double loss. All 23 fights were PvE. Four pacts, no betrayal. Bot2's extra 10 treaty points offset bot5's extra key hold. Tied at 161 on day 5, 171 on days 6–7, no day-seven combat. Report flagged 11 above-cap samples, diagnosis pending.

### 2026-12-21 pre-season review on d997d20

- **Observed** via `git ls-remote origin HEAD refs/heads/codex/deploy-playtest`, Pages bundle includes `2026-12-21-painted-look`, API `/health` returned ok. Backend revision, scheduled delivery while offline and push unverified. CI push filter is main only. Local `pnpm typecheck` passed all four packages, `pnpm exec vitest run --maxWorkers=4` passed 1,703/1,703, `pnpm --filter @mamalik/client build` succeeded with chunk-size warning.
- **Observed in code** at `SeasonMapScreen.tsx:249,3501` and `ruinsCard.ts:107`. The advertised formation trial sends eight fixed level-2 fighters. Charges and rewards reset on remount. Era helpers drive UI without training gates or contested shrine integration. PvP preview and resolution omit loadouts (`previewV6.ts`, `march.ts`). No evidence of PvP advantage. Mirror preview copies counts only. New seasons activate decrees (`rooms.ts:396,413`, GDD §3 text vs Dec 20 decision), and pasture remains in mapgen.
- **Observed locally** with `pnpm playtest:start --players 4 --speed 1 --combat-v6`, Edge 360×800, bot1, screenshots `.playtest/review/{first,cap,build,done}.png`. Three taps to queue barracks, 10 min preview vs 3:20 actual. Client build multiplier omits season pace (`SeasonMapScreen.tsx:1029`, server `build.ts:243`). Check 7/14/21 days. **Needs real friends** to tell if losing the cue inside the capital causes hesitation. **Proposal** hold full M1 pending persistence and era integration, then rehearse on two phones including offline warning and rollover.

### 2026-12-20 art-director style-consistency audit for the premium look (findings only, nothing approved or built)

- **Owner direction (2026-12-20):** Hesham chose the painterly Arabian Dawn style as the single style for the premium look
  (consistent with `decisions.md` 2026-12-20). The AI asset pipeline (style references/LoRA + post-process + approval
  contact sheet) is a proposal, not approved yet.
- **Evidence (observed, 390×844 headless Edge, isolated `.playtest-artaudit` season, processes stopped):** screenshots in
  the thread storage `audit/` folder (not in the repo).
- **High:** map mixes Tiny Swords pixel trees/bushes/sheep/rocks/pawns/clouds/foam with FLUX painterly buildings
  (`SeasonMapScene.ts`, `siteArt.ts`, `mapAtmosphere.ts`); flat code-drawn region borders and pins; pixel resource HUD
  and `ui/arabian/*` panel chrome (recoloured Tiny Swords) on region/train/army cards; flat code-drawn bottom nav;
  formation and replay arena is a flat lime-green field with a hex grid, no terrain or depth, and flat beige HUD buttons
  (`FormationSceneV6.ts`, `ReplaySceneHex.ts`). V6 chibi fighters and FLUX buildings are the strongest pieces and the
  style reference.
- **Layout bugs (observed):** train card clips a cost glyph at the left edge; `?trainv6` steppers cut off at the bottom.
- **Not captured:** rooms/login, settings, patch notes, a march, a ruins card, the result card.
- **Recommended slice (art-director, hypothesis):** map + HUD + region card first (HUD/nav icons → panel kit → biomes and
  trees/rocks/bushes → borders), then the battle arena.
- **Open owner decisions:** replace Tiny Swords units/buildings too or keep for neutrals; painted vs wood-and-gold
  panel frame; painted arena per biome vs flat hex field; seamless biome tiles vs whole-island painting.

### 2026-12-20 full V6/Hex season review (deploy `9091507`; findings only, nothing approved)

Worktree `.claude/worktrees/season-review`, branch `review/season-dec20`. Runs: 7-day `--combat-v6` bot
seasons (5 stock, 3 all-active, 4 mixed, 4 same-brain 8 visits v 3 visits, 4 of those with 8 h protection) and one
4-player local season played at 390x844 to the end (209 battles). Bots prove balance, not fun.

- Observed: the V6 formation board draws the old diagonal zone over the hex cells. 5 of 28 cells are outside the drawn zone and
  a drag there was refused; fighters are snapped to another cell when the battle starts.
- Observed: attack sheet preselects about half the garrison (8 of 15) with no enemy strength; the tutorial's suggested
  first attack, sent that way, lost. "ليه؟" on a hex battle only opens the replay. Result card reads "خسايرك: باقي ٤".
  The defender is red in the replay but blue on the map. The barracks card names removed units and shows 10 min for a
  3 min 20 s build. Two-line titles overlap the body in the "وإنت غايب" card.
- Simulated: same bot logic, 8 visits v 3 visits a day: average 318 v 217 points; the active three filled 11 of 12
  top-three places. 8 h protection: 313 v 218, so it does not fix the gap.
- Simulated: 23-44 battles a day with active players (6 kingdoms). Gold was at cap on 62-83% of kingdom-days even for
  bots that spend all they can. Observed loot from one core raid was 129 resources.
- Simulated, auto formations, level 2, 60 fights each: 116 of 182 match-ups end at <=10% or >=90% (target about 70%).
  Mirror attacker wins 24%; level 2 v 1 wins 74%, level 1 v 2 wins 2%. 25 hand-like layouts: 0-38%, median 15%, against
  22% for auto.
- Tests: 2640 passed; one hook timeout under load, passes alone (13/13). `season.test.ts` was not run.
- Not tested: real phones, real friends, 14/21-day seasons, diplomacy between people.
- Review-only bot switches (`SWEAT=135`, `SMART=1`) are in `apps/worker/src/season/` in that worktree, uncommitted.

**Deferred fix list (Hesham, 2026-12-20: keep these, we will need them later).** Nothing here is fixed yet. Tick an item only
when it is fixed and checked in the real client. Re-check each one against the code first: Milestone 1 may change these files.

Bugs (no design decision needed):

- [ ] Formation board: draw only the 28 hex cells and accept a drag onto any of them. Remove the old diagonal zone and dashed
      line (`FormationSceneV6.ts`), snap drops to the cell and drop the old depth check (`insideZoneV6` in `formationV6.ts`),
      and make `autoFormationV6` place fighters on hex cells, so nobody moves when the battle starts.
- [ ] "ليه؟" on a hex battle must give a reason, not only open the replay (`inboxCard.ts`, `SeasonMapScreen.tsx`,
      `ArenaPlayer.tsx`).
- [ ] Result card wording "خسايرك: باقي ٤"; side counts clipped at the left edge (`ReplaySceneHex.ts`, `resultV6.ts`).
- [ ] Replay side colours must match the players' map colours (the defender is always red).
- [ ] Barracks card: remove the old unit names, show the real scaled build time (`trainCard.ts`).
- [ ] "وإنت غايب" card: two-line titles overlap the body.
- [ ] `carryPerUnit` (`config/march.ts`) has no entry for shieldbearer, halberdier, sapper and hakim.

Need a proposal and Hesham's approval first (rules and balance):

- [ ] First attack: show the enemy's strength and do not preselect a losing half-army for the tutorial's target.
- [ ] Visits: more visits a day still win (318 v 217 points). Scheduled orders are an untested idea.
- [ ] Counters nearer 70%, smaller level gaps, and hand-made formations that can beat auto.
- [ ] Loot that matters and a use for gold (at cap on most days).
- [ ] Fewer, weightier battles (209 in one 7-day season with 4 players).

### 2026-12-20 review of Milestone 1 "Arabian Dawn" in progress (findings only; order below is a recommendation)

Read: Gemini's V3 blueprint and decision brief, and the uncommitted code on `feat/m1-arabian-fantasy-gate0` (main checkout)
as it was that day. Simulated with 300 seeds per match-up; the map was seen once in the local client at 390x844. No phone test.

- Good: three eras, gradual unlocks, banked ruin charges (cap 2, +1 per 12 h), and parking the new characters for M2.
- Simulated: ruins are too easy. The brief says 12v12, but `config/ruins.ts` has 6-7 guardians. Five auto formations of 12
  (level 1 and 2) won 100% in almost every case; the lowest was 83% (12 archers, level 1, `djinn_crucible`).
- Simulated, the mirror army of `loadoutV12.test.ts`, level 2, trap in column 3: the attacker wins 15% with no loadout, against
  the brief's 45-55% target. `mirror_ward` lowers it to 6%, `oil_rune` gives 9-16% by row, `quicksand_sigil` stays at 15%.
  Defender relics `mirage_veil` and `ember_banner` raise the attacker to 24%.
- Observed: the relic balance test allows an 18% swing while the brief says 15%. From a 15% base, a relic that always loses
  still passes. It tests attacker relics only; traps have no balance test.
- Observed: traps and relics would sit on the formation board that still has the bugs listed above.
- Hypothesis: ruin charges are fair for busy players, but do not change the visits gap in wars between players.
- Observed: new buildings look much better, but the ground texture visibly repeats and biome borders are hard straight lines,
  unlike the approved mockup.
- Observed: eras, ruins and loadouts are not wired to the server or any screen yet. `GDD.md` and `visual-language.md` still
  describe the old rules and look.

Recommended order:

- [ ] Commit the M1 work; update `GDD.md` and `visual-language.md` to the approved decisions.
- [ ] Fix the formation board before adding traps and relics to it.
- [ ] Make ruin guardians a real puzzle, then wire eras and ruins and playtest them on their own.
- [ ] Then trap + relic, with balance tests near a 50% base, for both sides and for every trap.
- [ ] Fix the ground repetition and biome borders. Leave AI video animation of buildings for later.

- 2026-12-15 observed: local ComfyUI FLUX.2 klein, node art-src/lab/tools/gen.mjs all 1 215 (hybrid run separately), tools/cutout.py and board.cjs from main checkout cwd with swordsman worktree actions. The initial diorama baseline was incorrect and removed from board.cjs. Six stills reviewed at 204 and 64/48 px max dimension. Generated guard omitted sword. No phone or motion validation.
- 2026-12-15 observed: four-player local playtest 3178/5198 at 11ac6ea, bot1 Chrome 390x844. SeasonMapScene.ts uses owner castle + separate flag, gate, dome and banner. From art-src/lab run node map.cjs, trial.cjs, study.cjs then compare.cjs individually. Two browser-only overlay experiments beside unmodified baseline. No deploy.
- 2026-12-15 observed: generated two castle/house pairs locally via node tools/bud.mjs all 1 459 and node tools/wing.mjs all 1 460 in art-src/lab. cutout.py --pixel 64/32, node fantasy.cjs then node worlds.cjs. Verified 390x844 season renders with adjusted flag anchors and existing settlement locations. Browser-only, blue samples only.
- 2026-12-15 observed: art-src/lab node tools/oak.mjs all 2 538, cutout.py --pixel 76/32, node oak.cjs then node oak-board.cjs. Chrome bot1 at 390x844, quarter-538.png and quarter-539.png. Reduced preview scale to 0.86 and offset keep +5/+4 to clear quarry in this view. No other zoom, colour or device verified. No client changes.
- 2026-12-15 observed: in art-src/lab run node on measure.cjs, keep.cjs, warm.cjs, test-keep.cjs, test-warm.cjs and keep-board.cjs in sequence. House1, Rock1 and Tree1 share #161c2e. Two original 96x76 castle studies rendered at 0.82 world scale in 390x844 bot1 Chrome, unchanged houses and resources. Browser overrides only. Other zooms and phone unverified.
- 2026-12-15 depth experiment only. Ran node depth.cjs, node test-depth.cjs and node depth-board.cjs in art-src/lab. Original stepped volumes projected with screen Y = 71 + round(0.54 * groundY - height), curved tower bases, contact shadow and gate steps. Inspected quarter-depth.png in local bot1 390x844 Chrome. Walker can overlap left tower. No client changes or physical device check.
- 2026-12-15 observed: depth.png uploaded locally as keep-guide-1215.png, ComfyUI ReferenceLatent FLUX.2 klein. In art-src/lab node tools/volume.mjs sun 2 743, cutout.py raw/sun-744.png sun-744.png --pixel 78, then node stone.cjs, node test-stone.cjs and node stone-board.cjs. Checked adjusted palette and contact shadow in bot1 Chrome 390x844, quarter-stone.png. Browser-only, blue, close zoom. No phone validation or deployment.
- 2026-12-15 local art study. In art-src/lab node guide.cjs 44 and 57, upload each guide to ComfyUI, node tools/view44.mjs sun 1 744 and view57 equivalent, cutout.py --pixel 78, shade44/57.cjs, angles.cjs, angles-board.cjs. Reviewed bot1 390x844 Chrome at fixed zoom. Degrees describe guides only. Generated details vary. No client change.
- 2026-12-15 owner selected angle B for future buildings. Copied angle57.png to docs/visual-refs/building-angle-b.png, verified matching SHA256 and linked it in decisions.md and visual-language.md. No game changes.
- 2026-12-15 material study only. In art-src/lab ran node finish.cjs, node test-finish.cjs and node finish-board.cjs. Stone bands, teal dome, wood grain, gate hardware, steps and lower-right contact shadow. Verified matching opaque pixel mask and deterministic rerender hash. Inspected quarter-finish.png in bot1 Chrome 390x844. Walker overlaps left tower. Other colours and phone pending.
- 2026-12-15 implemented approved capital-b.png and capitalArt.ts, SeasonMapScene.ts plus patchNotes.ts. Blue base and cached dome variants, original flag and fallback. Client pnpm exec vitest run src/season src/updates --maxWorkers=2 --testTimeout=60000 passed 957/957. tsc --noEmit, targeted ESLint and pnpm build passed (chunk size warning). Playtester saw turquoise and red domes and opened both capital sheets at 390x844 without browser errors. Phone unverified.
- 2026-12-15 local studies only, art-src/lab: 57 degree guides via models.cjs, FLUX.2 klein seed 814 (house, watchtower, fort) and 815 (barracks, storehouse), tools/cutout.py --pixel 68 then node harmonize.cjs and node district.cjs. Reviewed small sprites and Chrome preview at 390x844. Preview injects level-one examples in existing slot positions, no state writes. Only capital integrated.
- 2026-12-15 owner requested chunkier pixels and brighter colours. Compared 32px redraw and 44px palette study. In ignored art-src/lab ran node fine.cjs, node mid-map.cjs and node brightness.cjs. Reviewed 390x844 local Chrome preview with temporary slot samples, unchanged capital. No new client changes or physical phone check.
- 2026-12-15 merged style study only. From art-src/lab ran node mix.cjs, node mix-map.cjs and node mix-compare.cjs. Five 40px candidates use the higher view with bright roof highlights, simplified doors and tower details. Compared 44/32/40px in 390x844 Chrome previews with sample slots. Capital unchanged. No deployment.
- 2026-12-15 integrated house, fort, watchtower, barracks and storehouse via seasonBuildings.ts, capitalArt.ts, map, panel, build and training cards, with a patch note. Client pnpm exec vitest run src/season src/ui/panel src/updates --maxWorkers=2 --testTimeout=60000 passed 968/968. Client tsc --noEmit, ESLint, Prettier and pnpm build passed (chunk size warning). Chrome 390x844 bot1 and bot2 saw coloured map buildings and picker, including storehouse after scroll. No orders placed. Physical phone pending.
- 2026-12-15 local study only. In ignored art-src/lab ran node resources.cjs and node resources-map.cjs. Six 40px site sprites, screenshots in resources/{board,compare,zoom}.png. Chrome bot1 390x844 at 1.15 and 1.65. Browser-only overrides adjusted capital spacing, badge size, placement and draw order. Gold still close to flag. New sprites static. Animation, other maps, touch and phone checks open. No resource code shipped.
- 2026-12-15 motion study only. From ignored art-src/lab ran node motion.cjs and node live-resources.cjs. Generated six 40px site sheets plus four matching tree variations (48 frames at 12 fps), exported board and map GIFs via ffmpeg. Bot1 Chrome 390x844 browser override showed advancing Phaser frames for all six sites and tree variants 1, 2 and 4. Tree 3 shown on board. No phone, reduced-motion or other-map check. No production integration.

### Review 2026-12-14: overall art feel and season-to-season retention (findings only, nothing approved)

Owner asked: he dislikes the art's "overall feel" and wants features that make friends want the next season. Reviewers: `art-director` (screenshots at 390×844, Edge headless, deploy `555f3d0`), `game-designer`, `cross-reviewer`. Main session confirmed the key screenshots and code facts.

- **Art, observed:** the approved Mamluk reference (12-12) was never applied: the capital is still the pack's European blue castle; smooth anti-aliased hex borders and gradient tints sit over hard-edged pixel sprites; sheets (stock, more, Diwan, region) are text-card lists covering 70–80% of the map; ~25 equal-weight map props; battle sides wear near-identical kits. Bug: the market button text is clipped at the bottom of the stock sheet (08-stock). Keep: Lalezar title, far-zoom map, resource bar and bottom nav, Mamluk unit sprites, battle HUD structure.
- **Art directions:** (1) commit to the Mamluk reference (large; needs new sprites beyond the pack); (2) unify on Tiny Swords cartoon with Mamluk accents (medium); (3) keep art, change layout (medium; does not fix identity). Art-director recommends 1 + layout ideas of 3. Cross-review: 1 conflicts with "Art source (2026-12-01)" (pack only; licence forbids AI training), so the owner must decide the art source; first proof should be smaller (capital sprite + pixel-edged owner tint on one region, phone comparison).
- **Retention, observed in code:** vassalage/rebellion/new capital exist only as score fields, error codes and config; capitals are raid-only (decisions.md, first loop), so GDD §11 comeback can never trigger; only 3 season titles (king, war, defence), Fox and Merchant missing; no room-history screen.
- **Retention ideas (hypothesis, needs real friends):** Book of Kings room history + Fox/Merchant titles; story-style shareable finale; push/vote to open the next season; cosmetic legacy (visual only); one pre-announced week-3 event (owner approval per event). Cross-review: grudge ledger is a shaming risk, keep betrayals as neutral story only; cut the wager, hold rotating themes.
- **Owner decided (2026-12-14, see decisions.md):** draw Mamluk sprites, starting with a capital slice; comeback = raid-only capitals + small "last stand" (numbers to design); history = neutral story, no betrayal counters; build retention now (Book of Kings, Fox/Merchant titles, story finale, next-season vote) without a group test first.
- **Owner decided (2026-12-15, see decisions.md):** stop drawing our own art; the capital slice is cancelled; stay with the Tiny Swords pack. Already-shipped drawn pieces stay unless the owner says otherwise.
- **Needs no decision:** fix the clipped market button; sheets should not cover the targeted region.
- Screenshots: scratchpad `art-review/` of this session (not durable).

### 2026-12-13 V5 duel experiment

- 2026-12-14 pre-push check. DUEL_MATRIX=all with pnpm --filter @mamalik/shared test src/duel passed 18/18, client test src/duel passed 3/3. pnpm --filter @mamalik/client build passed with a chunk size warning and no dist/duel.html. The dev-only entry runs locally. Server services/rooms.ts rejects settings changes on active seasons.

- 2026-12-14 placement trial. Chrome 360 observed a six-pixel off-center cavalry drag keep the original position. A longer drag showed a middle-bridge alignment guide and landed on the archer row. apps/client/src/duel/placement.ts preserves grab offset, ignores short drags and previews legal soft alignment without a mandatory grid. Replay compares first contact for the same squad, opponent and terrain. Observed river seed 42 cavalry vs cavalry initially, vs spears after moving behind the right flank.
- packages/shared/src/duel/sim.ts separates attack and movement RNG per squad and prefers a consistent passing side. DUEL_MATRIX=all rerun, 3,240 duels per version, 2,160 paired ±10 world-unit offsets bypassing UI. Outcome changes fell from 612 to 248, including 16 to 0 of 30 for the original left river nudge. Independent seeds 30–59 still flipped 277/2160. Horizontal reversal originally flipped 285/720 results (seeds 60–119, 3 blue cavalry starts, default red, four terrains). Using fixed defender orientation to resolve mirrored ties brought this to 0/720. Assumes symmetric maps and fixed defender presets. Revisit before live use. pnpm client duel tests 3/3, shared sim tests 14/14, four matrix runs, scoped ESLint, formatting and both typechecks passed.

- 2026-12-14 second iteration. Hesham reported the default loss changed to a win after arbitrary edits and deferred animation feedback. Chrome 360 verified terrain switching, forest drag cover, mountain rear archer preset and playback. Prototype uses passable groves and a rear-third deployment snapshot for the mountain bonus. Shared duel sim now searches for a detour on stalls. River middle bridge narrowed from 160 to 120. No luck change.
- Simulated against default red, seeds 0–99, blue cavalry default / center / right. River wins 44/29/41 vs previous 40/100/0. Both horses missed every strike in the old 30 default mirrors, now both engage in all 30. Still sensitive, moving blue 10 units left changed 16/30 winners. Mountain default blue wins 43/18/53, red rear archers 4/9/55. Forest 53/88/44 with 7 timeouts total. No general balance claim. PowerShell $env:DUEL_MATRIX='all' then pnpm --filter @mamalik/shared test src/duel passed 13/13 including 3,240 matrix duels. Both package typechecks, scoped ESLint and Prettier passed.

- Implemented apps/client/duel.html and src/duel, packages/shared/src/duel. Local 90v90, seven squads each, free drag, plain or three bridges, seeded simulated contacts, first target feedback, pause, speed and replay. One animated marker per squad. Prototype omits morale, abilities, synergies and server integration. Healers alone cannot win. Verified pnpm --filter @mamalik/shared test src/duel (4/4), shared and client typecheck, scoped ESLint and Prettier. Chrome 360/390/430 emulation, final healer explanation verified at 430. Physical phone and friends pending.

- First session, throwaway Phaser prototype. Can a player move one squad and predict a different first engagement on a river compared with open ground? Replay with the same seed and equal armies. Keep testing if a newcomer spots the change and voluntarily replans. Rework if the contact is hidden or tiny offsets dominate. Drop free placement if even clear contacts offer no actionable choice. Needs friends and phone testing.
- Observed in Chrome 390×844 touch emulation. Dragged blue cavalry to center, switched plain then river and replayed at 4× twice. Seed 42 showed blue 54 vs red 10 at 23 s both times. Simulated against one fixed opponent, seeds 0–99. Moving only cavalry to (300,640) vs (510,640) gave 100 vs 0 blue wins on river and 40 vs 13 on plain. Rework candidate, no general balance claim.

### 2026-12-13 Shared unit integration

- Renamed massMend in arena/narration.ts and GDD §8, adjusted cast wording only.
  pnpm --filter @mamalik/client test src/arena/arena.test.ts passed 15/15.

- gallery/actions.ts and unitArt.ts share seven roles and eight preview clips each. Soldiers and
  cart painters now include role-specific actions. Gallery links to /?gallery&moves&unit=archer etc.
  Season training, garrison, dock and map marker consumers, FormationScene and ArenaScene wired.
  Chrome touch saw the isolated map, formation and arena at 390, plus formation/arena at 360 and 430.
  Client tests src/gallery/actions.test.ts and src/season/seasonM3.test.ts passed 14/14 including
  56 clips checked against trimmed animation bounds and hidden enemy composition.
  Barracks exit now uses the trained role. pnpm --filter @mamalik/client test --maxWorkers=2
  --testTimeout=60000 passed 1331/1331 in 81 files. Client typecheck, scoped ESLint and build
  passed (large chunk warning). Recorded Phaser demo /?arena=balanced&combat=v4&v3army&visual=hybrid&march&seed=1
  through its result. Phone widths were Chrome emulation.

### 2026-12-13 Swordsman actions

- Gallery.tsx, MovesScene.ts, guard.ts and guardMotion.ts show idle, walk, run, charge, attack,
  block, hit and fall with the existing playback controls. Chrome touch 360×640, 390×844 and
  430×932 exercised the eight buttons. Reduced motion held at 360. Phaser canvas capture at 390
  ran through the final fall. Scoped ESLint, client typecheck and test --maxWorkers=2 --testTimeout=60000
  passed 1322/1322 including guardMotion.test.ts. No combat or formation changes.

### 2026-12-13 Swordsman study

- DEV gallery/guard.ts, atlas.ts and Gallery.tsx add a new 36-pose swordsman, retaining the first
  study for synchronized comparison. Checked Chrome touch 360×640, 390×844 and 430×932, colour,
  pair and pause, plus reduced motion at 360. Captured guard.mp4 from the 390 Phaser canvas.
  Client test --maxWorkers=2 --testTimeout=60000 passed 1312/1312. Client typecheck and scoped
  ESLint passed. No physical device check.

### 2026-12-13 Cavalry motions

- DEV gallery/MovesScene.ts, horseMotion.ts and soldiers.ts show idle, walk, trot, run, charge,
  strike, hit and fall. Gallery.tsx links from cavalry comparison. Includes sequence, speed,
  stepping and faction controls. Chrome touch emulation at 360×640, 390×844 and 430×932,
  reduced motion still at 360. Recorded all eight from Phaser at 390 in all-moves.mp4.
  Client typecheck, scoped ESLint and test --maxWorkers=2 --testTimeout=60000 passed 1312/1312,
  including horseMotion.test.ts bounds, gallop contact, suspension and recovery checks.

### 2026-12-13 Gallery rider

- Observed in gallery/Gallery.tsx, atlas.ts and soldiers.ts. Default sword back to 36 poses.
  Cavalry study adds diagonal trot, delayed rider motion, wrapped helmet, longer cape and horse trim.
  Mounted preview travels 34 vs 24 art px/s. Avoided the extra ellipse on pack infantry.
  Chrome touch at 360×640, 390×844 and 430×932 showed stable paused images. Reduced motion
  started paused at 360. Frame forward/back restored the pose with minor screenshot differences.
  Client typecheck, gallery ESLint and client test --maxWorkers=2 --testTimeout=60000 passed
  (1302 tests). Captured both variants from Phaser. No battle integration or gameplay changes.

### 2026-12-12 shared identity checkpoint

- Observed 2026-12-12. Gallery cart.ts, atlas.ts and Gallery.tsx add a rolling catapult, cloth
  animation and comparison against the existing static card. Chrome 360 and 390 showed both.
  Targeted client test src/gallery/soldiers.test.ts verified all 36 cart poses and stepping.

- Observed 2026-12-12. DEV main.tsx and apps/client/src/gallery/ render seven roles, four faction
  colours, comparison, speed, pause, stepping and three size previews. New sword and cavalry atlases
  use 36 poses each. Existing artwork supplies the other five roles, including a static catapult.
  Chrome touch emulation at 360×640, 390×844 and 430×932 DPR 2 held identical paused screenshots
  550 ms apart. Reduced motion at 360 held for 800 ms. Client typecheck and scoped ESLint passed.
  No combat or live scene edits. Frame return matched the stage, with small text raster differences.
  Final client test --maxWorkers=2 --testTimeout=60000 passed 1281/1281. Client build passed with
  the existing size warning and no Gallery chunk. Chrome 390 recorded march.mp4 and compare.mp4
  from the Phaser canvas. Median rAF interval 16.7 ms over 120 intervals, not device FPS.
  Art review led to new roster portraits and moving flowers away from labels. Playtester confirmed
  red livery, stepping and both comparisons at 360. Map preview assumes 1× zoom.

- Motion experiment in `diorama/motion.ts`, Diorama.tsx and pixel painters. Replaced integer world travel
  and four-step feet with continuous travel, eased turns and 12 gait phases. Wind has 16 phases and the
  lift moves in single pixel steps. `pnpm --filter @mamalik/client test src/diorama/motion.test.ts` passed
  both tests (20 s route sampled at 60 Hz, not device FPS). No changes to live map or combat.
  Final stride timing uses sampled path length. Chrome 390×844 DPR 2 rendered 12 distinct worker images,
  median requestAnimationFrame interval 16.7 ms over 119 intervals. Reduced-motion screenshots 650 ms apart
  matched. Client typecheck, scoped ESLint and `test --maxWorkers=2 --testTimeout=60000` passed 1277/1277.
- Observed duplicated art mappings in trainCard, FormationScene and ArenaScene. Proposal pending: compare
  the seven current role silhouettes and two animated samples over shared ground at real display sizes.

- Final pass moved palms off the road, enlarged the selection arc, separated worker arrivals and animated
  wheat and crane. Client `test --maxWorkers=2 --testTimeout=60000` passed 1275/1275 before final path
  and import refinements. Rechecked Chrome touch captures at all three widths, typecheck, scoped ESLint
  and client build. DEV guard on the import removed the unused Diorama chunk from dist. Existing Vite
  chunk-size warning remains. No real-device or live testing.

- Implemented DEV-only `apps/client/src/diorama/` and lazy entry in main.tsx. Chrome touch checks at
  360×640, 390×844 and 430×932 showed Arabic cards for palace, quarry, wheat and timber, retap and empty
  ground reset. Screenshots 800 ms apart were identical with reduced motion at 360, different at 390/430.
  `pnpm --filter @mamalik/client typecheck` passed after correcting the hull drawing and Scene override.
  No season state, combat screens or deployment touched.

- Owner approved the hybrid reference `visual-refs/mamluk-pixel.png` for both workstreams. Original generated
  concept retained for art direction. No combat or production scene changes.

- Confirmed one identity across workstreams. Verified with `rg 'ui/kit' apps/client/src/arena/ArenaScene.ts apps/client/src/formation/FormationScene.ts` that both import the shared kit. No scene edits or runtime tests.
  The combat observations below are for its owner only. Delivery to other worktrees remains open.

### 2026-12-12 visual and motion review (decision open)

- Observed in local Chrome with touch emulation via `pnpm playtest:start --players 6 --speed 1` and `pnpm --filter @mamalik/client playtest` (ports 3276/5276). At 360×640, 390×844 and 430×932 the close capital has two flags on its silhouette (SeasonMapScene uses a waving flag and arabBannerKey overlay). Far view at 430 has small symbols. At 390 marketCard has nested frames and similarly prominent sell/buy buttons. At 360 the empty garrison formation directs the player to barracks.
- Observed in `?arena&combat=v4&v3army&visual=hybrid&terrain=river&seed=7` at 390×844. A central banner masks the river engagement, and a horizontal line crosses narration (ArenaScene, ui/kit/patch). At 360×740 the separate V3 formation demo shows figures covering counts. Verify populated live formations separately.
- Proposal after art, combat, cross-review and direction. Compare the same camera with clearer spacing versus an original gateway and shared emblem through the journal. Preserve visibility and zoom rules. Test banner in location ribbon and protect counts. Physical phones, reduced motion, 2× and recognition with friends remain unverified. Entry, diplomacy and season end recommendations are source-based.

### 2026-12-06 continuous combat review (V4 approved by Hesham; implementation pending)

- Observed: `battle/sim.ts:790` permits one action per squad per round; `arena/ArenaScene.ts:1793,1892` waits for all movement before strikes and imposes a minimum 1550ms round; `arena/timeline.ts` snapshots by round.
- Game-director, combat-designer, art-director and cross-reviewer recommend isolated V4: deterministic integer ticks, independent movement/attack/cast clocks, timestamped motion and impacts, hidden navigation grid, continuous interpolation. Keep V3 and historical replay intact; no live input or individual-soldier physics. Replay-only changes cannot fix action semantics.
- Gates: deterministic path reservations, simultaneous impact snapshots, explicit projectile/death policy, time-based charge/brace/suppression/rout/cavalry/reserves. Compare plain 3v3/4v4 V3/V4 before larger armies/terrain/forts; verify troop accounting, seeded determinism, mirrored balance, casualty and win-rate targets, 360-430px and physical-phone/friend playtest. Fun remains a hypothesis. At review time no implementation or deployment performed. Owner subsequently approved implementation and rollout to the running season on 2026-12-06, subject to validation.


### 2026-12-06 resource economy review (initial proposal, approved for implementation; tuned results above)

- Observed from `shared/src/config/economy.ts`, `training.ts`, `mapgen.ts` and server `build.ts`: initial capital gross rates F/W/S/I/G = 24/16/5/0/14 per game hour; all ten initial sites at L1 = 54/24/10/5/14. All 30 site-level costs use wood and stone, none gold; only 2 of 11 slot-level costs use gold. A 20-spearman batch costs F600/W600/I100/G0 and upkeep F20/G5 per hour. Gold cap floor 800 fills from 200 in ~42.9 game hours without spending. This supports the owner's surplus-gold observation, not a measurement of live stockpiles.
- Cross-reviewed historical evidence: Dec 2 gold output 4→14 and regular wages .5→.25 addressed recurrent gold depletion; wood/stone output cuts and 2.6 site-cost growth increased material pressure. Do not revert wages/output blindly. `administration()` has no production server caller; verify approved v2 applicability separately before adding recurring costs.
- Candidate A (hypothesis): leave L1 economic sites, production and upkeep unchanged; for site L2+ transfer ~20% of wood/stone cost into equal gold (round each transferred component to 5). Transfer ~20% material cost into gold for selected slot levels (e.g. barracks L1 W120/S80 → W95/S65/G40, fort L1 W100/S150 → W80/S120/G50). Spearman W30→20/G0→10, archer W40→30/G0→10 per soldier; leave other unit costs unchanged. Avoid mixing growth-rate and income changes into the first experiment.
- Original validation plan: compare baseline/candidate in isolated 21-day 6/12-player seed 1–3 bot runs, check refused actions by resource, cap waste, early build affordability, L4–5 caps, troop composition, starvation/desertion and comeback; include active V3 units and 2 visits/day, since existing bots are not a human/Combat V3 validation. Keep historical queued paid costs/refunds; prefer new-season opt-in and do not change live rates mid-season without safe retune. At review time no economy code or live data changed.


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

**Finding 1 deep-dive (all five reviewers, same day; awaiting the director's decision).** Proposal: non-aggression
pact + public 72h oathbreaker mark (GDD §10).

- Observed: the pact rules already exist in `shared` (`config/politics.ts`: fee 20, ×2 for oathbreakers, 72h mark,
  12h notice, 24h offers, `pactHours` max 168h, `keptPactGoldReward: 5`; `pactFee()`). There is no `treaties` table
  in the v2 schema. The v1 `services/treaties.ts` (498 lines) was deleted in f2c3f79. Write the service fresh and
  use the old file only as a reference.
- Observed: the decided 21:00 clash, 18:00 cutoff and one road per day are not in code yet (`march.ts` still uses
  arrival time). Pact timing depends on them, so build the clash first.
- Observed (390 px): the ☰ menu opens, but each tap opens the row next to the one tapped. The header says day 2
  while the journal says day 3. The 3h warning shows the attacker's name and approximate size, but not unit types.
- Simulated (scratch rerun, not exactly repeatable): fights stay between road neighbours. Each attacker hits 1–3
  victims. In 6p, 7 of 15 kingdom pairs ever fought, and the top 4 pairs made up 89% of fights.
- Agreed timing rules: (a) no pact while either side has a march toward the other, checked at sign and at send;
  (b) the first betrayal march ends the pact, the counter-march is legal, only one mark; (c) recall keeps the mark.
  No combat modifier for betrayal. Remove `keptPactGoldReward`.
- Smallest step: GDD §10 as written, plus a journal line and "X غدر بيك" in the warning banner. No cap, no bounty,
  no new components. Defensive alliance waits for findings #2 and #4.
- Open for the director: bounty ×1.5 on the oathbreaker vs double fee; a cap of 2 pacts; marked players can only
  accept; the oathbreaker badge and far-zoom politics line (new components); a "season" duration vs the 168h
  max; alliance cap (GDD 3 vs config 2 for small rooms).

**Whole-game review (all five reviewers, same day; awaiting the director).** Sims: 400 seeds per case; bot season
seed 11 (6p); real client at 390 px. Scratch evidence was not kept in the repo.

- **Bugs (no design review needed):**
  - Blocker: a defence formation can't be saved while the region has home guard. GET returns the guard as a
    reserve `{levy}` (`services/formations.ts:194`), and the save is rejected with 409.
  - Blocker: seasons never end. Nothing sets `status='ended'`: no final ranking, no titles. The season report also
    uses its own score formula.
  - Overlays freeze after a replay: the toast and ☰ stop responding until a reload.
  - The day number differs between header, journal and admin.
  - An HTML button in `replay/LiveBattle.tsx`.
  - The canvas doesn't refit on resize.
  - The client polls `/dev/clock` once a second.
  - GDD §4 (capital gets 8 squads) contradicts §8 and the code (6 at fort 1).
- **Engineering spike:** about 10 `new Phaser.Game` sites and 4 stacked canvases on the map. Black screens: map
  5–20 s, formation 14 s, replay 20 s plus 30 s of prep. This may also explain the ☰ taps. Profile it, then
  merge to one game per screen, and add a loader regardless.
- **Combat (simulated):**
  - The defender gets 6 board squads at fort 0–1, the attacker 8, so equal troops give the attacker 73–91%.
  - "Hold" wins by timeout (83% when equal), but loses 69% at −5% troops.
  - Lanes don't matter: targeting is nearest enemy.
  - Terrain only moves even fights. A level-2 wall stops attacks up to about +30% and falls at +50%.
  - The leader of a +15% fight is set after 7% of rounds.
  - The result card has no "why", though the log has all the data.
  - Healer too strong: with vs without, 90%.
  - "Focus" orders beat an equal army 83%.
- **Design (observed/simulated):**
  - Comeback is not wired: CATCH_UP, LEADER_BOUNTY, absence shield, post-loot protection.
  - Score is +5 per win, so raiding pays.
  - Bandit strength is hidden, so attacks on bandits are blind.
  - Arc: no fights on days 1–4 and the map is full around day 15. This is likely bot pacing.
  - Dead v1 config (siege, WAR_CARD, DAMAGE, REPAIR, PLUNDER, BANDIT_LOOT, ADMIN, BLACKSMITH, lateGame phases).
    Keep `config/politics.ts`.
- **UI (observed):**
  - The 4 round map buttons have no labels. The crossed swords look like "close" and open the training arena.
    `TabBar.tsx` is unused in season mode.
  - The map is a wall of identical star chips.
  - The bandit card says "روح للثكنة" instead of "هاجم", and its site rows take half the screen.
  - No sound on the map. Text 10–11 px in places.
- **Before a friends test:** all bugs above; the load fix; the daily clash and absence shield; bandit strength;
  labelled navigation; a season end that has been tested.
- **Open for the director:**
  - the 18:00 cutoff vs "orders today, fight tomorrow";
  - 6–8 vs 8 defender squads, and the capital's count;
  - timeout rule and hold vs focus;
  - bandit strength without scouting;
  - 14 vs 21 days;
  - removing +5 per win;
  - leader bounty vs post-loot protection, and "last 3 build faster";
  - new components: bottom bar, bandit camp marker, pinned sheet footer, squad silhouettes.

**Combat and Auto Chess deep review (2026-12-04; all five reviewers, awaiting director approval).**

- Simulated: 150 seeds per terrain/scenario, equal standard armies attacker wins 41–53%; +10% wins 97–99%, +15% 95–99%, +30% 100%. Independent playtester ran 9,600 sims (300 per scenario/terrain): +15% with ranged front/melee back wins only 0–2.3%; equal army moving ranged/healer one cell back wins 10.7–27.7%. Position matters, but viable choices may be too narrow. Equal fights cost attackers ~90–93% troop deaths; investigate lethality. In +15% scenarios winner already leads troop count after 3 rounds ~98%.
- Simulated P0: 120 identical swordsmen per side: 2x60 beats 8x15 in 100% of 200 seeds per tested placement/direction, even rear corners; cross-review reproduced 100/100, reverse 0/100 and mirror 53/100. Compare bounded squad sizes versus diminishing frontline participation separately; preserve all soldiers and reserve participation.
- Simulated: equal armies against 6/7/8 deployed defender squads: 92/57/45% attacker wins; defender hold reduces attacker wins to 16%; advance matches auto, attacker focus archers wins 67%. Test slot parity, timeout and orders independently; preserve fort value. Revisit numeric 90% rule separately from plan quality, without arbitrary luck.
- Observed in code: limited tactical feedback; movement targets nearest foe; focus only changes in-range choice. Formation at 360x640 can have 22px sprites, 6px tray gaps and sub-44px reserves. Arena has striped grass, repeated four faction colours, crowded squads, generic kill narration, result lacks explanation. Prior recorded mobile observations include long load and overlay/tap issues.
- Proposed identity (hypothesis): centre breakthrough, flank pressure, defensive anchor, terrain ambush, emerging from placement and interactions rather than percentage buffs. Prototype movement changes only after squad model fix. Choose per-squad orders OR one army doctrine if needed; auto stays viable.
- Proposed experience: briefing with permitted intel and stakes; war-table formation with range, roles, terrain, templates and same-opponent training A/B (already same-seed; multiple seeds needed for general claims); Tiny Swords world terrain, actual flags/colours, readable effects; 20–45s replay target with skip and key moments; field report with trace-backed facts and losses; journal stories (separate from score changes).
- Existing decisions required: 21:00 clash, 18:00 cutoff, warning main type + approximate size (tower lvl2 exact), hidden final formations and absence shield before friends test. Check home guard refresh in sequential battles; one pool per clash is not approved.
- Cross-review: keep stacking fix, briefing, replay/report and journal stories; isolate balance changes and preserve server authority, hidden info, offline parity, Tiny Swords and mobile gate. New visual components (tactical glyphs, squad markers/health strips, timeline, field report) need director approval.
- Proposed sequence: fix formation blockers/load; combat simulation prototypes and benchmark compositions, terrain, both sides, viable plans, casualty costs; formation/replay/result UX; optional deeper tactics only if needed. Needs real friends: blind rematches, explain losses, voluntarily revise tactics, discuss/share stories; sims cannot prove fun. Implementation awaits approval.

**Combat V2 kickoff (2026-12-04; director approved direction).** Experimental balance work only; no rules selected yet.

- Branch creation for combat-v2-foundation failed because .git refs are read-only in this session; existing v2-balance checkout code remains untouched.
- Scratch simulation prototype (8 variants + baseline, 150 common seeds each across six plain-terrain cases = 8,100 runs). Hard frontage damage cap of 20 active soldiers per squad reduced 2x60 vs 8x15 attacker wins from 100% to 28%, reverse from 0% to 65%; soft frontage at 15 with excess soldiers contributing 20% reduced to 31% and 68%. Mirror remains 50%. However 4x30 vs 8x15 still wins 89% / 77%, and +10% standard army still wins 97% / 96%, respectively. Cap-only is insufficient; investigate squad-count scaling and attrition next, and extend to mixed compositions and terrain. No deployment/config/production code changed; these are hypothesis tests, not final rules.
- Fresh visual gate from the review was blocked: isolated API and Vite started, but Edge browser crashed, Chrome local networking denied and CUA approval timed out. No fresh screenshots; prior UI findings remain historical.

- Follow-up experiment: 8,400 runs (6 variants, 7 plain-terrain matchups, 200 seeds each), capped initial squad strength times remaining fraction raised to 0.35/0.6/0.85. Cap 15 reverses the concentration exploit (2x60 always loses, 4x30 wins only 1–4%); cap 20 makes 4x30 vs 8x15 more competitive (62–68%) but 2x60 still always loses and +10% mixed army still wins 97–99%. Do not adopt these formulas: they replace one dominant strategy with another. Next compare actual squad normalization and reserve participation, rather than stacking more damage modifiers. Branch creation and managed-worktree tool both failed; no production code edits.

**Combat V2 foundation (2026-12-04; user explicitly authorized working on v2-balance without commit/merge).**

- Implemented a versioned experimental simulator in shared/battle/normalize.ts: canonical chunks per troop type (candidate 15), retain preferred positions, fill board up to 8, overflow/explicit reserves retained, preserve fort pieces. Production server battle rules remain unchanged. Dev-only replay flag ?arena=balanced&combat=v2&terrain=plain&seed=1 uses the experimental simulator; omit combat=v2 for baseline. Existing art only; visual verification still open.
- Simulated 14,400 runs (3 squad sizes x 4 terrains x 6 matchups x 200 seeds). Size 15: equal swords 2x60 vs 8x15 normalized attacker win 47% plain/forest, 1% river/mountain; reverse 47% plain/forest, 1–2% rough. +10% mixed army still wins 98–99% across terrain; equal mixed army casualties ~92% of attackers. Normalization resolves size-stack exploit in these scenarios, but pathing/timeout and attrition remain blockers for adoption. This is not an approved final rule.
- Fixed editable region formations leaking free home guard: view and template unlink now use base formation, guard shown separately, battle still receives guard. Regression test verifies unchanged save succeeds with small garrison and guard still participates. No database changes.
- Tests include deterministic experimental replay for all five dummies, conservation of 480 soldiers including reserves, invalid cell rejection, and stack exploit regression. All workspace typechecks passed, touched-code lint passed, and the complete test suite passed (95 files, 1,627 tests); mobile visuals not verified. Next: isolate attrition/timeout, then combat movement and actual UX changes.

**Combat V2 diagnostic and UX checkpoint (2026-12-04; AI director, combat/art/playtest/cross reviewers).**

- Simulated: reproducible 24,000-run expanded matrix in `packages/shared/src/battle/foundation.test.ts`;
  no tested alternative is ready for adoption. Independent retreat sweep (13,600 runs) and cross-review
  reject guaranteed early rout and attack floor as final designs. Weighted target reachability remains
  experimental; results and limitations in Current handoff.
- Implemented and tested: neutral tied-round narration, factual terminal reason/event on the existing
  replay result paper, reserve slots reflowed to at least 44 px at target widths (layout tests, not device).
  No new components, art, GDD changes or production combat rules. Browser local navigation denied.
- Director recommendation (awaiting owner): modest troop superiority should be contestable by formation;
  exact revised balance gates require approval. Keep terrain/fort value and meaningful larger armies;
  real friends must explain a loss and choose a different plan without coaching before claiming fun.

**Option B checkpoint (2026-12-04; owner approved tactical advantage).** Updated GDD §8 and decisions; ran
86,400 reserve and 16,000 targeting diagnostic simulations plus 14,400 independent allocation/morale runs.
None meet the new numerical balance target without adverse effects. Direct blocked reserve entry regression
passes opt-in retry. 98 files / 1,636 tests, typechecks and touched-code lint passed. No new production rule,
assets or visual changes; mobile validation and daily clash remain open. See Current handoff for exact next work.

**Autonomous continuation / daily clash checkpoint (2026-12-04).** Owner approved autonomous work and
one surviving free guard pool per region per clash; both instruction files and decisions updated, GDD §7
updated for guard behavior. Shared clock, staged server/journal transaction, warning intel, adjacency,
end-of-season cutoff, fail-closed protection, fresh-season opt-in, and guard-only/mixed guard regressions
implemented. 99 files / 1,649 tests passed; 6-bot 21-day playtest: 60 battles, 21 journals, zero violations.
Still staged: real Postgres concurrency, missed event recovery, ownership-change and accelerated server
tests, and real mobile UI. The combat specialist found no viable scalar tuning; objective-aware prototype
is experiment only. No deployment, migration, default activation, commit or merge.

**Independent Codex review of Claude's Combat V2 (2026-12-05; findings, not approvals).**

- Director/cross-review verdict: foundation-first trajectory is sound; do not activate a candidate yet.
  Wall-cohesion ablation isolates a real cause; river majority claim in handoff needs qualification
  (58% M2 wallStart 0, 67% M1+M2; mountain remains below 50%). +15% and survival gates still miss
  targets. Experimental report tests do not enforce balance acceptance.
- Observed correctness gaps: sim.ts passable/freeCellNear allow non-archers to move or enter from
  reserve onto towers; normalize.ts loses squad orders and ignores fort cell legality;
  formation/draft.ts movePiece can swap a wall onto an occupied tower. Add legality and conservation regressions.
- Integration gates: simVersion remains 3 despite wall-rule/golden changes. march.ts guard survivor inference
  depends on appended squad order and hit/heal events; normalization reorders squads and M2 pursuit lives
  only in summary. Preserve guard provenance and pursuit accounting before integrating either candidate.
  Arena timeline ignores cohesion/break events; require frame/summary equality. Calibration and ablation
  depend on shared chosenCohesion state; use explicit reproducible config.
- Art review (code-observed): no new assets, visual-language, FormationScene, terrain or figure-motion changes.
  Result evidence and reserve layout help but are not a graphical overhaul; 4px reserve gaps fall short of
  8px touch-spacing guidance. Real-phone Arabic, rendering and touch validation remain open.
- Recommendation (not approved): parallel bounded DEV visual slice using existing approved Phaser/Tiny Swords
  components and stable logs: same-seed before/after plain and walled/river fights, readable wall manning,
  movement, hits, retreat and loss causality. Verify 360/390/430px and show actual visual comparison;
  seek approval for new components or experimental rules. Friends must explain losses and choose a tactical
  adjustment. No implementation, deployment, fresh tests or live UI validation by this review.

**Parallel visual track milestone (2026-12-05; Codex, owner authorized).** Read-only director/art/cross
review plus implementation agents delivered DEV-only visual=v2 presentation: terrain texture and wall
depth, log-driven impact cues, three-figure spacing and coherent movement. No changes to combat logic,
assets or visual design source. 79 arena tests, client typecheck and touched lint passed; real mobile
validation remains pending. See Current handoff for preview and remaining checks.

**Parallel visual continuation (2026-12-05; Codex).** DEV-only actual grass tile, deterministic scenery,
layered fort art and logged damage state, active troop count, and wall-hit projectile cues implemented.
84 arena tests, client typecheck, lint and production build passed. Browser connection timed out;
no screenshots or real-device validation. No game rules or shared/server edits.

**Offline visual preview checkpoint (2026-12-05; Codex).** Real Phaser scene compiled into ignored
self-contained local HTML; Chrome visibly rendered live combat, final result and replay restart.
Localhost remains inaccessible; no deployment or device-validation claim.

**Visual overhaul concept review (2026-12-05; proposals, not approvals).** Owner rejected the prior
visual polish as too similar to the old arena. Art director proposed three distinct compositions:
(1) living campaign diorama with terrain relief and a wide readable field; (2) cinematic battle film
with event-driven close framing of actual combat; (3) physical commander war table with tactical
clarity and factual evidence. Generated comparison concept board, not in-game art or a working UI.
Director recommends 1 as foundation plus selective 2 camera moments, retaining Tiny Swords, Arabic
wood/paper UI and authoritative logs. Owner choice pending before any new visual-language components,
camera redesign or art implementation. No game code or rules changed in this concept review.

**Comprehensive Visual/UX Simplicity, Season-2 Map Building Overhaul & TFT-Referenced Combat Review (2026-12-05; proposals, awaiting owner approval).**

- **Evidence collected (observed & simulated; zero tracked code/rule files changed):**
  - _Observed mobile screenshots (`.playtest/review/01`–`19` at 360×640, 390×844, 430×812; Playwright Edge/Chrome with SwiftShader, `--combat-v2`):_ Phaser Arabic text rendered in headless Chromium; physical real-phone check still open. Initial map load took `~8.7 s`; `.map-note-host` (`مرسوم اليوم` + `ابدأ من العاصمة`) covered `222 px` height at top-left (`02`, `03`).
  - _Simulated combat drama probe (`combat_drama_probe.ts`, 100 seeds/scenario on `BATTLE_SIM_V2`):_ `breakEnd=100%` everywhere, `attSurv` SD `±3.2%–7.0%`, mirror mixed `attWin 44% / comebackMenR3 29% / medRounds 8 / 38.9%±5.5%`, counter spear+archer vs sword-heavy `100% / 0% comeback / medRounds 5`, `+10%` mixed `86% / 18%`, `+15%` mixed `93% / 12%`, wing flank `59% / 44%`, `+50%` catapult vs fort2 mountain `15% / medRounds 10 / ±3.2%`, plain `98% / medRounds 7`.
- **P0 Season-2 In-Region Building & Ring-Menu Overlap (`02`, `03`, `08`, `09`, `11` — observed):**
  - Owned regions pack castle, 4–5 sites + ★ pills (`SITE_STEP=52`), `١` level discs, army cluster + `0` shield (`BANNER_SPOTS`), pulsing slot hammers (`SLOT_STEP=38`, `~43.7 px` apart at `1.15×`), and nameplate (`dy=46`) into `~130×110 px`. Ring menu (`RING_R=96`, `120°`, `~110 px` chips) collides across options, overlaps adjacent sites/flags (`08`), and detaches clamped `cx` from `ringMark`; off-center taps (`bestD=26 px`) open the Region Card (`11`), which covers 70% of the screen while instructing `"دوس على المبنى على الخريطة"`.
  - _Three 180° redesign options:_ **Option A (Director default)** — Region Spotlight (`1.45×` zoom, dim neighbours, `>=56 px` pedestals) + fixed Bottom Thumb Tray (`210 px`, 3 cards at 360 px; retires Ring & resting `buildMarker`); **Option B** — Clean map + 45%-height Region Inspector Sheet (2-col tappable Site/Slot cards); **Option C (Cross-review alternative)** — Icon-only World Ring (`160°`, merge >2 empty slots) + 1 shared preview pill below.
- **P1 UI Simplicity, Visual Soul & Arena Bugs (observed + proposals):**
  - _Approved-scope fixes/soul:_ Kill boot popups / collapse decree into `48 px` pill; shrink right rail 5 → 3 seals (`zoom`, `home`, `menu`); remove red `هجوم` from own-region card; add far-zoom drama layers (24h smoke, 18:00–21:00 war arcs, broken-crown oathbreaker badge); boost castle/house scale (`0.36`/`0.28`), add contact shadows, far-coast foam/wash, 90 ms build squash+dust; fix `?formation=defence` header/presets bug (`15`), collapse empty `احتياط` (`14`), add enemy half clouds (`14`), fix clipped top arena counts (`17`, `troopCounts` vs `cohesionBars` crowding), squad badge anchors (`16`, `17`), `"المخاضة"` backing (`17`), 360 px edge crowding (`18`), modal/footer overlap (`19`), and factual break/focus bullets in Why Card (`19`).
  - _Cross-review rejected/deferred:_ Drop dropping ★ richness pills & level digits; drop merging wood+stone into `"مواد بناء"`, 20 starter levy, and open bandit strength until after real-friends test; drop TFT 3-action charged abilities, 3-pip bars, 3 spatial synergies, and `casualtyK: 1.1` retune before the first friends playtest (`decisions.md` L576/L600; current V2 already hits ~39% survivor / 8 rounds). Note `ArenaScene.ts` L2156 already draws Cohesion bar for `simVersion >= 5`.
- **5 Open Disagreements Awaiting Hesham's Decision:**
  1. Map Build UI: **Option A** (Spotlight + Bottom Tray — Director default) vs **Option B** (45% Sheet) vs **Option C** (Icon-Only Ring + 1 Pill).
  2. Formation Orders: **Neither for Milestone 1** (auto + pre-filled 3×5 + presets — Director default) vs 1 Army Doctrine toggle (`game-designer`) vs Per-Squad `Hold`/`Focus` (`combat-designer`).
  3. Economy & Onboarding Scope: **Keep 5 resources + empty royal army + scout-gated bandits** for friends test (Director default) vs cut to 3 resources + 20 levy + open bandit strength.
  4. Combat V2 Timing: **Freeze `BATTLE_SIM_V2` for first friends test** (Director default) vs pause to prototype TFT charged abilities / flanking / `×1.3` counters first.
  5. Watchtower Lv2: **Enable `WATCHTOWER_ACTIVE = true` with Lv2 cost/time** in Milestone 1 (`GDD.md` §9 L215 — Director default) vs keep disabled.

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
    in via `supabase/apply-live-catchup.sql`. Checked 2026-12-04: up to date through `20261204150000_season_end` (free_armies + season_end applied via the connector).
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
- 2026-12-02 `v2-ux-batch1` (season map UX): push row in the menu + one-time prompt after the first build + "off" marker on the bell + lobby card; away card after ≥1 h (builds, training, armies back, battles with replay, full storehouse, gold/desertion, new journal; closing marks the inbox cards seen); day chip uses the season's real length and speed, plus "المركز R" (`rank` in the map payload, same `JOURNAL_SCORE`); attacks start with ~60% of the garrison and warn/confirm before emptying a region; own-region card has a pinned [بناء] [تدريب] [هجوم] bar. Checked in the playtest at 360×640, 390×812, 430×812 (map chip, card bar, menu, push sheet, away card). Not seen in the browser: the empty-region attack warning (no troops in the seed). Phaser Arabic text: check on a real phone.
- 2026-12-02 `v2-battle-batch2` (battle readability, client only, sim/log/goldens untouched): "ليه كسبت/خسرت" card after a replay (≤3 bullets from the log: top damage, counters, fort/ground, turning point + per-round strength strip), opened from the result card or the inbox "ليه؟" pill; "جرّب تاني في ساحة التدريب" only for training battles (TrainingCommand takes dummies only). Key moments (first blood, counter kill, breach, healer down, rout cascade, last squad, comeback): banner + 0.3 s hit-stop + zoom punch, shake on heavy hits/crits, fast-forward movement-only rounds, dwell on kills/breaks, all off under reduced motion. Formation editor: one-line forecast (known garrison / approx warning / "مش معروف"; defence uses the soonest warning) + 3 attack presets إسفين/سور/كمّاشة via `expandTemplate`. Arena dressing by map TerrainId, seeded from the log. Checked at 360×640, 390×844, 430×812 (dev demos `?arena=…&map=…&why`, `?formation=attack&enemy=known|approx`). Not seen in the browser: the season map's inbox pill (map needs WebGL). March targets' garrison is usually unknown, so the forecast often says "مش معروف". Phaser Arabic text: check on a real phone.
- 2026-12-02 `v2-politics-batch4`: absence shields, border scouts and formation forecasts, non-aggression pacts and betrayal, and daily decrees. Checked the menu, shield and decree sheets in Chromium at 360×640, 390×812 and 430×812, and the active shield, scout report and pact acceptance at 390×812. Phaser Arabic still needs a real-phone check.
- 2026-12-04 v2.1 (`claude/v2-armies`, after the first season's feedback "everyone was lost"): free armies (up to 3,
  move with a tap, split/merge, training joins the army, pooled defence), building on the map (ring menu, build
  markers, cost pips, level look, work dock), army banners and "جيوشي", season end (closes at `ends_at`, final
  standings and titles, owner opens the next season), and a clearer lobby length line. Arabic Phaser text still
  needs a real-phone check. See `docs/decisions.md` 2026-12-04.
- 2026-12-06 Zero-Cost ($0) Visual, Shader & Animation Upgrades (`apps/client` only): `FilterPaletteSwap` GPU baking + 12-kingdom emblems (`paletteSwapFilter.ts`, `emblemArt.ts`), `FilterWaterRipple`/`FilterWindSway` (`waveShaders.ts`), 5-frame cavalry & upgraded catapult (`cavalryArt.ts`, `catapultArt.ts`), tactical combat juice + particles + Cairo-time `ArenaAtmosphere`/`MapAtmosphere` (world camera only, `this.ui` unfiltered), all 5 `tilesetTexture` terrains + procedural Arabian diorama props (`arabicDioramaArt.ts`), and `prefers-reduced-motion` gating. Verified via `pnpm -r typecheck`, ESLint (`0`), `pnpm format:check`, `71/71` client test files (`1,222` tests), Vite build (`362` modules), GPU/CPU palette parity (`0` mismatched / `32,939` px), and Playwright Chromium WebGL (`360×640`, `390×844`, `430×812`) across Arena, Formation, and isolated World Map with `0` console/page/shader errors. Real-phone Arabic RTL & touch feel check remains open.

### 2026-12-25 · Season monster «أم العقارب» (Claude; released into the trial season on the owner's word)

Hesham's idea: a monster with a large shared health pool stays one day, kingdoms send waves of real armies, more damage earns
more resources, and if it survives, everyone loses half of their occupied lands. Everything below is Claude's proposal around that.

- **When and where (7-day season):** 21:00 on day 3 to 21:00 on day 4, on the closed castle; news 12 hours before.
- **Waves:** at most 6 per kingdom, up to 100 soldiers, half an hour's march for everyone. Half of the fallen return.
- **Fight:** claw sweep, tail strike on the most crowded squad (then the tail sticks and the belly is open), burrow, brood; three
  phases of shared health; at each new phase it resists the soldier type that hurt it most. Needs a new battle mode and one new cue.
- **Reward:** resources by each wave's damage, the same scale for every kingdom size; a kill bonus; titles for total damage and best wave.
- **Penalty:** half of the lands outside the capital, rounded down, a quarter if 25% health or less is left. They turn neutral, and
  kingdoms that never attacked wait 6 hours before taking any of them.
- **Hypothesis:** 11 kingdoms, health of 55% of all possible average waves. A turnout model with assumed plan values (not the battle
  simulator) gave a win in 36% of cases at 75% turnout with 4 waves each, 96% at 85% with 5, about 0% at 50% with 3.
- **Main risk:** a kingdom with only a capital has nothing to lose if the monster survives. No battle has been simulated.
- **Concept art (Codex, not approved):** `../Mamalik-Beast/boss_battle.png` and `boss_sheet.png`. The shared counter and news card
  could be reused from `feat/ghost-ship`. Not for the running trial season.

**Trial page, now a live fight (owner, 2026-12-25: "ابني المرحلة الأولى").** Branch `feat/beast-trial`, worktree `../Al-Mamalik-beast`,
from 23eb61f, uncommitted. Launch entry `beast-trial`, then `http://localhost:5299/?beast=1`; development builds only. No server,
database, season rule or patch note. Phases 2 and 3 and their art are not built, as asked.

- **Owner's steering the same day:** (1) never hand players the winning plan; they find it. (2) Choosing a time in seconds was rejected as
  too systematic. (3) Real time instead: lead the squads during the fight, with a limited number of tries. (4) A better looking battle interface
  (buttons, frames), leaving soldiers and arena alone.
- **Play:** pick 4 of 7 squads (25 men each), 90 seconds. Drag a squad to a place or onto her; one skill per squad with a cooldown. Each blow
  except the call of her young is shown at least 2 seconds ahead by her body and the ground, never in words. Her health carries over
  between 3 tries; leaving early uses a try.
- **Pointed skills (owner, 2026-12-25):** Shoela's fire and Balsam's cure are swiped from their button to the place or the squad (or tap the
  button, then the place); a finger brought back to the button lets go. Fire used to fall on the nearest young or 70 ahead, and the cure went
  to everyone near. The cure now goes to one squad. Power, reach and cooldown are unchanged; simulated damage of the healing team moved by
  0 to 2k a try. Seen with real touches at 390x844 and 360x640.
- **Fire on her, pointed charge and arrows (owner, 2026-12-25; no crack for Haddam):** fire now burns her too (`fire.her` 30 a tick, less through
  the closed shell). The charge is swiped: at a side of her it goes round to that side, elsewhere it rides to the place, and it tramples young
  on the way (`charge.trample` 80). The volley is swiped to a place, lands 0.8 s later, once, on her or the young (`rain`). Simulated
  damage a try (16 fights, before to after): fire team slow 5.9k to 7.3k, good 10.4k to 13.2k, quick 31.5k to 37.6k; shooters 3.6k to 6.6k, 9.6k to
  13.1k, 13.8k to 16.1k; the other teams about the same. The stand-in players do not aim, so aimed play is not simulated.
- **Announcement and lesson (owner, 2026-12-25; built on the trial page only).** Owner's outline: a sandstorm at the castle with Sanad
  and a camera flight; 3 hours later, for example at 22:00, she appears and Sanad explains; one attack every 3 hours; a lesson before a
  player's first fight; hard but well beatable when 60% of the players attack. `?beast=1` now runs storm, a button in place of the 3 hours,
  her arrival, Sanad's account, the lesson, then the fight. The lesson teaches moving, attacking, a tapped skill, a swiped skill and
  leaving marked ground; nobody falls, it can be skipped, and it names no way to beat her. The map is a copy of a local season.
- **Event numbers.** Owner, 2026-12-25, after seeing 3 hours and 30,000: one attack every 2 hours, more health, always in proportion to the
  number of players, a challenge that can be lost but is not impossible; losing half of the taken lands is wanted, to renew the game.
  Proposed from that, not yet approved: 24 hours and 50,000 per player (`BEAST.event`, `beastHealth`; 500,000 for 10). Turnout model
  (`playBeast` damage, 10 players, 8 waking windows, guessed skill mixes), wins at 40/50/60/70% turnout: ordinary group 23/57/81/95%, new
  group 1/4/19/45%, skilled group 87/99/100/100%. Ordinary group at 60%: 70% with 4 players, 92% with 20. How good the group is matters
  more than its size, and is not known yet.
- **Server part, local seasons only (owner, 2026-12-25: "ابدأ ومعاه الاقتراحين", shared health, two hours and the loss, counting active
  players and health that learns from the group).** Same branch, uncommitted, not on any live database. A season gets the event only from
  `playtest:start --landmarks --beast <minutes>` (storm after that many minutes, she comes 3 h later; use `--speed 1` and skip with `/dev/clock`).
  - **Behaviour:** health is set once, 50,000 for each player seen in the 24 h before she comes. The server gives the seed, the client sends
    only its orders, the server replays them and takes the damage off. A fight cut by a closed game or a lost connection is sent on
    return. Slain: resources by damage share. Survived: half of the taken lands go to bandits, soldiers walk home, nobody dies.
  - **Claude's numbers, not approved:** reward base and its x0.5 to x2 range, half rounded down, furthest lands first, 3 minutes' grace for a last
    fight, learning steps (x0.6 to x1.5 a time, x0.4 to x3 in all), at least 2 players counted.
  - **Observed** (local seasons, headless Edge, touch, 390x844 and 360x640): storm, arrival, account, sheet, a full fight and its damage on the
    server, the two-hour wait, closing and losing the connection mid-fight, back, tapping her, the time running out. **Only in server tests:**
    a real victory with rewards and a real loss of lands; their sheets were seen with made-up data.
  - **Tests:** shared 547, client 1,312 pass. Server and worker together 292 of 297: five setup steps passed their 10 s limit while suites ran side by
    side; those five files alone passed (54). Types, lint and formatting clean.
  - **Absence shield (owner, 2026-12-25: "اعفيه"):** a kingdom whose shield is up when the loss falls keeps all its lands, whenever the shield was
    raised. Sanad and her sheet say so. Server test: raised in the last minute keeps, ended before the end loses, no shield loses.
  - **Open:** the castle can still be fought over during the event; real soldiers
    are not spent; schedule in real seasons; push notices; a real phone; the branch is behind `codex/deploy-playtest`. The trial season's freeze still stands.
  - **Files:** `packages/shared/src/season/beastEvent.ts`, `apps/server/src/services/beastEvent.ts`, `supabase/migrations/20261225180000_beast_event.sql`,
    `apps/client/src/beast/{BeastEvent,BeastTelling,BeastLessonFight}.tsx`, `beastSheet.ts`, `beastState.ts`.
- **New files:** `apps/client/src/season/castleOmen.ts` (`setOmen`, `focusOmen` in `SeasonMapScene`), `apps/client/src/beast/`
  (`BeastStory.tsx`, `beastLesson.ts`, `lessonCourse.ts`, `sampleMap.json`), `tools/art/build_storm.py`, `assets/beast/storm.webp` (GPT image through Codex).
- **Files:** `packages/shared/src/config/beast.ts`, `packages/shared/src/battle/beast/{live,players}.ts`, `apps/client/src/beast/`,
  `apps/client/src/replayV6/liveHud.ts` (painted interface, only for battles led by hand), `tools/art/build_beast.py` and
  `build_battle_ui.py`. Optional hooks in `ReplaySceneRanks`, `ReplayPlayerV6`, `ranksSound`, `ending.ts`, `resultV6.ts`.
  The earlier wave version is kept in `../Mamalik-Beast/old-wave-version/`.
- **Simulated with stand-in players** (damage in one try, of 60,000): charging in 1-3k, tapping every button 2-6k, slow reactions 4-20k,
  good 22-36k with shields and cavalry or swordsmen (9-10k with shooters), quick 14-49k.
- **Observed:** headless Edge at 390x844 and 360x640 with real touch input: all blows but thrown stones, the skills of four kinds, win, three used tries,
  watching again, 57-59 frames a second on this computer. `?trial=1` was played to its result and looks as before.
- **Checked:** 1,308 client and 539 shared tests, types, lint, format, a throwaway build.
- **Open:** fun and thumb control on a real phone, frame rate and sound there. The owner kept the 2 seconds of warning and all numbers as they are (2026-12-25). Not built: the hours between
  tries, and the server replaying the orders to check the damage (`replayBeastFight` gives the same log from seed and orders).
  The painted interface could later serve ordinary battles; not proposed for the trial season.
