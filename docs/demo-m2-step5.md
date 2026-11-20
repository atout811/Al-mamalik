# Demo — Milestone 2, step 5 (replay player)

```powershell
pnpm dev:client   # or the `client` entry in .claude/launch.json
```

1. Open `http://localhost:5173/?demo` (a real login works too), tab **العاصمة**.
2. Press **معركة تجريبية**. A full-screen replay opens: a fixed sample army (3 catapults, 2 rams, 2 ladders, 40 troops, from the north) attacks _your_ capital layout and garrison (the starter keep if you have built nothing).
3. It auto-plays at 1 tick = 0.5 s. Controls: ▶/⏸ (↺ when finished), **×2**, the slider (scrub), and coloured marks under the slider (phase changes, breaches, lost squads, traps, end) — tap a mark to jump there.
4. The Arabic text report sits underneath (`siegeReportLines`). Red = attackers, blue = defenders, squares = siege units. Pinch/wheel to zoom, drag to pan, ⤢ to fit.

Code: `apps/client/src/replay/` (`state.ts` = pure `replayAt(log, tick)`, `ReplayPlayer.tsx` = controls, `sample.ts` = demo battle), `apps/client/src/kingdom/ReplayGrid.tsx` (Phaser scene). Tests: `pnpm --filter @mamalik/client test`.

Live battles: `battles.log` is still the M1 shape (`rounds`); `isSiegeLog(log)` tells them apart, so once arrivals switch to v2 the stored log can be handed to `<ReplayPlayer log=… />` unchanged.
