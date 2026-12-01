# M5: battles worth watching (demo note)

The user called the step 2 battle videos "very boring, with almost no movement". This change rebuilds the replay
scene so a battle reads like a small Stronghold or Total War clash on a phone. The server still computes the full
log once from a seed; the client only replays it.

## Before and after (390 px wide)

| Before (step 2, `battle-06.webm`)                               | After: siege, 24 s in                                   |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| ![before](playtest/m5-battle-sample/media/before-battle-06.png) | ![siege](playtest/m5-battle-sample/media/siege-24s.png) |

More frames: `siege-6s/14s/34s.png`, `field-6s/14s/24s.png` in `docs/playtest/m5-battle-sample/media/`.
The "before" frame shows the end of the old video: flat grass, five dots, no walls, no crowd.

## New videos (about 30 to 46 s each, 360x780 WebM)

- Player siege (attacker with catapults, rams, ladders, spearmen, swordsmen and archers against a walled keep):
  `docs/playtest/m5-battle-sample/media/battle-siege.webm`
- Region fight against bandits in a forest: `docs/playtest/m5-battle-sample/media/battle-field.webm`

Both were recorded with headless Edge via Playwright (same `Camera` approach as `apps/worker/src/playtest/media.ts`)
from a new dev-only page, `?battledemo=siege|field`, because a real round needs Supabase. A round run through
`pnpm playtest:round` will now record the new look too: only the scene changed, not the share link.

## What changed on screen

- **Soldiers in blocks.** One drawn soldier per 2 troops, at most 14 per squad; siege crews are 2 pawns beside a
  drawn ram, catapult or ladder. They march in step with a shared bob, lean into the clash in staggered pulses,
  flash on a hit and drop to the ground when the log says troops were lost. Floating `-N` shows the loss.
- **Volleys.** An archer or tower shot is up to 5 arrows on arcs; catapults throw a stone on an arc.
- **Walls.** Cracked walls smoke, fallen ones burn; a breach gets an explosion, a camera punch-in and shake.
- **Scenery** by region terrain (forest, mountain, pasture with sheep, ruins...), swaying, kept clear of the action.
- **Camera follows the action** (centre of what is happening this tick; before contact it frames attackers and the
  wall). A manual pan or zoom hands the camera back for 3.5 s.
- **HUD.** Phase banners (الاقتراب، الحصار، الاقتحام...), "انهيار السور!", "انسحاب!", the winner at the end; a
  strength bar per side that drains; a **skip to result** button (⏭).
- **Pace.** About 40 s at normal speed (`SHOW.targetSeconds`), clamped to 1.5 to 4 ticks per second; x2 still works.
- **Sound** from the CC0 packs already in the repo: slash, bow draw, hit, heavy hit, march, win/lose, and the battle
  music. Nothing new to credit; the scenery and soldiers are the Tiny Swords pack already in `CREDITS.md`.

## Sim changes: none

The existing log already holds everything the show needs (moves, volleys, melee, wall hits, breaches, lost squads,
retreats), so charges, routs and impacts are derived on the client. The sim, outcomes, balance and golden tests are
untouched. Same seed, same result.

## Code map

- `apps/client/src/replay/show.ts` (+ `show.test.ts`): pure helpers and the `SHOW` numbers (figures per squad,
  formation, arrow arcs, pace, camera).
- `apps/client/src/replay/scenery.ts`: terrain scenery.
- `ReplayScene.ts`, `ReplayHud.ts`: the scene and HUD. `AtlasScene.ts` only gained `lastTouch`.
- `BattleDemo.tsx` + a dev-only branch in `main.tsx`.

Steps 6 and 7 (battle plan on the ground, live viewing) can reuse `ReplayScene` as is: the soldiers, camera and
effects are driven only by a `ReplayState` for a tick.

## Not checked

Not tried on a real phone. Arabic banner text was checked in headless Edge only. Frame rate under software GL is low;
real phones should do better, but 100+ soldier sprites have not been measured there.
