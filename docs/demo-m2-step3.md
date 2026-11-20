# Demo — M2 step 3 (garrison & defence rules)

1. `pnpm dev`, open `http://localhost:5173/?demo`, tab العاصمة.
2. Press **الحامية** (next to صمّم الدفاع). The panel lists the troops in the capital (demo: 24 spearmen, 12 archers, 8 swordsmen) with − / + per unit for السور and البوابة; الاحتياطي is the rest.
3. Capacity shows `0/0` until you build walls/gates (use a starter layout in the editor first): pressing + beyond capacity shows an Arabic error and disables **احفظ**.
4. Pick one of the 3 rules (chips); its description shows below. **احفظ** stores it.
5. Real server: `PUT /kingdoms/:id/garrison`; tests in `apps/server/src/garrison.test.ts` and `packages/shared/src/garrison/garrison.test.ts`.
