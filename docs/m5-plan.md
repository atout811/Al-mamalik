# Milestone 5: depth you can see and touch

**Read first:** `CLAUDE.md`, `docs/progress.md`, `docs/GDD.md` (المملكة والمباني، الموارد والاقتصاد، المعارك
والحصار، الدفاع والتحصينات), `docs/playtest/round3.md`, and the user feedback below.

## Why (the user's feedback, 2026-11-21)

1. **The world map tires the eye.** Roads run over region borders, everything is the same green, and you can't
   tell where one region ends. Screenshot: `docs/playtest/round4/screens/1-world-map.jpg`.
2. **The game play feels dead.** Battles are a menu choice and a text report. The player wants to _see_ an attack
   or a defence happening and to set the plan on the ground, not pick it from a list.
3. **Building the kingdom has no effect.** You stack blocks in the capital and placement doesn't matter. Compare
   Stronghold Crusader: resources lie on the map, you put workers and tools on them, and attackers go for them.
4. **Playtests are too slow,** and the user never sees what the bots did. A round must take minutes and come back
   with screenshots and replays.
5. A broken screen (region defence: empty boxes, no way back). Fixed in 7db25cd. Phaser `rtl: true` made the
   text vanish.

## Decisions (user, 2026-11-21; also in `docs/decisions.md`)

- **Battles: a plan on the ground, plus watching it live.**
  - The attacker draws the plan on the battle map itself: drag squads, choose the side to attack from, the
    order, siege targets, and when to withdraw.
  - The defender places the garrison on walls, gate and reserve, and sets its rules (GDD الدفاع).
  - The battle resolves automatically (rule 3: nobody must be online). Anyone can watch it **live** while it
    happens, then as a replay.
  - No orders during the battle in this milestone.
- **Kingdom: both.**
  - A Stronghold capital: real resource deposits on the capital map, and placement that matters (distance to
    the deposit and the stockpile, inside or outside the walls). Visible workers, and popularity
    (taxes, rations, festivals).
  - Resource sites on the world map that you work and that enemies can raid.

## Fixed choices (do not reopen)

- Everything from M4 still holds:
  - Phaser for everything; React only as the thin shell.
  - Tiny Swords art plus the CC0 sounds.
  - Arabic RTL. Never use Phaser `rtl: true`; use `ui/kit/text.ts` or the RTL embedding.
  - Mobile-first, 360–430 px.
- **The sim stays deterministic.** "Live" means the server computes the full log when the battle starts (same
  seed, same result). The client reveals it in step with the game clock over the battle's duration. No
  `Math.random()` in shared.
- All numbers go in `packages/shared/config`. Schema changes are SQL migration files. The coordinator applies
  them to Supabase and renames them to the recorded version.
- Each step: tests, a demo note `docs/m5-stepN-demo.md` with screenshots, one commit on its own branch.

## Steps

1. **Calm world map.**
   - A quieter palette per terrain.
   - Thick owner-coloured region borders with a soft inner tint.
   - Roads drawn faint and only lit for the selected region or a marching army.
   - Fewer decorations, and none on borders.
   - Region names readable at every zoom.
   - Clear zoom tiers: kingdoms, then regions, then details.
   - Before and after screenshots at 390 px.
2. **Fast playtests that show their work.**
   - A season in about 15–20 real minutes: a higher clock speed, and skipping idle hours.
   - Scripted bots (builder, raider, turtle) run alongside 2–3 LLM bots, so rounds are cheap.
   - Each round saves to `docs/playtest/roundN/media/`:
     - map screenshots at set days;
     - each battle as a short video or GIF from the replay;
     - a one-page HTML summary.
3. **Stronghold capital, part 1: deposits and placement.**
   - The capital map gets deposits: forest, stone, iron, fertile land, water.
   - Production buildings must sit on or near their deposit. Output depends on the distance to the deposit and
     to the stockpile or granary.
   - Workers and carts walk the routes.
   - Buildings outside the walls can be burned or plundered.
4. **Popularity.**
   - Taxes, food rations and festivals (GDD).
   - Popularity drives population growth and people leaving.
   - It shows on the capital as people and moods.
5. **World resource sites.**
   - Regions carry sites: mine, quarry, forest, pasture, gold.
   - You staff them with workers and tools.
   - Production shows on the map, and enemies can raid a site (a new attack goal).
6. **Battle plan on the ground.**
   - The attacker plans on the target's own map: the capital grid, or the region field.
   - The defender places troops on walls, gate, towers and reserve, and sets rules.
   - The sim consumes both plans. Golden tests.
7. **Watch it live.**
   - A battle has a duration in game time.
   - Attacker, defender and friends can open it while it runs and see it unfold from the stored log.
   - A push notification at the start ("the attack on your capital starts now, watch").
   - The same view serves as the replay afterwards.
8. **Raids and repair.**
   - Attack goals: capture, plunder, burn a building or site, siege.
   - Damage you can see on the capital and the sites.
   - Repair costs stone and time.
9. **Playtest round and polish,** using step 2's tooling, with the user looking at the media.
