# Demo — M1 step 7 (battles)

1. Train spearmen (Army tab), then "ابعت جيش" to a neutral region (shown as قطاع طرق) or another player's region.
2. When the army arrives, the simulator runs once. Both sides get a push; the Army tab shows "تقارير المعارك":
   who won, units before and after, rounds and how it ended.
3. Win: the region becomes yours and your survivors stand there. Loss: survivors march home.
4. Tests: `npx vitest run` (shared battle tests with a golden snapshot; server `battle.test.ts`).
