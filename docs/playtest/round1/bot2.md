# bot2 diary (warlord)

D1 09:05 start: 3 regions (capital, أحراش الرماح, مرج العنبر). Queued barracks, houses in capital.
CONFUSION: `build farm` with capital as default -> "wrong_location" (no reason why, I guessed; farm worked on plot 54078ff8). Quarry on a region I don't own -> "not_found" (no hint which regions are mine).
FRICTION: each bot command costs ~10-20 game min of clock while I type, so the clock moves faster than my decisions.
D1 15:10 trained 10 spear + 5 sword (iron went 190->44, swords cost iron; not explained anywhere I saw).
D1 15:40 marched 15 (10 spear, 5 sword) at bandits جبل العقيق (map said def 15-30). ETA 5.8h. Did not scout first (scout shows nothing until a fight).
D1 21:18 BATTLE: lost all 15 (attack 15->0), bandits 24->24 (zero losses?!). Scout now says 7 archer, 17 spearman.
BUG?: defender took zero losses while attacker was wiped. Report gives no reason, no log summary. Huge frustration: 2 days of economy wasted.
D2 00:41 trained 15 spear + 10 archer (archers cost gold, spear cheap). Military 25 by 05:11.
D2 truce 01-09: could not march. upgrade castle L2 OK (4 min). `build storehouse 54078ff8` and `build barracks 54078ff8` -> "wrong_location" with no reason. Probably only capital takes non-farm buildings, but the rule is not in help.
Share-link replay: browser can't reach 127.0.0.1:5180 (client not running), so I can't watch battle replays.
D2 09:53 marched 25 at وادي الشفق (river, def est 15-30). 14:10 WON, captured it, lost 7 (attack 25->18). Good moment: first clear win and the army seemed to matter.
D2 18:26 Second march from outpost (9a2686d4) to 54078ff8 ETA 15.9h (archers slow army; route via capital). No way to see or reroute the ETA beforehand in `march` output. Friction.
D2 Swordsmen cost ~25 iron each: 8 swords = not enough resources at 174 iron. Iron is the bottleneck, and no mine in my land yet (iron deposits are all in 60+ def regions).
D2 Also bot4 lost at جبل العقيق the same day, so bandits there are tougher than the map's 15-30 hint suggests (24 defenders).
D2 22:43-23:48 armies crawled: 12 units (6 archer 6 sword) took 12.4h from capital to 54078ff8 while 10 pure spearmen took 3.5h. Archers drag the whole army. Not explained anywhere in the UI.
D3 11:20 GOLD went negative: -3/h with 40 troops (was +20/h at start). Nothing told me upkeep was a thing. Balance/confusion. Food hit 1800 cap and wasted.
D3 13:28 merged 40 at 54078ff8, marched to d9c56726 (pasture, def 20-50 est). ETA 18:17.
D3 18:17 WON at واحة الصبار (def est 20-50, actual 37). Captured. Lost 23 of 40. Costly, but won and gained a region. Score 165->210.
D3 20:03 castle L3 cost ~200 gold+stone: gold went 418 -> 202 in 4h. Stone fell 709 -> 268. Spending is fast, income tiny (8/h gold).
BUG-ish: map says b251e580 def 15-30 but I lost 15 there on D1 to 24 defenders. Estimates in map are off.
D3 23:53 spearmen 20 from capital to pasture (2 hops): ETA 15h. Marches are very slow; no faster option. Tedious.
D4 14:00 bot3 "incoming" to my river outpost وادي الشفق (0 defenders) ETA 2.6h. I could not redirect any army in time: nearest army 1.4h away and everything walks slowly. Lost the outpost at 16:35 (bot3 attack 30 vs 0). Real player frustration: no way to garrison an outpost at short notice except walking troops there.
BUG: at 19:59 status shows food "1786.4/1000 (-4/h)" and wood 2000/2000. Stored food exceeds displayed cap after losing the granary/farm region. Confusing.
D4 16:08 army 37 (11 arch 20 spear 6 sword) -> b251e580 mountain, ETA 22:21 (5.8h).
D4 22:21 LOST 37 (all) at جبل العقيق: now bot4 holds it (40 def: 30 archers 10 swords). bot4 attacked the same mountain at the same time. Scout gave nothing before my march; I marched on the old map estimate 15-30. Big mistake, and the map still showed 15-30 for that region. Warlord lesson: scouting needs a fight first.
D5 01:52 truce. Trained 30 spear, 8 sword. Iron 49 now. `upgrade castle` -> not_enough_resources (no cost shown). Garrison at d9c56726 empty (def 0) and bot4 is adjacent.
D5 18:42 LOST 38 (30 spear, 8 sword) at أحراش الخزامى (forest, def est 20-50): attack 38->0, defense 37->33. Third wipe. Bandits lose almost nothing while I lose everything. Something is wrong with the battle sim or the default direct-assault plan. I used no plan JSON (plain `march`).
Overall: all 3 big attacks (15, 37, 38) wiped with the defender barely hurt, except the first 25-unit win.
D6 02:15 food crashed 1000 -> 215 in ~4h at 40 military + 4 regions. Farm only on plains/river; `build farm d9c56726` (pasture) -> no_production_here (good hint), `build farm 7c95c9df` -> wrong_location again. Built granary.
D6 13:48 sent 40 spear at forest 162a4b4f (scout: 12 archer 25 spear). 16:00 WIPED again: attack 40->0, defense 33->28. Fourth wipeout. Forest bandits seem to win every time; the one win was plains/river.
Gold 750 unspent, wood capped 2000 — nothing good to spend on. Upgraded castle L4, barracks L3, granary L2.
D7 27 Nov: rank 5/5, 190 pts, 4 regions. Gold 1018 and food/wood at cap 2000 with nothing to spend on: idle economy in the late game.
D8 02:33 reached day 8 -> stopped. End: 4 regions, 190 pts, rank 5/5 (bot4 leads with 5 regions).
Summary of combat (4 attacks by default `march`, no plan): WON plains river (25 vs 21), WON pasture (40 vs 37), LOST 15 vs 24 mountain, LOST 37 vs 40 mountain (bot4 same tick), LOST 38 vs 37 forest, LOST 40 vs 33 forest.
