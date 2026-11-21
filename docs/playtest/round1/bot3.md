# bot3 diary (busy parent, 2 visits/day)

D1 08:53 start: capital + 2 plains/forest holds. Built barracks+houses in capital, woodcutter (forest), farm on plains hold ef94f9e2.

- `build farm` in capital -> bare "wrong_location" with no explanation. Farm on capital refused; worked on other plains hold. Unclear error.
- `build quarry` / `build mine` on plains -> "no_production_here" / "wrong_location": OK-ish but no hint which terrain needed.
- Each bot command eats real/game time: 8:53 -> 12:32 in ~10 tool calls. Felt like the clock runs faster than my commands; hard to plan a "visit".
- Trained 10 spearmen (10 min). archer needs archery_range: error "no_training_building" (fine, but I didn't know it was needed).
  D1 21:33 evening: food+wood hit 1000/1000 cap while I was away (~8h). Lost production. Honest friction: capped for hours with no warning shown.
- Storehouse/granary/archery_range queued, all finished in minutes. Storage cap rises to 1500 after storehouse/granary.
- `scout <region>` on bandit forest says "No scouting information." -> can't see defence before a march, only 20-50 range on map. Scary for a busy player.
  D2 10:37 morning: journal says everyone just bounced off bandits, all 3 regions each. Nobody expanded yet.
- Marched 25 spearmen to bandit forest 04b64946 (7h walk). Bot picks plan defaults.
- `upgrade houses` / `upgrade granary` -> "castle_level_too_low" with no hint which building/level needed. Castle upgrade is the gate; not in status hints.
- Swordsman x10 ate iron 303 -> 8 (iron 5/h). Cost not shown before ordering; no warning. Only saw it after.
  D2 21:48 evening: LOST all 25 spearmen attacking bandit forest 04b64946 (map said def 20-50; real defence 37 incl. 12 archers). Battle only revealed after fight via `scout`. Map range is too vague to decide an attack; no odds shown.
- `share <battle>` works (local link) but I can't read the log from CLI.
- Resources capped again (food/wood 1500) while away. Storage cap and waste is the core frustration for a 2x/day player.
- Castle L2 finished in ~4 min real. Upgrades silently blocked until castle level is enough.
  D3 11:17 morning: rank #2/5 score 140 (same as yesterday, bot2 took a region from bandits). Journal: bot3 got beat up by bandits at أحراش الريح.
- Marched 30 (20 spear, 10 sword) to جبل الرعف (def 10-25 on map), arrives in 6h. Trained 10 archers, castle L3, barracks L2.
- After queuing: status shows food 0/h and gold -5/h. Upkeep or army drain shown only as a rate, no breakdown. Confusing: I can't tell whether it's the army or buildings.
  D3 22:12 evening: WON jabal al-Ra'd (captured, 4 regions, lost 18 of 30). Good moment: clear win, bandit-capture loop works.
- Built quarry on captured mountain hold: "wrong_location" for woodcutter in capital is vague (no forest) but quarry on mountain worked. Stone 45/h after.
- Lost track of whether troops in captured region are "garrison" or "army": army at region shows as separate armies list. Fine.
- Gold 5/h, food 60/h. Gold production is weak; mines only where deposit exists -> gold might starve the castle/barracks upgrades.
  D4 11:19 morning: 4 regions, rank #2 by points 165. Journal lists many captures from bandits; bot2 leads with 5.
- MY MISTAKE: sent 30 troops to 9a2686d4 "وادي الشفق" (last seen as neutral) — it had already flipped to bot2 (map owner column shows it, I didn't read it closely). Army now marching into a friend's region with unknown defence. No recall/retreat command exists in the bot CLI ("Unknown command recall").
- bot1 has an army incoming to my captured hill جبل الرعد (arrives in ~5.6h), which holds only 12 units. I can't reinforce quickly.
- Spent: storehouse L3, castle upgrade blocked by not_enough_resources (no message of what's short), swordsman blocked too. Iron is the bottleneck (5/h).
- Gold 0/h now, stone 45/h. Economy feels thin when away: production numbers in status shift a lot (food 10/h after army march?).
  D5 00:02 night session: LUCKY: the 30 troops I mis-sent actually walked into bot2's river hold وادي الشفق and captured it with 0 losses (bot2 had no defenders visible). Accident, but I'll own it.
- Lost جبل الرعد to bot1 while I was away (defended by 12 units, attack came at 19:12, I got "سقط" alert only at 00:02). Warning arrived ~? My phone would have had push; no real chance to respond at 21:00 since the army was 4h away.
- Warning text said "هيوصل بعد حوالي 17 ساعة" — usable. But by then I'd already been away 4+ hours.
- Storage caps again (food 2000/2500 with 122/h) — food wasted for hours each night.
- Queue: swordsman 10 + spearman 20 cost iron/gold; "waiting" state for spearmen (queue slot). Not explained.
- Castle L4 queued; 13 game-min real time.
  D5 11:17 morning: lost جبل الرعد to bot1 overnight (they took it at ~?). Now 4 regions each for all five (tied). Score 170 #2.
- Sent 40 (30 spear, 10 sword) to retake جبل الرعد; scout only shows the old 23 Nov info, so attack is blind.
- Gold went -5/h after the armies moved: upkeep unexplained. Status shows the rate but not the reason.
- Food 2500 cap again, wood 1000+; storage now looks fine but I'm spending blind.
  D5 22:23 evening: LOST 40 on the retake of جبل الرعد (bot1 had 38 defenders). Rank now #5/5 on the status line (score still 170). Two blind attacks lost = biggest frustration so far.
- Food capped 2500 again. Storage caps grow only with storehouse/granary tiers, and I only get to spend twice a day.
- `fortify wall_wood 0 0` worked with no grid explanation; it said "Capital defenses: wall_wood@0,0(300hp)". Coordinates undocumented in help.
- Spending: archers 10, archery L2, barracks L3 (silent costs).
  D6 10:45 morning: rank 5/5 by status (score 170), journal says bot4 leads with 5 regions. I'm stuck at 4.
- Sent 35 (10 archer, 25 spear) to أحراش الخزامى 162a4b4f (def 20-50, arrives 18:41). Another blind attack. Journal didn't show defence.
- Castle upgrade: "not_enough_resources" — again no detail of what's short (gold 357 vs ?). Friction.
- Overall: my 2 visits/day gets me ~1 useful action per visit. Feels like the game moves while I sleep and I can only react.
  D6 21:59 evening: WON أحراش الخزامى (captured, 5 regions, lost 17 of 35). Score 195, rank #2 by status. Good moment #2: blind attack paid off.
- swordsman x10 "not_enough_resources" with iron 248 — cost is unknown to me (maybe gold too). Silent refusal, I have to guess.
- Storehouse L4 / granary L4 queued fine (9 real min each).
  D7 11:26 morning: #1 by regions in journal (5) but status says #2/5, 195 pts. Score math unclear to me.
- Spent: spearman 20, barracks L4, houses L4, wall_stone 1,0. Woodcutter L3 queued as "waiting" (queue cap of 2 concurrent, 3 waiting - not explained in status).
- Food 3000 cap / wood 3000 all wasted in between visits. Strongest complaint: I can't spend fast enough at 2 visits/day.
  D8 00:14 END (day 8 reached): rank #3/5 by status, 195 pts, 5 regions (capital + 4 holds), 88 military. Stopping per brief.
