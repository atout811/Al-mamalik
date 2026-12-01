# Decisions (v2)

Small decisions made while building v2, newest last. The big rules live in `docs/GDD.md`, and this file only adds
detail. Decisions from before the 2026-12-01 reset are in `docs/archive/decisions-v1.md`. Code comments that say
"see docs/decisions.md" without a date point there.

## 2026-12-01: design reset

- The v1 test season failed. The design was rewritten as GDD v2 and the visual language was locked.
- We stay on Phaser 4 (no Unity). Art comes from the free Tiny Swords pack only.
- No caps on session length or decisions per visit. Fairness rules stay.
- **Long siege: postponed.** Remove all siege code (live siege, siege config, siege events) in the v2 cleanup.
- **Joint attack, first version:** two allied armies that hit the same target within 1 hour each get +10%
  strength in their battle. First-pass; to be revisited.
- **Population, satisfaction (popularity) and taxes: removed.** The economy is resources only. Remove their code in
  the v2 cleanup.
