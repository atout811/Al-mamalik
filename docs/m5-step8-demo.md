# M5 step 8 — raids, burning and repair

From a hostile region's card, tap the attack button to send the whole army with capture as the default. Pick **نهب** to
take what the army can carry, **حرق** to damage a specific building or site, or **حصار** to camp and cut food. Open
**غيّر الخطة** for the full march sheet and the capital plan board. A damaged plot opens its repair cost and time
when tapped. The hammer starts the repair.

## Mobile captures

These are 390 × 844 CSS px at DPR 3. The second replay view is 360 × 640 at DPR 3.

| The four goals on a hostile region                  | Labels and pins around the capital                                                            |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| ![Attack goal picker](m5-step8/goal-picker-390.png) | ![World map with readable name plates, shield pins and a battle banner](m5-step8/map-390.png) |

| Plunder report                                                                 | Burn report                                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| ![Plunder report listing the resources taken](m5-step8/plunder-result-390.png) | ![Burn report naming the building hit](m5-step8/burn-result-390.png) |

| Charred production building                                              | Repair price and timer                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| ![Charred farm beside the capital wall](m5-step8/capital-burned-390.png) | ![Selected farm with stone and wood costs, time and hammer](m5-step8/repair-390.png) |

| Replay at 390 px                                                                           | Replay at 360 px                                                             |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| ![Replay with round zoom in, zoom out and fit controls at 390 px](m5-step8/replay-390.png) | ![Replay with all three controls visible at 360 px](m5-step8/replay-360.png) |

The world map uses bold cream text at 14 CSS px or larger. A dark outline separates the text from its plate. Cream
against the 88%-opaque dark plate computes to 10.1:1 even over white. Labels and pins share collision bounds, including
the march ETA and site output pulses. The Phaser text texture uses the device pixel ratio, and the world map and replay
canvas run at native DPR up to 3. Zoom in, zoom out and fit were exercised in headless Edge.

## Rules and commands

- **Capture** takes a region on victory. **Plunder** transfers settled stock up to the survivors' carrying capacity and the
  attacker's available storage. The owner keeps a reserve. A successful capital plunder protects its stores for 12 hours.
- **Burn** hits one production building outside the capital walls or one staffed world site. A battered army scorches
  it. A larger surviving share burns it. A burned site also stands idle before it resumes at reduced output. The
  step 5 site-output raid remains available.
- **Siege** opens the existing encampment and famine flow. A siege assault uses the same live battle and replay as a
  normal assault. Walls, gates and towers retain their resulting HP and can be repaired.
- The attack sim computes its deterministic log once. The existing `battle_end` transaction applies the selected
  raid effect on victory, persists fort damage and finalizes the report. The running-battle guard prevents a retry from
  applying it twice.
- The capital retains a minimum production share. Building, site and fort repairs charge stone and wood up front,
  then a `repair_done` event restores output or HP. Repairs keep running overnight. The catch-up bottom group pays
  half and finishes sooner. Balance values live in `packages/shared/src/config/raids.ts`.

`POST /kingdoms/:id/marches` and `/marches/preview` accept `goal` and `burnTarget`. The burn preview lists eligible
targets. Step 5's `raidSite` is still supported. `POST /kingdoms/:id/repairs` accepts a building type, a region and
site key, or fort coordinates. The bot CLI supports `plunder`, `burn`, `march … siege`, `damage` and `repair`.
Scripted raiders rotate through site raids, burns and plunders, and scripted kingdoms repair damage.

## Verification

Screenshots use the headless Edge and software GL approach from [UI batch 1](ui-batch1-demo.md). Open `?demo&hurt` for
the seeded map, attack card, damaged capital and two reports, and `?battledemo=siege` for playback. The screenshots use
an OS-temp browser profile.

API and event tests use local PGlite fixtures. This Windows sandbox requires Vitest's `--configLoader runner` and
two workers to avoid esbuild access errors and PGlite timeouts. The browser pass used demo data. A signed-in
browser session and a physical phone still need a check.

Migration `supabase/migrations/20261122090000_raids_repair.sql` adds damage, repair timers and battle goal/effect fields.
It remains unapplied to Supabase.
