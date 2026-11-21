# bot5 diary (THE NEWCOMER)

## Day 1

- Read help. Built houses (capital), farm + woodcutter (regions), barracks (capital), queued 5 spearmen. Scouted a neutral forest.
- Didn't understand: farm/woodcutter/quarry need a region, not capital ("need region, plains, river"). Fine once the error told me.
- `wait` is not a command ("Unknown command wait"), even though the brief lists it. Time just moves as I type. Had to just keep checking status.
- Message that helped: "wrong_location | need region, plains, river" told me exactly where to build.
- Fun: the clock jumps fast; food/wood go up on their own.

## Day 1 (cont) / Day 2

- Day 1 evening: storehouse + archery range, 15 spearmen total. Accepted bot4's non-aggression pact (pact message was clear: "48h, 20 gold per side"). Accepted bot4's trade (100 wood for 12 iron). Got a 50 food gift from bot4 too, nice.
- Used market (food -> iron, 100 food = 12 iron). Market list says "100 food/wood/stone -> 20 gold" which I didn't understand at first (is it per 100 or ...?). Took the command "market food iron 1" after "need sell, buy" error.
- Tried `market gold stone 1`: rejected, gold can't be sold. Didn't know that. Wish the market line said which resources can be sold.
- Preview of attacks: 15 spearmen vs bandits mountain 20-24 said "unfavorable, possible losses 8". Newcomer would not attack that. Trained 8 archers to try.
- Journal at "day 2" still showed day 1 content. Confusing.
- Truce turned on at 01:00 Cairo. Message "truce yes" in status is clear, but I didn't know what truce meant for me until now.
- Fun: the trade arriving 14h later with "2 hops" was surprising. Caravans felt alive.

## Day 2 (late) / Day 3

- Learned `wait` exists now (coordinator note): `wait 5` = 5 game hours, about 50 real seconds. Before that I was polling status and it felt like spam.
- Upkeep surprise: army of 23 cost 46 food/h while farm gave 24/h. Status showed "Army upkeep/h: 46 food" but I only noticed it after food stopped rising. Would have liked a warning.
- Castle L1 -> L2 blocked storehouse upgrade ("need castle 2 | Upgrade your castle first") — clear message, I did it.
- Attacked bandits at river valley (وادي الخزامى) with 23 troops: "uncertain, possible losses 4-12". Won, lost 10, captured it. Battle text: "نصر!" and "الإقليم مكشوف ... سيب حامية" — the exposed warning was useful, but I didn't know what a garrison was.
- Trades with bot4 arrived ~14h later. Good, felt real.
- Resources capped at 1000 food/1500 wood while I was waiting; spent on farm, storehouse L2, barracks L2, spearmen.
- Fun: the victory message. Not sure what "reserve_to_breach" in status means.

## Day 3 (late) / Day 4

- bot1 offered a pact; I accepted (the "عرض عدم اعتداء" alert with 48h was clear). bot4's pact expired and I was told "العهد انتهى" — I didn't know pacts had an end date until it popped. I proposed a new one, bot4 agreed. Pacts felt like the first real politics.
- Rank went #1 -> #2 (165 pts) after I took more land. Didn't know why points jumped; probably land. The journal says who took what, which I liked.
- Filled caps: spent 1800 food, 2000 wood on archers, archery L2, houses L2 (msg: "السعة زادت 40 جندي" — nice, I understood that one).
- Didn't understand "reserve_to_breach" garrison rule. Everything else in status is readable.
- Fun: "bot2 took bandit land too" in the journal — felt like a race.

## Day 4 (late) / Day 5 / Day 6

- Got `wait` working via the coordinator note. Big time saver. Background chunked waits sometimes take a while, but fine.
- Took mountain region (جبل الزيتون) with 36 troops, "favorable (adjacent)" estimate. Lost 19, won. Army now 26 sitting there with a "exposed, put a garrison" warning. I didn't know how to garrison a region; "field" command help text is too long for a newcomer.
- Mistake of mine: piping `march ... | head -1` swallowed the output; I didn't know whether the march was sent. Status showed it wasn't; I resent it. Command output should say clearly "sent" vs "preview".
- Pacts keep ending (bot4 twice, bot1 once). Each end message is clear. Re-proposing works; "pact_exists" error told me to resolve the pending offer first. Good.
- Score 190 pts, #2. Resources capped again; I keep spending on troops and upgrades. The game gives me plenty to do but feels like I'm mostly spending capped stock.
- Fun: "نصر!" message after the mountain. Still don't understand upkeep vs. army size deeply; food is now 111/h.

## Day 6 (late) / Day 7 / Day 8

- The mountain I took on day 5 was actually bot1's (report: "won as attacker vs bot1"). The map and scout said "bandits" before. I didn't understand why the scout was wrong; the battle label cleared it up but too late.
- Good: the march to a pact partner's land warned me "This march breaks a pact and marks you Oathbreaker for 72h. Confirm with --betray." I didn't confirm. Clear and it scared me off. Nice.
- Pacts ended again (bot4, bot1). Re-proposed both; pending now.
- Stone and food capped; upgraded castle L4 and houses L3 to spend. Houses message "السعة زادت 40 جندي" again worked.
- Not sure what the day "journal" shows for me vs others. It lists "أقاليم غيرت إيدها" which is nice for the group chat.
- Fun: the oathbreaker warning. Least fun: capped food and stone on every check-in.

## Day 8-10

- Pacts with bot4 and bot1 cycle every 48h; I re-propose each time. Works, but I'm now constantly re-doing the same two commands. Would be nice if the pact auto-renewed or asked "renew?".
- Army of 60 (40 spearmen, 20 archers) sitting at capital for 3 days. I didn't know what to do with it. Upkeep kept eating food.
- Journal day 9: bot1 at 240 pts, #1. Its line list is the best part of the game for me, I read it every day.
- Didn't understand how points are scored beyond regions and wins. "+20 regions, +5 wins" in the journal helped.
- Real-time: waiting 12 game hours takes ~2 min. Time felt fine.

## Day 11-13

- Army upkeep grew to 99 food/h and 19 gold/h with 99 troops in total; food production only 51/h. I can't see a way to disband or reduce troops, so food just drains. Problem for a newcomer: nothing told me this would happen until the number was already bad.
- Gold went from 1300 to 500 and is now at 1/h. Gold income is zero because the gold mine isn't mine. Didn't get a warning before gold bottomed out.
- Accepted/re-proposed pacts again. bot1 offered a 72h pact this time (new length), I accepted.
- Journal day 11: bot1 took oasis; bot4 and bot1 pact. Still don't know how the rankings are scored past 190 pts (I'm #2 or #3).
- Castle L5 upgrade was a big moment: the "تقدر تطوّر مباني أكتر" line made me want to keep upgrading.

## Day 14-17

- Food, wood, stone, iron all sit at cap for days. I stopped spending because nothing I could build helped; the game gave me no new targets to aim at. Feels like I'm idle.
- Gold keeps near zero income (1/h) while my army costs 19 gold/h, which I didn't understand until the total went down. No warning when gold hit zero.
- Pacts: bot4 and bot1 keep ending and I keep re-proposing. Feels like a chore. Mostly accepted fine.
- Journal: day 13 bot3 took land from bot1. I'm not at war with anyone; I feel like a spectator.
- Didn't understand whether being #3 with 190 pts matters for anything beyond the ranking line.

## Day 18-21 (season ended)

- Season ended at day 21 (ended). Final: #3 of 5, 190 pts, 5 regions (capital, سهل الأرز, غابة الأبراج, وادي الخزامى, جبل الزيتون). Final ranking from the day 21 journal: bot1 295, bot3 195, bot5 190, bot2 180, bot4 170.
- Last warning at the end: "غابة الأبراج is exposed, no garrison, enemy border". I never understood garrisons, so I never fixed it.

## FINAL

- Rank/points/regions: #3, 190 pts, 5 regions (one of them a captured pact-partner's mountain).
- Top 3 best moments:
  1. Winning my first battle and the "نصر!" message with the river valley capture.
  2. Journal lines ("أقاليم غيرت إيدها") and the daily rank list; I read it every day.
  3. Oathbreaker warning on the march that would break a pact: it stopped me cold and felt like a real choice.
- Top 5 problems (ranked):
  1. Army upkeep was invisible until it hurt: 99 food/h and 19 gold/h, with no way I could find to disband or shrink the army. Gold drained to ~1/h.
  2. Garrison / exposure rules were never explained; "reserve_to_breach" and the WARNING for exposed regions left me guessing.
  3. Pacts expire every 48h and I had to re-propose constantly. Feels like busywork.
  4. Resources capped for most of the season; I had nothing meaningful to spend on after the early builds.
  5. Scout said "bandits" for a region that actually belonged to bot1; ownership wasn't clear on the map when I attacked.
- Would I play this with friends daily? Not as is. The first days were fun (building, a first win, pacts and trades with bots), but from day 5 on my actions were mostly re-proposing pacts and waiting. I'd want a clearer way to know what my army costs, a reason to keep acting, and automatic pact renewal.
