# Demo — Milestone 2, step 6 (learning loop)

```powershell
pnpm --filter @mamalik/client dev
```

1. Open `http://localhost:5173/?demo`, tab **العاصمة**, press **معركة تجريبية**.
2. Under the replay controls tap 🔥 for the heat overlay (legend appears); scrub to watch it build up.
3. The card under it has two tabs: **دروس للمدافع** (2–3 lessons, each with a **صلّحها** button) and **نصايح للمهاجم**.
4. **صلّحها** closes the replay and opens the editor with a red ring on the weak spot. Change the layout (e.g. the "الخندق والسور" starter), pick another army from the chips (ميدان التجربة), press **جرّب التعديل**: the same attack (same seed) runs on your draft and the replay shows before/after lines. Free, nothing is saved or built.

Code: `packages/shared/src/siege/lessons.ts` (+ test), `apps/client/src/replay/{ReplayPlayer,sample}.ts(x)`, `kingdom/ReplayGrid.tsx` (heat), `kingdom/CapitalGrid.tsx` (focus ring), `screens/CapitalScreen.tsx` (flow).
