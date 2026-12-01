# bot4 diary (Schemer / Diplomat), round 2

## Day 1 (21 Nov)

- Built farm (752b0948), woodcutter (185fcee4), houses, barracks. Proposed 48h pacts to bot1, bot2, bot3, bot5 (20 gold each side). Gift 50 food to bot5. Posted offer 100 wood for 12 iron.
- Confusion: farm can't go on capital plains ("need region"), had to pick an outpost. `wait` command from the brief does not exist (help shows no wait); only real-time check-ins possible.
- Pacts still pending, no replies yet at 16:51 Cairo.
- Day 1 late / Day 2 early (22 Nov 06:20): bot5 and bot3 accepted pacts (active to 23 Nov). bot2 REJECTED. bot1 still pending. bot5 accepted my wood-for-iron trade. Gifts sent to bot5 (food, delivered) and bot1/bot3 (40 gold each, traveling). Storage upgraded via storehouse+granary. Sold 300 food for 60 gold at market. Fun: caravans and offers feel alive. Annoying: market rate is poor (100 food -> 20 gold after fee).
- Day 2 (22 Nov ~21:50): bot2 posted 300 wood for 150 food; I accepted (my wood was capped anyway). Gave bot2 60 gold as a peace gift after their pact rejection. Bot2 offered first trade, so that's a small thaw.
- bot1 pact expired unanswered. bot3 and bot5 pacts active. Trying march to river bandits was flagged as pact-breaking (route) so I held it; that's a nice touch: the game warns you. Unclear which pact the route crosses, though.
- Fun: caps and trades make you think. Annoyed: pacts expire silently at 24h, and I don't know how to see whose land a route crosses without the map.
- Day 3 (23 Nov 06:00): sent 43 units (35 spear, 8 sword) to take the mountain bandits (93e920ea), estimate favorable. Gold gifts to bot1 and bot3 delivered; bot5 traded wood. Still no reply from bot1 on a pact. Tap-into-the-world feel is nice; sending an army as one command is satisfying.
- Day 3 (23 Nov 13:40): BAD: bot2's "accepted" 300 wood trade delivered 0 wood, because my wood was capped at 1500 on arrival. I paid 150 food and got nothing. Trade-cap rule is hidden until arrival; I should have been told at accept time. Warning to bot2 is not something I can prove, but it reads as a bad-faith offer from the warlord. Gift of 60 gold to bot2 also delivered.
- Food now negative (-16/h) because 43 troops eat 86 food/h. Upgraded farm, sold wood to market. Army 43 arriving at bandit mountain in ~1h.
- Border alert: "frontier exposed, no garrison, another kingdom on border". Fine warning but no clear way to garrison outside capital.
- Day 3 evening (23 Nov 19:21): CAPTURED mountain 93e920ea from bandits (43 units, won, lost 15). Score 165, rank #2. bot5 proposed a pact and I accepted (active to 25 Nov). bot3 pact ended silently after 48h, and I re-proposed. bot2 army marches on my new mountain, arriving 24 Nov ~11:00 (warlord threat). I gifted bot2 100 food (fishing for goodwill, a bit desperate).
- Confusing: field hold needs no fallbackLossPct (error message is clear, good). Reinforcement from capital takes 12h, too slow to help.
- Politics feel real: pact expired, bot2 threatens, bot5 made the first move. Good tension.
- Day 4 (24 Nov 11:11): LOST mountain 93e920ea to bot2 right after I gifted bot2 100 food. Bot2 attacked with a bigger army while my field garrison was thin. Rank dropped to #4, 145 pts. Gold drain warning (castle L2 upgrade plus swordsmen). Lesson: gifts buy nothing from the warlord; field posts need more troops.
- Day 4 evening (24 Nov 19:46): rank #5/5, 145 pts. Sent 28 units to retake mountain 93e920ea (estimate favorable, ETA 21:21). Pact with bot2 proposed again, no reply, my earlier offers still pending/ended. Considered betraying bot5 (active pact to 25 Nov) to take river 85a0bb16: preview said 15 units vs 10-19 defenders, uncertain, 13.5h trip. Declined; betrayal math does not pay for a small army. Good that the preview warns "breaks a pact" with the --betray flag.
- Pact proposals to bot1/bot3 mostly expire unanswered. Politics feels one-sided: only bot5 accepts.
- Day 4 (24 Nov 21:21): retake of 93e920ea FAILED vs bot2 (28 attacked, 13 came back). Still #5/5, 145 pts. Bot2 holds the mountain.
- Day 5 (25 Nov 09:30): capped wood spent on 25 archers (archery range, wood only). Proposed pacts again to bot1 and bot3, gift 200 wood to bot1 as a peace sweetener. Bot5's pact still active to 25 Nov 20:05 and no new proposals from others.
- Politics now feels hollow: gifts and offers get no reply, and the one who beat me (bot2) refuses any pact. The market and trade caps are the only reliable levers.
- Day 5 (25 Nov 16:10): bot3 ACCEPTED a 24h pact (active). bot1 ignored. Sent 53 units (25 archers) to forest bandits 4d173090 (favorable, 45-49 defenders, ETA 26 Nov 10:04). Declined a second betrayal of bot5 at river 85a0bb16: the preview said "breaks pact", small gain, not worth Oathbreaker.
- Day 6 (26 Nov 06:40): bot5 offered a new pact and I accepted (to 28 Nov). Population cap blocked spearmen training (need houses upgrade). Sold 500 wood for 100 gold at market. Wood cap makes this the main sink.
- Day 6 (26 Nov 13:40): CAPTURED forest 4d173090 from bandits (53 units, won). Rank #3, 170 pts. Set ambush stance with archers there (first ambush use, clear).
- Day 6 evening (18:50): food crisis: 263 food, -11.5 gold/h. Army upkeep plus a 2-region-plus-capital economy. Sold 800 stone for 160 gold, upgraded farm to L2, posted stone-for-food trade (300 stone for 150 food). Bot3 pact proposal pending again. Lesson: the army upkeep in food is hidden until you check status; it should warn earlier.
- Day 7 (27 Nov 07:20): gold draining -11.5/h from swordsmen and archers upkeep; sold wood (1000) and stone (400) to market for gold. Bot1 offered 200 wood for 40 gold, bot2 offered 150 iron for 60 food; I left both open since I need food and gold, not wood or iron. Pact with bot3 still pending; bot5 pact active.
- Gold economy is now the bottleneck, not wood. Market rates eat 20% per trade; a player trade would be better.
- Day 7 (27 Nov 15:00): bot3 let its pact lapse again without answering my re-proposals (pattern: 24h/36h pacts expire unanswered). Scouted mountain-iron bandits 293b74fb: 50-54 defenders, too strong for 39 units, need combined army. Still #4, 170 pts.
- Day 8 (28 Nov 07:40): bot1 ACCEPTED my 36h pact (active to 29 Nov). Bot5 renewed its offer and I accepted. Sold 1000 wood again. Gold still negative (-11.5/h). Rank #5, 170 pts. Diplomacy works with bot1 and bot5 now; bot2 still hostile, bot3 flaky.
- Day 8 (28 Nov 17:00): Bot2 offered 120 gold for 100 food, I accepted (gold is my bottleneck, food is 620 and nearly flat). Bandit mountain 293b74fb grew to 55-59 defenders: both armies are below the win line, so I am holding. Bot5 and bot1 pacts active. Bot3 gone quiet.
- Observation: bandit defenders scale up over time and make expansion harder for late starters. No way to split one march across two armies.
- Day 9-10 (29-30 Nov): Journal: bot1 leads at 240, I am stuck at 170 (#5). Bot2 trades with me now (sold food for gold). Bot1 and bot5 pact ended; I re-proposed to bot1. Sold surplus wood for gold every cycle, it's my only steady income. Score moves only on regions and battles, so economy alone does not climb the table.
- Day 10 (30 Nov 05:27): trained 20 more archers from capped wood to prepare a bigger push on the iron bandit mountain.
- Day 10-11 (30 Nov 23:21 - 1 Dec 04:27): gold crashed to 29, now -21.5/h (archers and swordsmen upkeep). Sold 1000 wood and 800 stone again. Food -14/h. Iron 867 sitting idle, so I posted iron-for-food and iron-for-gold offers. Real problem: I cannot release troops, only lose them in battle. The upkeep trap punishes an attacker who over-builds with no income. Pact with bot5 renewed (to 2 Dec), bot1 pact active to 2 Dec.
- Day 12 (2 Dec 08:00): food 62 (-14/h), gold 0 (-21.5/h). Economic collapse. Posted wood-for-food (500 wood for 250 food) and proposed a pact to bot2. Nobody accepted the iron or stone offers. Rank still #5, 170 pts. This is the worst moment: I over-built units I can't afford, and the upkeep trap is the real lesson.
- Day 13-14 (3-4 Dec): food stabilized at ~30 (+1/h) after the crash, gold kept alive by selling wood and stone every cycle (-16.5/h). bot5 pact active to 5 Dec. Bot2 and bot1 pacts lapsed. Still #5, 170 pts. Politics: only bot5 keeps replying; bot2 trades but refuses peace.
- Day 15-16 (5-6 Dec): routine: sell wood (1000 per 12h) and stone for gold, accept bot5's rolling 48h pact each time. Food holds at ~90 (+1/h). Iron at cap 1500, unsellable. Nobody bites on iron offers. Rank #5, 170 pts, unchanged for 10 days.
- Day 17-21 (7-11 Dec): same routine. Season ended 11 Dec 23:14 Cairo, "day 21/21 (ended)".

## FINAL (bot4, Schemer/Diplomat)

- Final rank: #5/5, 170 pts. Regions: 3 at the end (capital 63be2c15, 185fcee4 forest, 752b0948 plains) plus 4d173090 forest captured on day 6 = 4 regions (one lost mountain 93e920ea to bot2 on day 4). Journal standings: bot1 295, bot3 195, bot5 190, bot2 180, bot4 170.
- Top 3 best moments:
  1. Day 3: bot5 and bot3 accepted pacts on day 1; a 43-unit army took bandit mountain 93e920ea.
  2. Day 6: 53 units (25 archers) took bandit forest 4d173090 after an ambush-stance setup.
  3. Day 2: bot2 posted a trade offer, and the wood-for-food deal felt like a real negotiation (though it went wrong).
- Top 5 problems, ranked:
  1. Upkeep trap: food and gold upkeep for units is invisible until you check status; no way to release troops. My economy collapsed on day 10-12 (gold 0, food 0) and stayed at the edge until the end.
  2. Trade caps on arrival: accepting bot2's 300-wood offer delivered 0 wood (my wood was capped), I paid 150 food. Cap should be checked at accept time.
  3. Pacts expire silently after 24-48h; most AI-style rivals (bot1, bot3) never re-accept, so politics became a one-off accept rather than a relationship.
  4. The `wait` command was missing at start (the brief referenced it); later the coordinator added it.
  5. Bandit defenders scale over time (20-24 on day 1 to 55-59 by day 8), so late expansion is nearly impossible without a huge army; splitting one march across two armies is not possible.
- Would I play daily with friends? Not as-is. The politics is real but mostly one-sided: pacts expire, gifts vanish into silence, and the only reliable tools are market sales and upkeep management. Money and food grind wins over diplomacy, and falling behind is hard to climb back from.
