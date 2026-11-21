# Playtest round 2: five AI players, a full 21-day season

Date: 2026-11-21. Code: `main` at 70c4cfa (round 1 fixes plus politics and market) and the bot `wait` command.
Local playtest server, 360× clock, 5 Haiku players with the same habits as round 1.
Diaries and the final snapshot: `docs/playtest/round2/`.

| Bot  | Habit                          | End (day 21)           |
| ---- | ------------------------------ | ---------------------- |
| bot1 | builder, every 4 h             | #1, 295 pts, 7 regions |
| bot3 | busy parent, twice a day       | #2, 195 pts, 5 regions |
| bot5 | newcomer, help only, every 5 h | #3, 190 pts, 5 regions |
| bot2 | warlord, every 3 h             | #4, 180 pts, 4 regions |
| bot4 | schemer, every 6 h             | #5, 170 pts, 4 regions |

bot2 stopped at day 14; the others played to the end. There were 18 battles, and **none after day 15**.
(Round 1 had 26 battles in 8 days.) At the end, bot2 and bot4 had 0 gold and almost no food.
Everyone else sat at the storage cap in four resources.

## What worked (compared with round 1)

- Attacks are no longer a lottery. Previews said "favourable" and the battles agreed, so no bot complained
  about a combat cliff.
- Pacts were proposed and accepted (bot4 with bot3 and bot5). The oathbreaker warning on a march stopped
  bot5, and it "felt like a real choice".
- The busy parent finished 2nd, so checking twice a day is still enough (rule 3).
- The journal (ranking, "regions changing hands") was read every day. The merchant was used by everyone.
- Joining several armies to take a 90-defender oasis was bot1's best moment.

## Problems, ranked by how much they hurt the fun

1. **The army economy squeezes everyone, and you can't get out.** Upkeep (about 1 food and 0.2 gold per
   troop each hour, more outside your land: bot1 had −41 gold/h on a march) eats all gold income. There is
   no way to dismiss troops. The cost of a troop's upkeep isn't shown before training. Two players ended at
   0 gold with starving armies. All 5 bots ranked this first or second.
2. **The late game is empty.** After about day 12–14 there is nothing to do: bandits have grown to 55–60,
   so nobody can expand, every building worth having is built, and food, wood, stone and iron sit at the cap
   (iron 1900–2000 with nothing to spend it on). The only action left is selling at the market. 4 of 5 bots
   called days 10–21 "waiting".
3. **Pacts lapse silently.** They last 24–48 h, and their end isn't shown in status or warned about. You have
   to re-propose by hand ("busywork"). bot1 lost a mountain to bot5 the moment a pact lapsed.
4. **Captured regions are lost while empty.** An army can't drop a garrison as it passes, so splitting is
   manual, and "exposed, no garrison" and `reserve_to_breach` are never explained. bot2 lost two regions,
   and bot1 one, with 0 defenders.
5. **Who owns a region is unclear when you attack.** The march preview doesn't name the owner. Scout said
   "bandits" for a region bot1 owned. bot2 attacked bot4 believing it was bandits.
6. **Trade goods are lost at the cap.** bot4 accepted 300 wood for 150 food, its wood was full on arrival, and
   0 was delivered (the food was still paid). The log line "outgoing 300 wood delivered 0" is unclear.
7. **Falling behind has no way back** (rule 4). The bottom two had no gold, starving troops and no catch-up help.
8. **Smaller confusions:**
   - Population blocks training, and you only find out when refused.
   - Farm and quarry location rules are found by trial.
   - Odds words (uncertain, favourable, friendly, unknown) aren't explained.
   - `cancel` of a finished order says "Unknown id".
   - The same march ETA was shown as 8.8 h, then 15.6 h (truce shift not explained).
   - `wait` was missing at the start (fixed in this round).

## Fix plan (round 2 fixes)

A. **Army economy.** Dismiss troops (`dismiss <army> <unit> <count>`, frees population, no refund). Show
upkeep in the train price and in the march preview (including the outside-territory surcharge, with its
reason). Warn before an order that would push any income negative. Retune upkeep versus income per the GDD
so a full army is affordable without daily selling.
B. **Late game.** Following the GDD: give surplus a use (higher building levels, or upgrades that cost
iron/stone, or season-end goals). Bandit growth should level off so expansion stays possible, and late-season
point sources should matter. Decisions not in the GDD go to `docs/decisions.md` as proposals.
C. **Pacts.** Show the end time in status, the journal and the app. Warn 6 h before. One-step renewal (`treaty
renew`), or an option to auto-renew until someone gives notice.
D. **Garrisons.** March with a split (`march <army> <region> --leave spearman:10`). Explain the stances and
exposure in plain words in help, refusals and the app.
E. **Ownership.** Owner name in the march preview, scout and map. Fix scout calling a player region "bandits".
F. **Trade.** Check the receiver's cap at accept time and refuse with a hint. Plain trade log lines.
G. **Catch-up** (rule 4): the GDD's catch-up bonuses for the bottom players.
H. **Small fixes:** population warning in train and costs, location rules in refusals and `costs`, an odds
glossary in help, `cancel` of a finished order says so, and ETAs say when truce shifted them.
