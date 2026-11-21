# Playtest round 1 — five AI players, game days 1–8

Date: 2026-11-21. Code: `main` at b8b5326 (M4 steps 1–5 + playtest tooling). Local playtest server
(`docs/playtest.md`), 360× clock, 5 Haiku players with different habits, playing through `pnpm bot`.
Diaries: `docs/playtest/round1/bot1.md` … `bot5.md`.

| Bot  | Habit                        | End (day 8)            |
| ---- | ---------------------------- | ---------------------- |
| bot5 | newcomer, no docs, every 5 h | #1, 220 pts, 5 regions |
| bot1 | builder, every 4 h           | #2, 200 pts, 5 regions |
| bot3 | busy parent, twice a day     | #3, 195 pts, 5 regions |
| bot4 | schemer, every 6 h           | #3, 195 pts, 5 regions |
| bot2 | warlord, every 3 h           | #5, 190 pts, 4 regions |

26 battles in 8 days. Scores ended close (190–220), so nobody ran away, but the warlord, who played
the most, came last because attacks were a lottery.

## What worked

- First bandit capture and the map flipping to your colour (every bot named it a best moment).
- Arrival warnings ("إنذار! جيش جاي") 5–17 h ahead turned defence into a real decision.
- Journal badges ("بطل اليوم", "صدّ مملكة … في …") read like gossip worth sharing.
- The busy parent finished level with the others: twice a day is enough (rule 3 holds).
- Refunds, merging armies on arrival, truce and the 12 h cap worked as designed.

## Problems, ranked by how much they hurt the fun

1. **Combat is a cliff, and you attack blind.** Attacks at about 1.0–1.1× the defence were total
   wipes, with the defender losing 0–5 (e.g. 38→0 vs 37→33, 40→0 vs 33→28, 10 of 10 such fights).
   About 1.7× won. Forest and mountain bandits were almost unbeatable. Map ranges are wide ("20–50"),
   bandit garrisons grow silently, `scout` shows nothing before a first fight, and there are no odds
   before sending. All 5 bots ranked this first or second. **Check the sim for a bug** (whole army
   lost while the defender barely bleeds), then give a pre-march estimate.
2. **Costs and reasons are hidden.** Errors are bare codes: `not_enough_resources` (which and how
   much?), `wrong_location` (which terrain fits?), `castle_level_too_low` (which level?),
   `no_production_here`, `fort_on_building`, `bad_request (stance)`. No price before ordering
   (a troop costs about 27 food, and 10 swordsmen took iron from 303 to 8).
3. **Upkeep is silent and gold collapses.** Gold income fell 20→3/h after training about 30 units;
   at 49–60 units gold and food went negative (−10/h, −38/h) and gold hit 0 with no warning and no
   visible effect.
4. **Nothing to spend surplus on.** Food, wood and stone sit at the cap for days while gold and iron
   starve; there is no market or conversion. Bot2 saw food 1786/1000 after losing a region (cap
   display or cap-shrink bug).
5. **No politics.** Treaties, trade, gifts, embassy and spies are missing. The schemer had nothing
   to do; the only way to deal with a rival is to attack. Breaks design rule 1.
6. **Armies can't be recalled or redirected**, and marches are slow without a preview (archers drag
   a mixed army: 12.4 h vs 3.5 h for spearmen on the same hop; truce stretches ETAs silently).
7. **Outposts fall while you're away.** Captured regions are left empty or thin, there is no
   "this region is exposed" warning, and the `field` stance/placement format is undocumented.
8. **Score is confusing.** Status rank and the journal ranking (by region count) disagree; points
   stay flat, then jump, unexplained. The journal repeats "X beat the bandits" lines.

Note: some of 2, 3 and 6 are already covered by the client (march preview from M3 step 3, step 6
resource breakdown and result lines) but the bots played through the command line, which lacks them.
The fixes must live in the server/shared layer so both the app and the bot CLI show them.

## Fix plan (round 1 fixes)

A. Sim audit: find why near-equal fights wipe the attacker; fix if it is a bug, then tune so 1.2×
is a costly win and 1.0× a bloody draw-ish loss for the attacker, not a wipe. Golden tests.
B. Battle estimate: `estimateBattle` in shared (uses what the player can see) → shown before
marching in the app and `bot march --preview`. Tighter, honest bandit ranges; bandit growth
visible in the range; `scout` gives last-seen or a rough estimate for adjacent regions.
C. Errors with details: every refusal carries `{ need, have, reason, fix }` from the server; the
app and CLI print them in Arabic/plain text. Costs shown in `help`/build menu.
D. Upkeep: show upkeep in status/breakdown; warn when any income goes negative; define what
happens at 0 gold/food (GDD) and show it.
E. Surplus sink: market or fixed-rate exchange (GDD market rules), and check the cap bug.
F. Politics, smallest version from the GDD: non-aggression pacts and resource gifts/trade offers,
with journal lines when they are made or broken.
G. Recall/redirect a marching army (returns home along its path).
H. Exposed-region warning and a default stance for new captures.
I. One ranking everywhere (points), with a "why points changed" line in the journal.

## Round 1 fixes

- **A. Combat.** Audited all 26 persisted battles. In the 38-versus-37 forest loss, a full-strength archer squad fired successive volleys on the approach, the attackers kept moving toward camp, and the default plan had no withdrawal threshold. Open-ground squads now engage nearby opponents, deal less damage per tick, and can withdraw on either side. Golden cases cover matched compositions at 1.0×, 1.2× and 1.7× on plains, forest and mountain.
- **B. Recon and march estimates.** The march sheet and bot show the expected first fight, ETA, and a scenario estimate from the same player-visible intelligence. Neutral reinforcement and live resolution use the same bandit calculation. Scout shows a current bandit range, last-seen information from your own battle, or a rough count at the enemy border.
- **C. Refusals and prices.** The API includes a code, a hint and available requirement details. The game shows an Arabic toast. Bot output includes the shortfall or missing requirement, and `costs` and `help` show prices, times, upkeep and locations.
- **D. Upkeep.** Status and the resource sheet show net income and army upkeep. Notifications cover negative income and projected depletion within 12 hours. Troops lose 5% an hour while food is empty, rounded down with a minimum of one per army.
- **E. Surplus.** The game merchant turns 100 food, wood, or stone into 20 gold or 12 iron after the fee. The server checks the destination cap before charging.
- **F. Politics.** Players can agree to non-aggression, give notice or confirm a betrayal on dispatch. Public offers and gifts send timed caravans. The journal and notifications record what happened.
- **G. Recall.** A recall cancels the outward arrival and schedules a return over the road already travelled. The command centre and bot can recall a marching army.
- **H. Border exposure.** Captured outposts start on hold. Captures near a rival and marches that empty an exposed border get a warning. Bot help includes stance and placement syntax.
- **I. Ranking.** The map, bot and new journals share the points ranking. Journals show changes by points source and group repeated bandit fights.
- **4. Storage.** A capacity decrease settles resources at the old rate, then trims the stock to the new cap. Resource displays label refund overflow.
