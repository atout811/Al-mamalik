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
- **Capital taken = the loser chooses** (GDD §11), with first-pass numbers.
  - **Vassal:** pays 20% of production, can't attack the overlord, gets the overlord's protection, and the
    overlord earns 60 points per vassal. A rebellion that beats the garrison frees the vassal and gives +30%
    production and training for 48h.
  - **Free:** the conqueror keeps the old capital as a normal region. The loser picks a new capital after 24h, with
    no free wall, and has 24h of chaos at half production. The conqueror gets no vassal points.
  - **Forced vassal:** if the capital was the player's last region, vassalage is forced.

## 2026-12-01: v2 build plan

- **Rewrite, don't untangle.** v1 game services (`army.ts`, `kingdoms.ts` and friends) are rewritten on a v2
  schema; v1 game tables are wiped. Infrastructure is kept. Steps are in `docs/progress.md`.
- **First loop: capitals can only be raided**, not occupied. Capture with the vassal/free choice comes later.
- **Replay links open for anyone with the link** (read-only token, no login). Answers GDD §15.
- **Squad size is set by the player** (within config min/max). Templates fill squads from the garrison by
  ratio; the player can adjust sizes by hand. Answers GDD §15.
