# M3 step 3 — demo note (drag to defend, draw the attack, preview)

Open `http://localhost:5173/?demo` (dev server) at 360–430px.

1. **Drag to defend:** capital tab → "الحامية". Long-press a squad (mouse: just drag) and drop it on السور / البوابة / الاحتياطي. The meters show capacity (e.g. 12/320); drops clip to capacity. A tap on a squad then a tap on a zone also works. Pick the defence rule, "احفظ" → existing garrison command.
2. **Draw the attack:** map tab → rival capital "سهل الينابيع" (the demo has a scout of it; other rival capitals show "تخطيط مجهول" with only the side arrows) → "هاجم". The sheet shows the last-seen layout, the four side arrows, the wave picker, first target (gate / weakest wall / towers) and retreat share.
3. **Preview:** "معاينة الهجوم" plays sim v2 on what you know in the replay player, marked as an estimate (hidden traps, unseen troops). "يلا" sends the same plan through the march command; the server validates it and the real battle uses it.

API: `POST /kingdoms/:id/marches` accepts `plan`; `GET /kingdoms/:id/scout/:regionId` returns the last-seen snapshot or `null`.
Tests: `packages/shared/src/siege/plan.test.ts` (drag state = garrison validation; drawn plan = served plan = same sim result), `apps/server/src/siege.test.ts` (plan used in the live battle, scout endpoint).
Checked in the browser preview at 390px (board drag, planner, preview replay). Real touch long-press not tried on a phone.
