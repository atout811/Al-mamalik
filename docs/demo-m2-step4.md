# Demo — Milestone 2, step 4 (sim v2)

No UI yet: this step is pure rules in `packages/shared/src/siege`. Run the battles:

```powershell
pnpm exec vitest run packages/shared/src/siege
```

Quick look from a script (Node 25 runs the TypeScript directly):

```ts
import { simulateBattleV2, siegeReportLines } from '@mamalik/shared';
import { garrisonOf, layoutOf } from './packages/shared/src/siege/scenarios.ts'; // test helpers
```

Example, from `siege.test.ts`:

- **Lazy attack** (30 spearmen + 30 swordsmen, empty plan = south side, all at once) vs the starter **keep** with 40 defenders: attackers wiped, defenders untouched, in every seed.
- **Smart attack** (3 catapults, 2 rams, 2 ladders + 40 troops; siege in wave 1, troops in wave 2, weakest wall) from the **north** vs the same keep: castle taken. Same army sent at the **gate** (south): wiped by towers, oil and spikes. Side matters.
- **Smart attack vs a lazy wooden ring** (nobody on the wall): castle taken in all seeds.
- `siegeReportLines(log)` turns a log into the Arabic text report (phases, breaches, lost squads, survivors).

Log = `SiegeLog.events`, one entry per tick event: `phase, spawn, move, shoot, melee, wall_hit, breach, gate_open, ladder, moat_filled, trap, squad_lost, retreat, end`. Cells are grid coordinates (0..19 = capital, outside = open ground).
Details and open balance notes: `docs/decisions.md`.
