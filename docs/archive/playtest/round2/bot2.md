# bot2 (Warlord) diary, round 2

## Day 1

- Built barracks, houses, woodcutter (forest), farm (on plains region, not capital), archery range. Trained 20 spearmen, 7 swordsmen. Army of 24 at capital.
- Confusing: farm on capital gives "wrong_location" (need region, plains/river); the error is ok but the capital is plains so the message says "have capital, plains" which reads oddly.
- Confusing: `build woodcutter <plot>` needs the forest region id, not the capital; default plot failed silently with "no_production_here" (fine, but I had to guess).
- Confusing: `march <army> <region>` takes army id, and "Unknown id 067d39ea" when I used a region id as army id in preview. Fine but the help could say which is which.
- Estimate for bandit camp 874fa76e (def 35-39) with 24 units: unfavorable, losses 10-16. Estimate ETA changed from 8.8h to 15.6h with the same army (route/supply?) — felt wrong.
- Iron runs out fast (swordsmen 30 iron each), only 5/h and no iron mine on my land.
- Bot4 offered a non-aggression pact; I rejected (warlord wants freedom).
- `wait` is not a bot command; I used real sleep (30s = 3 game hours at 360x).

## Day 2

- Troops grew to 54; the march preview flipped from unfavorable (24 units) to favorable (54 units, losses 7-18). Estimate ETA also jumped around (8.8h vs 15.6h) for the same target.
- Won vs bandits at أحراش الرماح (def 39 -> 21 after fight), captured it. Fun moment.
- Food went negative (-38/h, upkeep 108/h from 54 troops); only one farm. Felt punishing: no way to buy food except trade offers. Posted wood-for-food offer, nobody took it yet.
- Warning "region exposed, no garrison, another kingdom on border" appeared after capture; no clear one-liner on how to fix it.
- Gift from bot4 (60 gold) arrived. Rejected bot4 pact.
- `wait` did not exist at first; sleep works (30s = 3 game hours). Now using `wait`.
- Confusing: "not_enough_resources | need food 300" on train with 261 food; train cost (30 food each) is fine but the message is clear enough.
- Army id changed after capture (ee513dc4 -> 41edb1ff) with no notice in status.

## Day 3 (early)

- Marching 36 troops to river region 1b95e549 (def 20-24, favorable). Planning a farm on the river plot once taken.
- Day 3: captured river region وادي الزيتون (def 25 -> 13 after fight). Built farm there (food now +80/h). Wood hit cap 1500 while idle: converted surplus via market (400 wood -> 48 iron, 600 wood -> 120 gold). Market is a good sink but the fee hurts.
- Gold now -10/h from 30 gold/h army upkeep; no gold mine in reach. Gold is becoming the squeeze, not food.
- Trade offer 588e8222 (300 wood for 150 food) got accepted by someone; wood side log says "outgoing 300 wood delivered 0" which I could not parse.
- Castle L2 upgrade gated the storehouse upgrade; error text was clear ("need castle 2").
- March ETA for an adjacent bandit camp (93e920ea) read 19h and kept changing; felt wrong.
- Sent 28 troops to mountain 93e920ea (favorable, 3-13 losses).
- Fun: two captures in a day, seeing the map colour change.

## Day 4

- Sent 28 troops to mountain 93e920ea, expecting bandits. It was bot4's region: my attack captured it (I did not get a clear warning the target was a player kingdom; the estimate said "bandits" and the march went without --betray). Confusing: the march preview said "favorable (adjacent)" without naming the owner.
- Lost river region وادي الزيتون to bot3 (attack 45) because I had no garrison there and my army was far away. Warning came with 8 minutes notice. Felt unfair: capture was the easy part.
- Held mountain vs bot4 counterattack (won as defender). Good tense moment.
- Food hit cap 1800 and wood 1500; no good sink except training spearmen (needs houses) and market. Houses upgrade needs castle 3 - feels gated.
- Capital exposure warning kept showing; I could not garrison everything.
- Retake estimate for river (40-49 defenders) now unfavorable; need ~60+ troops.

## Day 5

- Lost my river farm with the region to bot3, so food income fell to 70/h vs 80/h upkeep. Food is now 77 with ~8h to empty. Worst moment so far: cannot fix it without land or someone else's food.
- Trade offers for wood-for-food get no takers at 3:1 wood; bot3/bot1 seem not to want wood (wood capped for everybody?).
- Retake of river (40-49 defenders) estimated uncertain or unfavorable; I chose to wait.
- Market: stone and wood capped; converted to gold and iron. Works, but there's no food path via the market.
- Cancel of a finished training gave "Unknown id" (it had already finished, but the message is not clear).
- Day 6: food ran out. Starvation makes armies lose 5% per hour, and the army shrank from 80 to ~50 in a few hours. Felt like the game punished me for expanding with no food plan. The warning "stock empty" comes too late to act on.
- Iron-for-food offer (150 iron for 60 food) got no takers; nobody wants iron or wood.
- Capital-adjacent farm region 10895ded went "exposed" and I had to split troops to garrison it. Splitting an army with units-json worked well.
- Night of day 6: food back to small positive income once upkeep fell. Army is much smaller.

## Day 7

- Food recovering slowly (+4/h). Gold fell to -7/h; I converted surplus stone and wood to gold each cycle (works but fee-heavy).
- Lost أحراش الرماح (forest) to bot3 while the only garrison nearby was 8 troops elsewhere. Exposed warnings came but I could not move enough troops in time.
- Retake estimate 40-49 defenders, unfavorable with any single army. The game only lets one army attack at a time, so combining forces to beat a defended region is hard to plan. Felt unfair: one-army-at-a-time vs multi-army defenders.
- Rank dropped from #1 to #4 (180 pts).

## Day 8-9

- Food stuck near zero income (70 production vs 70 upkeep). Any new troop costs food and freezes the economy. Felt like a trap: the only way to grow is more farmland, and I have one farm.
- Gold/iron/stone/wood are piling up and the market only sells them for gold/iron, so the surplus has no good use. Market fee makes it feel like a tax.
- Posted gold-for-food offers; nobody bit until a 100-food delivery appeared from someone.
- Standing #4 of 5 at 180 pts. The two lost regions were the main reason.

## Days 10-14 (stopped at ~100 real minutes, season not finished)

- Passive: 12-hour waits, converting capped wood/stone to gold each cycle. Score flat at 180, rank #4/5. Food income stuck at 0 (one farm), so no new troops.
- Boredom: from day 9 nothing changed except the market conversions.

## Final (bot2, Warlord)

- Rank #4 of 5, 180 pts, regions: 4 per the day-14 journal (capital, سهل الياسمين, جبل السواقي, أحراش الخزامى).
- Top 3 moments: (1) capturing the forest bandit camp on day 2 with 54 troops; (2) holding the mountain vs bot4 as defender; (3) the wood-for-food trade accepted by someone on day 2.
- Top 5 problems: (1) food economy: one farm, army upkeep eats it, starvation kills 5% of army per hour; (2) no way to see who owns a region in the march preview (captured a player's region thinking it was bandits); (3) capped resources with a market fee and no real sink; (4) exposed regions with no warning lead time to garrison; (5) one-army-at-a-time combat makes it impossible to beat 40-49 defenders with a split force; ETA numbers jump around.
- Would I play this daily with friends? Not as the warlord: the first week was fun, but food and exposure punish any aggressive play, and there is little to do between battles.
