# Milestone 2 — the kingdom you can see, and battles you can learn from

**Problem:** the M1 battle sim (`packages/shared/src/army/battle.ts`) is a head-count duel per round. It has no
space — no walls, gates or direction — so battles feel like "a battle of numbers", and an animated replay of it
would be fake.

**Goal:** layout, approach side, counters and timing decide battles. A well-built defence should hold against
about 1.5× its army; a smart attacker should beat a lazy wall. Both sides learn from every replay.

Source rules: `docs/GDD.md` → "المعارك والحصار" and "الدفاع والتحصينات" (20×20 capital grid, attack plan,
battle phases, ميدان التجربة).

## Core idea: one grid, three uses

1. **Kingdom view** — the capital as a painted top-down scene (same manuscript style as the world map): castle in
   the centre, buildings drawn by level, player-placed walls, towers, gates, moat, traps.
2. **Battlefield** — the battle sim runs on that same grid.
3. **Replay** — the client plays the sim's events back on that same grid.

Regions have no editor (GDD): each gets a preset layout from its fort level + terrain, so there is one sim and
one replay player for everything.

## Battle sim v2 (packages/shared)

- `simulateBattle(attacker, plan, defenderLayout, garrison, defenceRules, seed) → { result, log }`, still
  deterministic: integer maths, fixed iteration order, seeded RNG, luck ≤ ±5 %.
- ~120 ticks ≈ a one-minute replay. Units move as **squads** (~10–20 per side), not single soldiers.
- Grid pathfinding: attackers head for the gate, weakest wall section or an open breach. Towers fire in range;
  walls and gates have HP; moat and traps slow or hurt.
- Battle phases from the GDD: approach → siege → assault → fight inside → result.
- **Log = event list** per tick: `move`, `shoot`, `wall_hit`, `breach`, `gate_open`, `trap`, `squad_lost`,
  `retreat`. Stored once in `battles.log`; the text report is derived from it.
- **Attack plan:** approach side (N/E/S/W), wave order, target priority (e.g. catapults hit towers first),
  retreat threshold (kept from M1).
- **Siege units** unlock with walls: catapult, ram, ladders, diggers (blocked "until M2" in M1).
- Golden-file tests for a set of fixed layouts × armies × seeds.

## The learning loop

**Defender**

- Heat overlay on the replay: wall damage, breach points, tower kills.
- Auto "lessons" card: 2–3 rule-based insights from the events ("your east gate fell in 18s, no archers covering
  it", "tower 2 did 40 % of your damage"). No AI.
- "Fix it" button opens the defence editor focused on the weak spot.
- **Rematch / practice arena:** rerun the _same real attack_ (same army, plan, seed) against the _edited_ layout.
  Free to build because the sim is deterministic. Also lets you test against a made-up army (GDD ميدان التجربة).

**Attacker**

- The replay shows where the army died → change side, bring siege units, scout first. Scouting reveals walls and
  towers, not traps.

**World map**

- "Attacked from" arrows on your regions, nudging you to build forts or watchtowers on the borders that get hit.

**Group (design rule 1)**

- Shareable 60-second replay link for WhatsApp.

## Steps

| Step                | What                                                                                                    | Branch                 |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1. Kingdom scene    | Capital grid view (Phaser) drawing current buildings by level. Visual only.                             | `m2/01-kingdom-scene`  |
| 2. Fortifications   | Walls, gates, towers, moat, traps: costs and timers in config, grid editor, server-validated placement. | `m2/02-fortifications` |
| 3. Garrison & rules | Split troops wall / gate / reserve; 3 preset defence rules from the GDD.                                | `m2/03-garrison`       |
| 4. Sim v2           | Spatial sim, attack plan, siege units, region preset layouts, golden tests. Replaces the M1 sim.        | `m2/04-sim-v2`         |
| 5. Replay player    | Phaser replay: play/pause, 2×, scrub, event timeline; text report underneath.                           | `m2/05-replay`         |
| 6. Learning loop    | Lessons card, heat overlay, practice arena, rematch.                                                    | `m2/06-learning`       |
| 7. Share            | Replay link that opens in the browser for the WhatsApp group.                                           | `m2/07-share`          |

## Open decisions (answer before step 1, then record in `docs/decisions.md`)

1. **Free grid or templates?** Proposal: free grid with snap-together pieces, plus 3 starter layouts so nobody is
   punished for not designing (design rule 3).
2. **Art:** top-down painted like the world map (proposal: cheaper, consistent) or isometric?
3. **Rematch cost:** free, N per day, or costs resources?
4. **Timing:** keep the M1 sim for the current test season and ship v2 for the first real season? (proposal: yes)

## Before M2 starts

The test season (20–26 Nov) still needs the app deployed and every M1 screen tried on a real phone. Feedback from
that week may reorder these steps.
