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

## Round 2 fixes

Items A, C, D, E, F and H. B (late game) and G (catch-up) are left for the next pass; nothing here blocks
them (the retune only touched upkeep and house tax, and every number is still in `packages/shared/src/config`).
Numbers and reasoning are in `docs/decisions.md` ("Playtest round 2 fixes"). Checked end to end on the
local playtest server with two bots.

- **A. Army economy.**
  - `dismiss <army> <unit> <count>` (bot), `POST /kingdoms/:id/dismissals` (server) and a "dismiss troops"
    control in each army card (app). It frees population and upkeep, refunds nothing, and warns about an
    exposed border region.
  - The train price shows hourly upkeep (home and outside), the population room and shortfall, and every
    income that would go negative. The march preview shows the column's upkeep at home and away, the abroad
    surcharge with its reason, the change in your total bill, and the same negative-income warnings. The bot
    refuses an order that turns an income negative unless you add `--yes`; the app button turns red.
  - Retune: only food doubles outside your land (as the GDD says), gold salaries are about half, houses pay
    5 gold/h per level, and armies marching to your own land pay the home price. A full army at houses L3 is
    now affordable at home without selling.
- **C. Pacts.**
  - End time in `status` (with hours left and a warning flag), in `treaty list`, in the app's command page
    and politics page, and in both journals ("pacts ending in 24 h").
  - A push 6 game hours before a pact ends, to both sides.
  - `treaty renew <id>` and a renew button: the first side asks, the partner completes it (same duration, fee
    each); a lapsed pact is renewed by a fresh offer. Migration `20261121071358_pact_renewal.sql` adds the two
    columns. Auto-renewal is not built: the GDD fixes a pact's duration, so it is a decision for the owner
    (proposal in `docs/decisions.md`).
- **D. Garrisons.**
  - `march <army> <region> --leave spearman:10` keeps troops at the start region. `--drop <region>:spearman:5`
    leaves a garrison in one of your own regions the road passes (own short march, arriving first). The app
    march sheet shows what stays behind, with an exposure warning, and has a "leave a garrison on the road"
    control.
  - Plain-words glossary in bot help, in refusals (garrison rule and stance errors now list the options) and
    in the app: stances `hold`/`delay`/`ambush`, `reserve_to_breach`, the reserve, and "exposed".
- **E. Ownership.**
  - Scout, march preview and the bot map name the holder right now: your own land, "PLAYER kingdom X",
    bandits, or empty land. Fort stops on the road name the owner too.
  - What went wrong with "scout said bandits": no server mismatch was found. The bot printed the estimate
    kind ("adjacent"), not the holder, and a region can change hands while your army is on the road. The
    server now tells you at arrival when the target's holder differs from the one you saw when you sent it.
- **F. Trade.** Accepting an offer or sending a gift checks the receiver's storage at the projected arrival
  time and refuses with `trade_receiver_full` and a hint, so nothing is lost on arrival. The trade list and
  the arrival notice say plainly what arrived and what was lost, and why.
- **H. Small fixes.**
  - Population shortfall in `train` and `costs` (the bot's `costs` also shows your room when the server is
    up) and in the app's training card.
  - Location rules in `costs` and in build refusals, in plain words ("Farm: build in an outer region, never in
    the capital, on plains or riverbank").
  - Odds-word glossary in bot help and in the march preview.
  - `cancel` on a finished order says it already finished (server `order_finished`, bot lookup by id prefix).
  - ETAs split "hours on the road" from "hours of night truce". The 8.8 h versus 15.6 h in bot2's diary is
    that: the same trip started at night waits 8 h for 09:00.

What was not checked: the Phaser screens were type-checked and their data paths were tested, but not looked
at in a browser or on a phone (the Arabic text needs a real phone, as always). Round 3 of bot play has not
been run against these fixes.

## Round 2 fixes, pass 2 (B, G)

Items B (late game) and G (catch-up). Reasoning and the proposals the GDD leaves open are in
`docs/decisions.md` ("pass 2"); every number is in `packages/shared/src/config/lateGame.ts`. Migration:
`supabase/migrations/20261121073511_late_game_catch_up.sql` (table `citadel_hours`, column
`battles.vs_leader`, and the phase and citadel events for seasons already running).

- **Great Citadel.** It is the map's centre castle. From day 8 an hourly event pays its holder 1 point (2 in the
  last 3 days). Its garrison weakens 8% a day to 35% of 390 (137), so about 250 troops can take it from day 14.
  Status, the map listing, the journal, the region card and the score help all say whether it is sealed, open
  or held, and by whom.
- **Phases.** Expansion (days 1-7), Contest (8-14, citadel opens), Endgame (15-21, double citadel points in the
  last 3 days). A journal line and a push mark each change; status shows the phase and the hours to the next.
- **Bandits level off.** +1 spearman a day for 3 days instead of +2 for 7. A middle-ring camp stays at about 44,
  which a mixed 50-man army beats (tested with the sim).
- **Catch-up.** The bottom group (3, or a third of a small season) builds 25% faster and trains 15% cheaper,
  automatically, and every screen says so. The leader sees that a win against them counts x1.5 battle points;
  attackers see it in the march preview and the region card.
- **Surplus sink.** The blacksmith is buildable: +2% damage per level to all your troops, paid in wood, stone
  and iron.

Checked on the local playtest server with 3 bots, advancing the clock: day 1 shows "sealed, opens in 168h"; at
day 2, after bot1 took a bandit region, bot1 was "LEADER" and bot2 "CATCH-UP" and a blacksmith took 3 min for
the leader and 2 min for the bottom player; day 8 showed phase 2, the citadel "open, about 358 defenders", and
the journal had the phase line; at day 19 the phase was 3, the citadel pointed at 2 points/h with 137
defenders, and the middle-ring camps stood at 40-44 (they were 55-60 in round 2).

What was not checked: no bot could take the citadel (it needs about 250 troops), so the hourly points are
covered by the server tests (a held citadel pays 1/h, then 2/h, once per hour) and not seen live. The Phaser
screens were type-checked, not looked at in a browser or on a phone. The leader bounty is tested at the score
and database level, not through a live fight against the #1 player. Round 3 of bot play is still to be run.
