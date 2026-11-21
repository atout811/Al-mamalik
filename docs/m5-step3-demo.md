# M5 step 3: Stronghold capital, part 1 (deposits and placement)

Branch `claude/m5-step3-capital-1a07bf`. Migration to apply: `supabase/migrations/20261121120000_capital_deposits.sql`
(adds `buildings.col/row/outside_walls` and `build_queue.col/row`; not applied by this session).

## What changed

- **Deposits.** Each kingdom's capital map has forest, fertile land, stone, iron and water, placed from the kingdom id
  (`generateDeposits`, deterministic). Forest, fertile, stone and iron come twice: a safe patch inside the walls and one on the
  exposed ring outside. Drawn with Tiny Swords trees/rocks plus Graphics (water, furrows); no new art.
- **Placement.** Farm, woodcutter, quarry and mine are now placed by the player (any cell, 3×3 / 2×2 footprint) on or within
  two cells of their deposit. Output = deposit distance × carry distance to the granary/storehouse (× 0.85 if that is not
  built yet) × 1.10 outside the walls × 1.15 farm beside water. All numbers: `packages/shared/src/config/capitalSite.ts`.
  Rules: `packages/shared/src/kingdom/capitalSite.ts` (tests: `capitalSite.test.ts`, server: `build.test.ts`).
- **Server** validates the spot (`out_of_bounds`, `blocked_by_building`, `on_water`, `no_deposit_near`), stores it, and folds the
  factor into the lazy `rate_per_hour` (`deriveEconomy` takes the capital site). Omitting a spot uses a default layout.
- **Client.** Tap a deposit to place its building: ghost, expected output %, reasons, dashed route to the stockpile; tap
  elsewhere to move it; hammer confirms. Built buildings show their output % and, outside the walls, a red "برّه السور" tag.
- **Workers.** Pawns carry goods from each placed building to its stockpile (presentation only).
- **Raid hook.** `buildings.outside_walls` is written on completion; `exposedBuildings()` lists production buildings outside the
  walls (tested). Step 8 can burn or plunder them. No raid logic here.
- **Existing kingdoms.** Nothing stored for deposits; the four production buildings were region-only before, so no capital
  rows exist to move. Fixed buildings get the flag (watchtower backfilled in the migration).

## Screenshots (390 px, demo mode)

| Before (m5-step2, day 21)            | Deposits visible                     | Placing a woodcutter                | After building                      |
| ------------------------------------ | ------------------------------------ | ----------------------------------- | ----------------------------------- |
| ![](m5-step3/before-capital-390.png) | ![](m5-step3/after-deposits-390.png) | ![](m5-step3/after-placing-390.png) | ![](m5-step3/after-capital-390.png) |

## Known gaps

- The walled compound is a fixed box (cells 2–17); players' own wall drawing does not move it. Step 8 may refine.
- Fortifications can still be drawn over a placed production building (only fixed slots block them).
- Carriers have no cart art; they are pawns carrying wood/gold. Not checked on a real phone.
- Capital siege food cut now covers placed farms; the playtest bots' help text still describes region-only farms.
