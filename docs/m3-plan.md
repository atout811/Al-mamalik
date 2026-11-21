# Milestone 3 — one world, real plans, every action felt

**Problem (from playing M1 + M2):**

1. **The capital and the world map feel unrelated.** Regions feed the capital (farms, woodcutters and mines are
   built _in_ regions, by terrain), but that lives in a third tab. The map panel is read-only: no build, no attack,
   no "what does this land give me".
2. **Building has no visible effect.** Walls, moat and towers only matter in sim v2, which is not wired into live
   fights, and a capital cannot be taken (M1 rule). Other buildings change numbers nobody is told about.
3. **The road lines are unexplained.** They are adjacency: where armies can march and how supply lines run.
4. **No visible goal.** The GDD win condition (points on day 21) shows nowhere: no score, no rank, no next step.
5. **No planning depth on the surface.** Sim v2 already has approach side, waves, target priority, garrison
   groups and defence rules, but only in practice mode and as forms. Regions are "fort level + garrison" only.
6. **It feels like a dashboard, not a game.** Phaser draws the map and the capital, but every action is a form.

**Goal:** what you build in the capital changes what happens on the map, and the map changes the capital. Every
action gives clear feedback. Each player can defend and attack _in their own style_, set once and played out while
they are away (design rule 3).

Source rules: `docs/GDD.md` → الخريطة والأراضي، المملكة والمباني، المعارك والحصار، الدفاع والتحصينات، الموسم وشروط الفوز.

## Core model: a big capital + small outposts

**Capital = the full city.** The 20×20 grid with walls, gates, towers, moat and traps (as today). It is the last
line: taking it makes you a vassal (GDD). Attacking it is a real siege run by sim v2, so every wall counts and shows
in the replay.

**Each region = an outpost with a small battlefield.** No editor like the capital. A region has:

- one production building (by terrain), a **fort** with levels, and a **garrison** or a full stationed army;
- a **field of 4–5 positions** generated from its terrain (hill, bridge/ford, forest edge, mountain pass, road).
  The defender drags troops onto positions (archers on the hill, spearmen on the bridge);
- a **defence stance**: hold (fight to the last) · delay and fall back (retreat to the capital after X % losses) ·
  ambush (forest only: hidden from normal scouting, strikes first). (Scorched earth was dropped, see decisions.)

This is the M2 idea "regions get a preset layout from fort level + terrain" made playable: same sim, same replay
player, a much smaller field.

**The map shapes the battle.** An attacker enters a region's field from the side of the region they marched from.
Roads (adjacency) decide where fights happen, so the lines on the map gain meaning.

**Regions are the shield around the capital.** Armies move only along roads. An enemy fort on the path stops a
marching army and forces a fight (zone of control). Border regions (next to another kingdom) are flagged as such.

## Using the engine (Phaser), not forms

**Rule (user, 21 Nov): engine for everything.** No screen may feel like a website. Every screen, card, list, menu,
dialog and bar is drawn in Phaser as in-game UI, and actions happen by touching the world. DOM is only for native
inputs the browser must own (email field, clipboard, push permission), overlaid and styled as part of the scene.
See `CLAUDE.md` → "Engine for everything". Steps 4–6 build in the engine from the start; step 7 moves what is
still React.

- **Living world map:** armies drawn as troops walking the road, at their real position by depart/arrive time;
  siege = tents and fires round the region; battles smoke; your regions show their fort sprite and a banner with
  the garrison size; fog drawn as cloud.
- **Drag to march:** drag an army from the capital (or a region) onto a target. The road lights up with travel
  time and what lies on the way. Replaces the "pick destination" list.
- **Drag to defend:** drag squads onto walls, gate and reserve inside the capital grid, and onto field positions in
  a region.
- **Draw the attack on the enemy:** the target capital is shown as your last scout report. Tap the side arrow,
  order the waves, mark the towers catapults hit first. **"Preview"** runs the sim on what you know and plays a
  quick replay before you send.
- **Battles are events:** push → open → camera follows the replay → report → "share to the group".

## Linking capital and map

- Tap a region on the map → card with production, garrison, fort, stance, and buttons (upgrade, send troops,
  attack, scout). Neutral land shows bandit strength (estimate), what it gives and its points. The separate
  Kingdom tab goes away.
- Around the capital grid, your regions show as gates on the edges ("north forest" road). Tap one for its card.
- Resource bar → breakdown by source ("food: +40 east plain, +80 Nile bank, −14 army upkeep").
- Rare land shows inside the capital: pasture opens the stable with horses; iron makes the smith work.
- Supply line drawn green when connected, red when cut.

## Feedback for every action

- When a build finishes, one line says what changed: "Farm level 3: food +120/h (was 80)", "Houses: 40 more troops
  can be trained", "Storage: fills in 14 h (was 12)".
- **Defence strength**, one number on the capital and on each region: "an attacker needs about 300 troops". Every
  wall moves it in front of you. "Attack yourself" (practice) shows exactly what a wall does.
- **Score bar** at the top: "rank 3 of 5 · 180 points · 14 days left", tap for how points are earned.
- **Today's moves**: 3 suggested actions from your situation ("weakest bandits next to you: north forest, +20
  points and wood"). Day one gets a short quest chain (build a farm → train 10 spearmen → take your first land).
- Rare regions glow on the map; each region shows the icon of what it produces.

## Playing in your own style

- **Attack types:** raid (fast, loot, no capture) · conquest · siege (surround, cut food; when the food runs out a
  famine starts, and when it ends the defender surrenders, unless allies break the siege first) · feint (small army that scouts read as large, to pull garrisons away) · joint attack with an ally
  arriving within the same hour (GDD).
- **Formations:** line, wedge, square, with a rock-paper-scissors edge against unit mixes, so scouting and guessing
  matter.
- **Standing orders** (set once, run while you are away): "if a border region is attacked, send reinforcements from
  the nearest army", "intercept any enemy army that enters my land", "army X guards the east border".
- **Kingdom doctrine**, picked at the start of the season and changeable later (with a cooldown): defender (walls cheaper and stronger) · raider
  (armies faster, more loot) · besieger (stronger siege engines, longer sieges).

## Steps

> **2026-11-21: M3 closed after step 4.** Step 7 became M4 step 5, the feedback and guidance half of step 6
> became M4 step 6, and step 5 plus the doctrine wait for the playtest after M4. See `docs/m4-plan.md`.

One fresh session per step, branches `m3/0N-…`. **Playtest with the group after step 2** before going on.

| Step                                          | What                                                                                                                                                                                                                                                                                                                                                                                                                        | Done when                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1. Live sim v2 + capital siege                | Live fights use sim v2 with the defender's real layout, garrison and rules. Capitals can be taken → vassalage (20 % tribute, rebellion). Replays and share links for real fights.                                                                                                                                                                                                                                           | A real march on a capital runs v2, walls change the result, the replay plays, the loser becomes a vassal. |
| 2. Living map + drag to march + region card   | Armies, sieges and fights drawn on the map; drag-to-march with route preview; tap-a-region card with actions; Kingdom tab removed; score bar.                                                                                                                                                                                                                                                                               | You can play a day using only the map and the capital.                                                    |
| 3. Drag to defend + draw the attack + preview | Drag garrison in the capital grid; attack plan drawn on the scouted enemy capital; preview replay before sending.                                                                                                                                                                                                                                                                                                           | A plan made by dragging gives the same result as the same plan sent through the API.                      |
| 4. Region fields                              | 4–5 terrain positions per region, defender placement, stances, entry side from the marching route, zone of control on forts.                                                                                                                                                                                                                                                                                                | Same army wins or loses a region depending on placement, stance and entry side (golden tests).            |
| 5. Attack types, formations, standing orders  | Raid, conquest, siege, feint, joint attack; formations; standing orders run by the worker.                                                                                                                                                                                                                                                                                                                                  | A standing order fires correctly while the owner is offline.                                              |
| 6. Doctrine + feedback + guidance             | Doctrine pick; "what changed" lines; defence strength number; resource breakdown; today's moves; day-one quests; rare-land visuals in the capital.                                                                                                                                                                                                                                                                          | A new player knows what to do next without asking.                                                        |
| 7. Everything in the engine                   | Move every remaining React screen into Phaser: region card and score bar (step 2), any React panels from step 3, capital build menu (tap a plot, workers build it), training (soldiers walk out of the barracks), army, journal (copy for WhatsApp via an in-game button), alerts, profile, seasons, login (email field as a styled native input overlay). One shared in-game UI kit (panel, button, list, tabs, RTL text). | No HTML panel or form is left except native inputs, and the app reads as a game on a real phone.          |

## Open decisions (answer before step 1, then record in `docs/decisions.md`)

1. **Capital siege rules:** ✅ surrender by starvation: food runs out → famine (defender weakens) → surrender
   when the famine ends. ⚠ Still open: famine length (plan default 2 days, in config), minimum attacker size, and
   how long after a fall before the same capital can be attacked again.
2. ⚠ **Region field:** fixed 4–5 positions from terrain, or a small generated grid (e.g. 8×8)? (Plan assumes
   positions: lighter to play and to draw.)
3. **Scorched earth:** ✅ dropped.
4. ⚠ **Feint:** how much does it fool a watchtower? (GDD: watchtowers show the size of incoming armies.)
5. **Doctrine:** ✅ changeable. ⚠ Plan default: a 48 h cooldown between changes, and a new doctrine takes 24 h to
   kick in, so nobody switches just before a fight lands (both in config).
6. ⚠ **Win condition:** keep GDD points (lands + vassals + the great fortress), confirmed by the group.
7. **Mobile drag:** long-press to pick up an army or squad, so normal swipes still pan the map.
