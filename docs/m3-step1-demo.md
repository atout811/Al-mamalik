# M3 step 1 — demo note

Run `pnpm test` (see `apps/server/src/siege.test.ts`). Scenarios covered:

1. A marches 60 spearmen on B's capital → sim v2 runs, B becomes A's vassal (20% tribute), the replayable v2 log is stored.
2. B cannot attack A; nobody can attack B's capital; B rebels (3 h later) → freed + 48 h fury; capital protected.
3. Same army fails against a walled capital (walls matter).
4. `mode: "siege"` march → famine → surrender → vassal (v2 log ending `surrender`); defender army breaks a siege; besieger assaults.

API: `POST /kingdoms/:id/marches {mode:'siege'}`, `POST /kingdoms/:id/sieges/:siegeId/assault`, `POST /kingdoms/:id/rebellion`.
Kingdom view gains `vassalage`, `vassals`, `sieges`, `furyUntil`, `protectedUntil`. No UI yet (step 2).
