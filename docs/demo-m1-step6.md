# Demo — M1 step 6 (armies)

1. In the capital, build a barracks (ثكنة). Wait for the timer.
2. In the kingdom tab, "التدريب": pick حامل رمح, count 10, press درّب. Resources are charged at once; the queue shows the timer.
3. When it finishes you get a push, and the capital shows a garrison of 10 spearmen.
4. "الجيوش" → ابعت جيش: choose how many, pick a target region. The ETA (never under 3 h, paused 01:00–09:00 Cairo) is shown before you confirm.
5. The army shows as marching; food upkeep doubles for it. On arrival you get a push and it stands in the target region (no battle until step 7).
6. If the target belongs to another player, they get an "إنذار! جيش جاي" push right away and see it under "إنذار!".

Tests: `pnpm test` (shared route/truce/training rules; server `army.test.ts` covers train, cancel, march, truce, errors).
