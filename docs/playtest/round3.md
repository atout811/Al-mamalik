# Playtest round 3: five AI players, a full 21-day season

Date: 2026-11-21. Code: `main` at d749311 (both round 2 fix passes: army economy, pact renewal, march
splits, ownership, trade cap, Great Citadel, season phases, levelled bandits, catch-up, blacksmith).
Local playtest server, 360× clock, 5 Haiku players with the same habits as before. All 5 played to day 21.
Diaries and the final snapshot are in `docs/playtest/round3/`.

| Bot  | Habit                          | End (day 21)                               |
| ---- | ------------------------------ | ------------------------------------------ |
| bot2 | warlord, every 3 h             | #1, 572 pts, 14 regions, Citadel, 1 vassal |
| bot1 | builder, every 4 h             | #2, 210 pts, 5 regions                     |
| bot4 | schemer, every 6 h             | #3, 195 pts, 5 regions                     |
| bot5 | newcomer, help only, every 5 h | #4, 173 pts, 4 regions                     |
| bot3 | busy parent, twice a day       | #5, 31 pts, 1 region (vassal of bot2)      |

There were 33 battles (18 in round 2), and battles went on until day 21. The Citadel fell on its second
attack on day 21.

## What worked (compared with round 2)

- The late game is alive. Phases, the Citadel and levelled bandits kept the warlord fighting to the last day.
- Pact renewals and trades ran on time between bot1, bot4 and bot5. The trade board felt like real deals.
- Defence fights with real stakes: bot4 held 65 against bot2's 60.
- Bandit previews matched the result every time.
- Dismissing troops was used to escape a food crash.

## Problems, ranked by how much they hurt the fun

1. **The busy parent was destroyed while away** (breaks rules 3 and 4).
   - In one 09:00–21:00 gap, bot2 took two of bot3's regions, then its capital.
   - The rebellion attacked with whatever happened to be in the capital, with no odds preview. It failed twice.
   - Troops bot3 trained as a vassal vanished from its army list.
   - bot3 ended on 31 points and said "no" to playing daily.
   - The GDD says a fortified capital needs 2–3× its garrison to take, and that a vassal keeps its other lands.
   - The diaries show neither held, and the arrival warning was not enough to act on twice a day.
2. **Previews lie about player regions.** For a player region with no fresh scouting, the preview used
   stale "last seen" data and said "favourable, about 0 defenders". The real defence was 45. bot2 lost 32
   units and 8 units, and bot4 lost 24. Bandit ranges were right every time, but player regions were not.
3. **Food is the real wall.**
   - Troops outside their land eat double.
   - Most kingdoms have one plains farm.
   - The market sells food but can't buy it.
   - A 70-unit rally fell to 18 food at −61/h.
   - The population cap (220) blocked training for long stretches.
   - Four bots ranked food first or second.
4. **The leader runs away.** 572 points against 210 for second. The leader holds the Citadel and a vassal
   (+60), and its battle points keep climbing. Mid players' points froze after day 6–10: bandit mountains
   and the Citadel were too strong for them, and the catch-up bonuses didn't change that.
5. **Pacts feel like chores.** Renewal has no reward, offers nobody answers just expire, and two players
   never answered.
6. **Surplus still sits at the cap.**
   - The market is one-way (food, wood and stone into gold or iron) with poor rates (1000 wood for 120 iron).
   - It refused a sale with "need gold 200, have 173" while status showed more than 1900. The message
     seems to be about the destination cap, and is wrong.
7. **Output confusion (bot CLI):**
   - `train` prints "Not ordered" before "Order".
   - Army IDs change after every order.
   - "Captured" a capital, but the old owner still shows as holder.
   - `vassal_capital_locked`, `vassal_garrison_required` and "exposed" (with troops in reserve) aren't explained.

## Fix plan (round 3 fixes)

A. **Absence and capitals.**

- Apply the GDD capital defence (2–3× to take a fortified capital) and check the battle code really
  does it.
- A capital that falls gets a protection window before the next attack, as the GDD's plunder shield.
- The warning before an attack on a capital must leave time for a twice-a-day player (GDD: 3 h
  guaranteed). Check the longest gap.
- Give the defending player standing orders that work while away (GDD "defence mode").
  B. **Vassals and rebellion.**
- Rebellion gets a preview and an explicit army choice.
- Troops a vassal trains must stay visible and usable.
- Show "rebel rage" (+30% for 48 h) and how to be freed, in status and reports.
  C. **Honest previews for player regions.** With no fresh scouting, show "unknown" plus a range from what
  the player could know, never "about 0". The odds word must say "unknown/risky" and the preview must
  show the age of the information. A cheap scout action for player regions, if the GDD has one.
  D. **Food.**
- The market buys food too.
- Farms work in more terrains, or farm levels give more.
- Retune the outside-territory food surcharge.
- Warn before a march would starve the army.
- Population cap growth from houses should keep up with a mid-season army.
  E. **Runaway leader.**
- Make the GDD's "the leader is everyone's target" visible (bounty shown on the map and journal).
- Check that the catch-up bonuses apply to the right players.
- Consider a cap on vassal points or Citadel points per day, written as a proposal in `docs/decisions.md`.
  F. **Pacts.** A small reward for keeping a pact (GDD: trade bonus or reputation if it exists), reminders
  to the receiver before an offer expires, and the auto-renew proposal from round 2 for the user.
  G. **Market and messages.**
- Fix the misleading market refusal.
- Two-way market (any resource for any other, with a fee).
- Stable army IDs.
- Fix the `train` output order.
- Explain the vassal and capture states in plain words.

## Round 3 fixes

The changes run through the server, bot CLI and Phaser. Balance values are in the shared config and
the proposals are recorded in [Decisions](../decisions.md).

- **C. Reconnaissance.** Player-region estimates show unknown odds, public bounds and the latest
  sighting's age, or say that no sighting exists. The stale-zero regression places 45 actual defenders
  in a region with an old empty battle report. Paid border reconnaissance reports a fresh bucket.
  Bandit estimates retain their public ranges.
- **A. Capitals and absence.** Hostile capital marches give 15 game hours of notice. A working
  fortification improves the capital garrison's damage. The 24-hour protection covers assaults and
  siege arrivals, with at least 12 hours of protection after liberation. After 48 hours away, the
  optional standing order fills empty wall and gate positions with available troops.
- **B. Vassals and rebellion.** The capital remains in its owner's kingdom under an occupying
  garrison. The occupier cannot seize the vassal's other regions. Preview the selected rebel force
  before committing it. Hunger and the old rebellion's use of all troops standing at fight time could
  both remove recent trainees. The capital's first 20 vassal troops now survive starvation there, and
  later recruits stay out of a booked fight. A successful rebellion or rescue frees the kingdom and
  grants 30% faster production and training for 48 hours.
- **D. Food.** Farm output and housing capacity rise, the campaign food surcharge falls to 35%, and
  the preview warns when food will run out before arrival. Players can buy food from the merchant.
- **G. Market and messages.** Exchange any two different resources, with a fee. Refusals name the
  missing storage room. An army keeps its ID through movement and return, with a new ID for a split
  column and the receiving army's ID on a merge. The training quote and refusal share one output
  stream. Status, map and reports explain occupation, tribute and exposure in plain words.
- **E. Bounties.** The map and journal mark the leader bounty. Tests check catch-up placement and
  costs. Potential caps on vassal and Citadel points are proposals.
- **F. Pacts.** Unanswered offers prompt the receiver before expiry, and both parties earn a small
  gold reward for keeping an agreed term. Auto-renew remains a proposal.

Checked on the local playtest server with three bots and manual clock advances. An unscouted
capital showed unknown odds and a 15-hour warning. The first attack created a vassal that retained
both outposts. It trained an army, previewed its fight against the occupation garrison, rebelled and
was freed. The CLI also bought 320 food for 100 gold, reported destination storage room, and printed
the training quote before the refusal. A real-phone check and another full 21-day season are pending.
