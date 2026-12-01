D1 09:06 start. Read help+primer. Capital plains, 2 outposts (woodland forest, plains hold).

- build farm (no plot) -> "wrong_location" with no reason; farm worked when given plot 2071b274. Friction: error doesn't say why.
- queued barracks, houses, woodcutter, storehouse, farm: all done within ~1-2 game h. Good pace.
- train spearman 10 -> 10 min. Typo'd "train archer 0" -> bad_request (count), my fault.
- Quarry needs mountain; none owned. Stone falling (15/h only).
- Expansion: march 10 spear to 737e93f1 (mountain, neutral, def 15-30, adj capital) assault, ETA 4.7h.
  D1 19:40 queued castle L2, houses L2, farm L2 (fine). "build granary" -> "not_enough_resources" with no hint of what's short (friction). Wood hit 21: wood is bottleneck (70/h).
  D1 22:06 BIG LOSS: 10 spear vs bandits at 737e93f1 (listed def 15-30, real fight def 24) -> attack 10->0, army wiped. No partial retreat or warning. Lesson: 15-30 range + "scout" says no info; I should have sent more. Friction: report is one line, no breakdown.
- Spearman batch of 10 costs roughly 250 food + ~200 wood (inferred from status deltas).
- Retrain 10 spear 22:48.
  D2 02:36 truce on. Built granary, upgraded woodcutter L2. "build quarry 2071b274" -> no_production_here (quarry needs mountain; fine but error terse).
  D2 06:51 trained 10 more (30 spear total). Gold piling up (775, nothing uses it yet). Food drop to 22/h while army trains/marches (upkeep?).
  D2 12:42 sent 30 spear to jabal al-ra'd bea3f177 (map said def 15-30). LOST ALL 30 vs bandits (scout later: 17 spear + 7 archer = 24 units). Attack 30->0, defenders "24->18". Second total wipe with nothing kept back. Something feels off: 30 vs 24 should not wipe out with defender losses only 6 power. Bug candidate or hidden multiplier (assault default? spearmen weak in assault?).
- Map range "def 10-25" for that region understated real 24 units. Map range is misleading.
- archery_range built. farm L3 needs castle L3: error castle_level_too_low (fine, friction small).
- Trained 5 swordsman (ok, cost unclear).
  D3 15:42 wood jumped to 1350 after waiting (I had left it idle). Castle L3 queued after wood came in (castle_level_too_low for houses L3 earlier, fine).
  D3 18:15 Economy went NEGATIVE: food -38/h, gold -10/h with ~60 troops (upkeep, plus army away from land). Gold drained 1000 -> 720. Army upkeep is a real pinch and nothing warns me clearly.
  D3 ~23:40 sent 60 units to 737e93f1 (where bandits were, reported 24 units). WON as attacker vs bot5 (region had been captured by bot5): 60->46, defenders 10->0. Captured. Score 140->165. Good moment.
  D4 02:06 quarry built on captured mountain (stone 15/h -> 45/h). Good.
- Mine/quarry plot: "no_production_here" for mine on same region, error doesn't say what the region's terrain allows (I guessed quarry right).
- Army moved 737e93f1 -> bea3f177 (truce on): ETA says 16.6h though the regions are adjacent to capital. Confusing; maybe truce waits plus long route. Unclear.
- Military upkeep is a real tradeoff: enjoyed that deciding size matters.
  D4 10:58 journal: bot3 took jabal al-ra'd bea3f177 (my target), bot2 took واحة الصبار, bot5 took تل الضباب -> I had captured it earlier. Journal lines contradict each other (tel al-dabab shows both bot5 and bot1). Confusing.
- Could NOT redirect an army already marching (no_army: choose a stationed army). No recall command. Friction.
- 21:33 army hit bea3f177 (now bot3's): won 46->38 vs defence 12, captured. Now #1 at 190pts.
- Stone overflowing: 1045 (104/h with two quarries). Gold stuck at ~570 (-10 to +5/h), no gold source; mine on mountain says no_production_here; gold deposit needed.
- Castle L4: not_enough_resources, no cost visible. Hard to plan.
- Food at ~50/h, fine now.
  D5 04:06 truce. Queued 20 spear + 10 swordsmen at once: food 580->280, iron 480->190, gold 580->380. Cost hit hard. Cancelled swordsman order -> refund worked (good).
  D5 10:14 LOST تل الضباب (737e93f1) to bot5 at 00:48 while my army was away: I had moved its garrison out to bea3f177 and left the hill empty. No warning I noticed; the notice came after. Lesson: empty captured regions get taken. Hard to see coming, no command "leave garrison".
- Sent 40 units to retake (scout old: 8 archer, 2 swordsman). ETA 4.7h.
- fortify stone wall & tower worked; "fort_busy" when a second order queued (fine).
- Stone 1680 overflowing; nothing to spend on. Food tight (~20/h) due to troop upkeep.
  D5 16:49 LOST 40 units attacking تل الضباب vs bot5 (def 36 -> 28). Attacker wiped 40->0 again; defender lost 8. Pattern so far: every attacker that lost a fight was wiped to 0, every winner lost ~15-25%. Feels like a cliff, not a fight.
  D5 18:15 bot3 attacked my jabal al-ra'd (bea3f177) with 40: I won as defender, lost 0 (def 38), they lost all 40. So defending is safe, attacking is suicide. Balance issue or bug.
- Trained 10 spear for capital garrison: food crashed 320 -> ~100. Troops cost ~20 food each to train plus upkeep. Food is the real limit; I should have checked before training.
- Stone 2300/2500 and wood 1960 capped and wasted. No sink for stone/wood except walls. Dead resource.
- Gold stuck ~580 with 5/h; no use found yet (castle L4 not affordable?).
- Day 5 end: rank #3, 175 pts, 4 regions. Journal shows bot2 leads with 5.
  D6 09:14 Day 6. Food spend again: 15 spear cost ~400 food (about 27 food each), not counting upkeep. Need to check costs BEFORE queuing. No cost command exists.
  D6 15:xx wood/stone capped (2500) with nothing to spend on. Dead resource; upgrades are the only sink, and they cost gold, which I lack (gold ~250-300, 5/h).
  D6 20:09 Dropped to #4 then #5/5 (4 regions) at 175pts. Others took more neutral land while I sat on walls. Bad.
- "siege" march on a neutral region -> siege_not_foreign. OK, but the error should say siege is only vs foreign regions; I guessed.
- March ETA across truce: 25 spear sent at 22:15 show 12.7h (truce pauses armies 01-09). Had to leave capital empty for ~12h by accident (it was the only troops at home). Lesson: truce makes the ETA huge, and it's not stated.
- Fortify: moat, stone walls, towers all work and are cheap in stone. Good sink but only for defence.
  D8 08:34 reached day 8, stopping. End: #2/5, 200 pts, 5 regions (capital, أحراش الريح, أحراش الفرسان, جبل الرعد, مرج الفرسان). 28 troops left (20 archer, 3 spear, 5 sword) at أحراش الريح. Food 1790, wood/stone capped, gold ~400, iron ~860.
- The last "train spearman 10" hung for 120s and did not seem to queue (military stayed 28). Friction: one command hanging the shell.
- Top problems: (1) invisible combat odds, (2) no costs anywhere, (3) wood/stone cap with no sink, (4) can't recall marches; truce silently stretches ETA; empty garrisons get taken, (5) army upkeep drains food/gold.
- Best: 63-unit win at 1.7x defence; armies merging on arrival.
