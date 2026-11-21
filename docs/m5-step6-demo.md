# M5 step 6: the battle plan on the ground (2026-11-21)

You set the plan by touching the target's own battle ground, not by picking from a list. The battle still resolves on its
own (rule 3: nobody has to be online); the server runs the sim once from the plan(s) and stores the log. Step 7
(watching it live) can reuse the same scene: `PlanBoardScene` extends `ReplayScene`.

Shots are 390x844, DPR 1, from the real client (dev-only page `?battledemo=plan-attack|plan-defend|plan-replay-front|plan-replay-flank`,
`&auto` for the auto plan) in headless Edge. No sample page ships in production builds (`import.meta.env.DEV`).

## Attacker's board

| Hand-drawn                               | "خطة تلقائية"                       |
| ---------------------------------------- | ----------------------------------- |
| ![attacker](m5-step6/attacker-board.png) | ![auto](m5-step6/attacker-auto.png) |

Opened from the march sheet ("غيّر الخطة", then "ارسم الخطة على أرض المعركة") against an enemy capital. It is the
target's ground drawn by the replay scene: terrain, walls, gate, towers, and the soldiers where the plan puts them.

- **Side:** four 48 px buttons under the header (شمال/شرق/جنوب/غرب). The camera glides to that side and the squads move.
- **Start zones:** each unit type is a badge on the side you chose, in one of three zones (flank, middle, flank). **Drag a
  badge** to another zone; the soldiers on the ground move with it.
- **Wave order:** the gold number on a badge. **Tap it** to go 1, 2, 3, 4 and back (never more waves than the unit has troops).
- **Siege target:** **tap a wall section, tower or gate**; a red ring marks it and the siege gear and the army go for it
  first. Tap again to clear. Needs a scout of the castle; blind attacks only get side, zones, waves and withdraw.
- **Withdraw rule:** one button cycles "قاتل للنهاية" → 25% → 50% → 75% of losses.
- **خطة تلقائية** (grey): siege gear first, the rest in wave 2, cavalry on the left flank, the thinnest side of the walls,
  the gate (or the wall piece nearest the middle) as target, withdraw at 50%.
- Big red "خلّص الخطة" and a grey "رجوع" in the thumb zone. One primary colour per screen.

The 2-tap attack (map → "هاجم بكل جيشي") now sends the auto plan against capitals instead of "everything at once".

## Defender's board

| Everyone in reserve                         | Placed                                 |
| ------------------------------------------- | -------------------------------------- |
| ![empty](m5-step6/defender-board-empty.png) | ![placed](m5-step6/defender-board.png) |

Opened from the capital's "الحامية" sheet ("وزّع الجنود على أرض القلعة"). Every troop group is a badge on the castle.

- **Drag a badge onto a wall or tower:** the troops go to the wall and that piece becomes a **post** (gold ring). Wall
  troops then stand only on the posts you marked (empty = spread over the whole wall, as before).
- **Onto the gate:** they hold the gate. **Onto open ground:** they become the reserve and wait at that spot (blue ring).
- **Tap a wall or tower** to mark or unmark a post without moving troops.
- One button cycles the defence rule (الاحتياطي للفتحة / الرماة على المعدات / الفرسان يخرجون). "خطة تلقائية" is the
  preset split (archers on the wall, a share of infantry on the wall and at the gate). Capacity limits clip a drop.
- Saved with the garrison and used when you are away. A kingdom that never saved a plan keeps the old default
  (everyone in reserve, posts filled by the sim's own spread), so nothing changes for anyone offline.
- Not in this step: **regions** keep their existing field editor (hold / delay / ambush posts, M3 step 4); a region's
  plan on the ground is the same idea on the field and is the first follow-up if you want it.

## The sim reads both plans (v2, `packages/shared/src/siege/`)

New in `AttackPlanV2`: `lanes` (flank / middle per unit type) and `siegeTarget` (a cell). New in the garrison:
`posts` and `reserveAt`. Numbers are in `config/siege.ts` (`BATTLE_PLAN`: lane offset 7 cells, target bias 80‰, 12 posts, 4 waves).

- A tapped target that still stands replaces the priority bias for the path search; catapults fire at it when in range and
  otherwise keep walking towards it. When it falls the normal priority returns.
- Start zones shift the spawn cell sideways along the chosen side. Same seed + same plans = same battle.
- **Outcomes and balance:** a plan that sets none of the new fields plays exactly as before (all existing golden and
  siege tests pass unchanged). Only plans that use them differ. No balance numbers of units, walls or rules changed.

Golden tests (`packages/shared/src/siege/boardPlan.test.ts`): flank vs front, zones relative to the side, siege target
takes the damage, withdraw at 25% ends earlier and saves troops, defender posts take every wall squad, where the
garrison stands changes the volleys, reserve placement, validation, auto plans. One end-to-end golden:

|                                                         | Result                  | Left of 67 |
| ------------------------------------------------------- | ----------------------- | ---------- |
| Front from the south (archers placed on the south wall) | castle taken at tick 63 | **7**      |
| West flank, cavalry left, tapped wall piece             | defenders wiped         | **60**     |

## A replay where the plan mattered

Same castle, same garrison, same seed (`?battledemo=plan-replay-front` / `plan-replay-flank`).

| Front: the archers on the south wall maul the first squad | Flank: the army never meets them |
| --------------------------------------------------------- | -------------------------------- |
| ![front](m5-step6/front-mid.png)                          | ![flank](m5-step6/flank-mid.png) |

Video of the flank battle (360x780 WebM, 34 s): [`m5-step6/battle-plan-flank.webm`](m5-step6/battle-plan-flank.webm). Late
frames: `front-late.png`, `flank-late.png`.

## Server, migration, bots

- The attacker's plan already travelled with the march (`MarchCommand.plan`); `sanitizeAttackPlan` now also cleans
  `lanes` and `siegeTarget`, so client and server read the same plan.
- The defender's plan is validated by `validateGarrison` (`garrison_bad_post`: posts must be built walls or towers, the
  reserve spot a free cell) and stored on the garrison row.
- **Migration:** `supabase/migrations/20261121214305_battle_plan.sql` (adds `posts` and `reserve_at` to `garrisons`).
  **Not applied.** Until it is, the garrison API will fail to read the new columns, so apply it before deploying the server.
- **Bots:** `bot march <army> <region> assault <auto|flank|careful|front|plan-json>`; `bot garrison <rule> [wall] [gate]
[posts-json] [reserve-cell-json]`; the scripted bots send the auto plan when they attack a capital.

## Not done / not verified

- Not tried on a real phone; Arabic text is Cairo-via-`kitText` as everywhere (no Phaser `rtl: true`).
- The march-sheet and garrison-sheet entry points are type-checked and wired but were not clicked through in the demo
  kingdom (the board itself was driven with real drags and taps in the shots above).
- East and west views are tighter (about 11 px per cell). One side-by-side tap target per unit badge is 62x48 px.
- `apps/worker` test `bot.test.ts` fails in this fresh worktree because `tsx` is not installed at the repo root
  (environment, not this change).
