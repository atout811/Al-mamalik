# Gameplay and game-design review (2026-11-22)

Reviewer: Claude Opus 5.5, acting as game designer. Scope: the game itself (loop, decisions, pacing, map,
expansion, attack and defence), not only the screens. UI/UX was covered in `docs/uiux-review-2.md`, so this
review cites it rather than repeating it. M6 batch B (capital builder 2.0) is being built on `codex/m6-b-capital`
and is **not** redesigned here. Batch C (capital defence 2.0) is still planned, and §3.5 aligns with it.

How I worked: I read `CLAUDE.md`, `progress.md`, the GDD, the M5 and M6 plans, `decisions.md`, review 2, playtest
rounds 2 and 3 and the M5 demo notes. I read the map generator, the region card, the goal picker, the quick attack,
the site sheet and the region field view. Then I played **bot1 for two game days** on the local playtest server
(6 seats, real clock, advanced by hand) through the bot CLI, and took 9 shots of the real client at 390×844, DPR 2
(`docs/gameplay2/`). The other 5 seats did nothing, so this is a solo opening, not a war.

---

## 1. Verdict in plain words

**What is fun today**

- **Battles you can watch.** Seeing a fight you planned play out is the strongest moment in the game.
- **People.** Pacts, betrayal marks, the journal and the WhatsApp copy are the reason this game exists (rule 1).
  Round 3's bots used trade and pacts for real.
- **The late game.** Phases, the Citadel opening and its decaying garrison kept round 3 fighting to day 21.

**What is not fun, and why**

1. **The first day is dead.** I built, trained and then could not take even the easiest bandit camp:
   - Population sits still at the default settings: popularity 50 gives `+0/h`.
   - Only 20 of the 40 starting people can become soldiers.
   - The nearest camp had 20–24 bandits, and by the next morning it had grown to 25–29.
   - My first region came on **day 2 in the afternoon**, after I found the hidden tax and rations levers in the CLI.
   - A new player gets no win in the first session. Sid Meier's test fails: there is no interesting decision on
     day 1, only waiting.
2. **The land runs out, so the middle of the season has nothing to do.** The map gives each player only **3
   neutral regions**. One is shared with a neighbour, one sits next to the Citadel under 80–120 bandits, and one is
   in the middle. Round 3 showed it: the mid players stopped scoring between days 6 and 10, and ended on 4–5
   regions. After that the only verb left is "attack a friend", which the leader does best. That is the snowball.
3. **Growing your kingdom is not an action.** Taking empty land goes through "attack". The goal picker offers
   plunder and burn, and a tap often lands on a resource site that says "صاحبه: محدش … مفيش حاجة تتنهب" (shot 03).
   The most satisfying moment in a territory game (Civ, Polytopia, Northgard) is your border growing. Here it is a
   side effect of a battle report.
4. **Region defence means nothing.** The region field page (shot 09) is brown boxes with "0" in them. It asks you
   to place troops on posts in a region that usually has no troops. The GDD itself says regions should be "a fort
   level and a garrison only, to keep play light".
5. **Three economies on top of each other:** capital buildings on deposits, region buildings (a farm in a plains
   region) and world sites you staff with people. Shot 08 shows a plains region with a farm _and_ two "مرعى" sites
   with 0 workers. A new player can't tell which one makes the food.
6. **Previews don't help you decide.** The bandit card says "all simulations lost" and "possible losses 10–11" in the
   same breath, and the big red "هاجم بكل جيشي" is still live (shots 02 and 05). The CLI `march` even sent an army
   at "unfavourable" odds without asking.

**Bottom line:** the systems are there (MDA's _mechanics_), but the _dynamics_ they produce are waiting on day 1, a
land grab that ends on day 5, then a one-sided war. The fix is not more features. It is:

- more land, and a clear way to take it;
- a first win on day 1;
- fewer, clearer economies;
- defence that is one choice per region, not a page.

---

## 2. Core loop, daily session and the 21-day arc

### 2.1 The loops (Cook's "loops and arcs", MDA)

| Loop           | Length                   | What the player does                                                                                        | The tension in it                                                                                            |
| -------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Visit**      | 2–5 min, 2–4 times a day | Read the return card, then make 1–3 decisions: build one thing, send one army or settlers, answer one envoy | People as workers **or** soldiers. Food for people **or** for the army. Stone for walls **or** for buildings |
| **Day**        | 24 h                     | 09:00 journal, then a morning plan. Marches land in the afternoon or evening, before truce at 01:00         | Strike before truce, or hold back. Who do I tell in the group chat?                                          |
| **Phase**      | 7 days                   | Expansion, then Contest, then Endgame (exists)                                                              | Land, then borders, then the Citadel and points                                                              |
| **Season arc** | 21 days                  | Rise, war, a title in سجل الملوك                                                                            | Lead, and become everyone's target (rule 4)                                                                  |

**Every visit must offer at least one interesting decision** (Meier): a choice where both options cost something and
the right one depends on the situation. Today a visit is often "nothing finished, nothing to do".

### 2.2 Target day-by-day arc (6–12 players)

| Days  | Phase     | What a normal player is doing                                                                                                           | Regions held (target) |
| ----- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1     | Expansion | First session: farm and barracks. **Settles their first empty land before the evening** and clears a small camp with the starting army  | 3 → 4–5               |
| 2–4   | Expansion | Settles or clears the home wilds. Picks a rare region (iron or pasture). First pact offers to the neighbours whose borders now touch    | 5–6                   |
| 5–7   | Expansion | Races neighbours for the shared frontier and middle regions. First real fights, and first betrayals. The admin cost bites from region 7 | 6–8                   |
| 8–14  | Contest   | The Citadel opens. Coalitions form against whoever holds it. Ruins events (§4) give a daily reason to march. Raids, sieges and vassals  | 7–10                  |
| 15–21 | Endgame   | Citadel points double in the last 3 days. Rebellions and liberations. The journal is all drama                                          | —                     |

### 2.3 Decisions per visit (the "every decision has a cost" check, rule 2)

| Decision      | Option A                              | Option B                          | What it costs                                                          |
| ------------- | ------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| Grow          | Settle empty land (cheap, slow, safe) | Clear bandits (fast, risky, loot) | Settlers are people taken from work. Bandits cost soldiers             |
| People        | Workers                               | Soldiers                          | Each soldier is one less worker, eats food, and some cost gold         |
| Popularity    | High tax for gold                     | Low tax for growth                | People leave or arrive. Shown on the capital crowd                     |
| Border region | Garrison and fort it                  | Leave it light                    | Troops at home are not attacking. A light region invites a raid        |
| Neighbour     | Pact                                  | Attack                            | A pact locks you in. An attack makes an enemy and maybe an oathbreaker |
| Leader        | Join a coalition                      | Grow quietly                      | Shared glory or a safe second place                                    |

---

## 3. The user's six points

### 3.1 Is the core loop fun? (point 1)

Covered in §1 and §2. Three findings come from my own play and the code, beyond the playtest rounds.

**A. Population blocks day 1.**

- At the defaults (normal tax, normal rations) popularity is 50 and people grow by 0 per hour.
- After I set low tax and double rations, growth was `+0.6/h`, so 20 more soldiers would take about 33 hours.
- Starting armies are 0, and the cap allows 20 soldiers.
- References:
  - Schell's _Lens of Visible Progress_: the player must see progress early.
  - Koster: fun is learning. Day 1 here teaches only "wait".
- Fix (brief G2):
  - a starting army;
  - growth at the default settings;
  - a first camp the starting army can beat;
  - an empty land to settle in the first hour.

**B. The map is too small per player.**

- `generateMap` gives 6 regions per player: the capital, 2 start regions, and 3 neutrals.
- The neutrals are the inner region (heavy, next to the Citadel), the middle region (shared) and the frontier
  region (adjacent to two capitals).
- The nearest enemy capital is 2 hops away.
- So the "expansion" phase is about 1.5 uncontested regions long.
- The GDD's own scoring assumes "a normal player with 8 regions", and the map can't give that.
- Fix (brief G1): 8 regions per player, with 2 private "home wilds" and capitals 4 hops apart.

**C. Three economies.**

- Region buildings, world sites with crews, and capital deposit buildings all make the same resources.
- Fix: one rule per place, a user decision (see G7).

### 3.2 The attack cards (point 2)

**Problems I saw** (shots 02, 03, 05, 07, 08):

- **One card for every target.** The bandit, the empty land, the enemy region and the enemy capital all get "هاجم".
  Plunder, burn and siege chips are offered where they make no sense, then refused by the preview.
- **No "what do I win".** The bandit card never says "this makes 50 food/h and is worth 20 points". The gold-mine card
  doesn't say "gold".
- **Odds and losses disagree.** "All simulations lost" sits next to "losses 10–11". The losses are the withdraw-at-50%
  casualties, but they read as "cheap".
- **The red button is live on a hopeless fight**, and the CLI sends at unfavourable odds without asking.
- **No "how many" choice.** It is always "my whole army", from "the biggest army that has a road".
- **Taps land on sites.** A tap on a region opens a site sheet (review 2, S1. Still open: shots 03 and 06).
- **The ETA hides the truce.** "يوصل بعد 18 ساعة" to a region 2 hops away, with no word that 8 of those hours are truce.

**References**

- _Into the Breach_ design postmortem (GDC 2019, Matthew Davis): show the outcome before the player commits, because
  honest previews turn luck into decisions.
- Schell's _Lens of Meaningful Choices_ and _Lens of Triangularity_: a safe small reward against a risky big one,
  side by side.
- Travian and Rise of Kingdoms: one attack screen, with the mission type picked first and the troop count second.
  Lords Mobile: the "march preset" chips.

**Target design: the war card.** The card changes with the target type, and only valid goals are shown.

| Target                  | Header line                             | Goals shown                                  | Primary button                       |
| ----------------------- | --------------------------------------- | -------------------------------------------- | ------------------------------------ |
| Empty land (no bandits) | "أرض فاضية · بتنتج 🌾 +50/س · 20 نقطة"  | none (it is the settle card, §3.4)           | **استوطن**                           |
| Bandit camp             | "قطاع طرق ~25 · الغنيمة ~120 🪵"        | none: capture is implied, plus the loot      | **طهّر الأرض وخدها**                  |
| Enemy region            | "ملك أحمد · بيطلّع 🪨 +24/س · حامية ~12" | احتلال · نهب · حرق (only if a target exists) | per goal                             |
| Enemy capital           | "عاصمة أحمد · سور 2 · حامية ~40"        | إخضاع (vassal) · نهب · حرق · حصار            | per goal                             |
| Own vassal's capital    | —                                       | none (no attack; rebellion is the vassal's)  | —                                    |
| Pact partner            | adds "معاكم عهد لحد …"                  | same as above                                | "انقض العهد وهاجم" (hold to confirm) |

```
┌──────────────────────────────────────────────┐
│ (emblem)  جبل العنبر · ملك أحمد            ✕ │
│ 🪨 حجر +24/س · ⭐ 20 نقطة · حامية ~12 (كشف 2س) │  ← what you win, what stands there
│ ┌────────┐ ┌────────┐ ┌────────┐              │
│ │⚔ احتلال│ │💰 نهب  │ │🔥 حرق  │              │  ← only valid goals, icon tiles
│ └────────┘ └────────┘ └────────┘              │
│ لو كسبت: الإقليم يبقى ليك وحدودك تكبر           │  ← one line per goal, in "you" words
│ ⚔ 30 من جيشك   [كله] [النص] [اللي يكفي]        │  ← how many, 3 presets
│ ████████░░  فرصتك كويسة · هتخسر ~6 · يوصل 5س   │  ← 5-step odds bar
│            (منهم 3س هدنة الليل 🌙)               │
│ [        هاجم ب30 جندي        ]                 │  ← label says goal + count
│ ارسم الخطة ›   ابعت كشّاف (5 🪙) ›                │  ← plan board only for capitals
└──────────────────────────────────────────────┘
```

**Rules (config `WAR_CARD` in `packages/shared/src/config/raids.ts`)**

- **Odds steps** come from the win share of the existing preview samples:

  | Win share | Label         |
  | --------- | ------------- |
  | ≥ 90%     | مضمونة تقريباً |
  | ≥ 65%     | كويسة         |
  | ≥ 35%     | متقاربة       |
  | > 0%      | ضعيفة         |
  | 0%        | خسارة أكيدة   |

  With "خسارة أكيدة", the losses line says "هتخسر لحد ما ينسحبوا (~50%)", and the primary button becomes a
  hold-to-confirm (800 ms) labelled "هاجم برضه".

- **"اللي يكفي"** is the smallest share of the army, in 10% steps, that reaches "كويسة" in the preview. It is hidden
  when no share does. One extra preview call per step, at most 10. The server already has `/marches/preview`.
- **Unknown defenders:** with no fresh scout, the odds bar shows "مجهول" and "ابعت كشّاف" becomes the secondary
  button. This is the round 3 "previews lie" fix, made visible.
- **The truce is shown** whenever the march crosses 01:00–09:00 Cairo.
- **The bot CLI** `march` refuses at "خسارة أكيدة" and "ضعيفة" without `--yes`, for parity.

### 3.3 Player count: 3 up to 20 (point 3)

**How it works now**

- `packages/shared/src/map/generateMap.ts` takes `players` (3–16, `MAX_SEASON_PLAYERS` = 16) and builds one wedge of 6
  regions per player around the Citadel.
- `apps/server/src/services/seasons.ts#createSeason` calls it **when the season is created**, with
  `input.players = seasons.max_players`. Every seat is pre-cut.
- If 8 seats are made and only 5 friends join, the 3 empty wedges stay as weak bandit start slots
  (`UNCLAIMED_START_GARRISON` = 8 spearmen). That is free land for their neighbours, so the map is unfair.
- Already scaled with the count: gold mines (`max(1, floor(P/3))`) and the terrain decks, which repeat to length.
- Not scaled with the count:
  - the Citadel garrison, a fixed 390;
  - the catch-up group;
  - the alliance cap;
  - the season length;
  - the ruins;
  - the map's drawn size.

**References**

- _Catan_: 19 land hexes for 3–4 players and 30 with the 5–6 player extension, so land per player stays about the
  same.
- _Twilight Imperium 4_: an equal home slice per player. Fewer players get a smaller map, not empty seats.
- _Civilization VI_: map sizes grow the players and the land together, from Duel (2) to Huge (12).
- _Neptune's Pride_: the galaxy is set in "stars per player", never as a fixed size.
- _Diplomacy_: variants for fewer players re-cut the board instead of leaving neutral powers.

**Target design: one rule for every count from 3 to 20**

**1. The map is generated when the season starts, from the players who actually joined (a lobby).**

- **Create:** the admin creates a season with a start time and an optional `seats_max` (default 20). No map is
  made yet.
- **Join:** a player who joins a `pending` season gets a kingdom with a name and emblem, but no regions. The season
  card says "مستنيين الموسم يبدأ · 7 لاعبين".
- **Start:** at `starts_at`, or when the admin taps "ابدأ الموسم", the worker event `season_start` runs once (safe to
  retry). It:
  1. counts the joined players, N;
  2. if N < 3, moves the start 24 h later and pushes "مستنيين لاعب كمان" to everyone who joined (up to 3 times,
     then the season is cancelled);
  3. calls `generateMap(N + R, seed)`, where R is the reserve wedges (table below);
  4. gives the N players their wedges in join order with `spreadOrder`, so early joiners are spread out;
  5. sets the season to `active`.
- **Late join:** inside `LATE_JOIN.hours` = 48 after the start, a new player takes a free reserve wedge. They get
  the catch-up bonus for 72 h and the normal arrival protection. After 48 h, or when the reserves are taken, joining
  closes. The total is never more than 20.
- **Unused reserve wedges** are bandit land. Their start regions hold `UNCLAIMED_START_GARRISON` × 3, about 24
  spearmen, and they do not lose their camp reinforcements. Their neighbours gain contested land, not free land:
  each reserve wedge borders two players symmetrically.
- **Why not regenerate the map for a late joiner?** Regions, battles and armies would point at land that moved.
  Reserve wedges keep the map stable.

**2. A wedge of 8 regions per player** (today 6). Angles: θ = the player's angle, h = π/N.

```
ring       at θ−h/2   at θ          at θ+h/2    at θ+h
inner      —          —             —           I  (rich: gold / ruins / river / mountain+iron; heavy bandits; touches the Citadel)
middle     —          S1 (start)    —           M  (pasture: horses; medium bandits; shared by i and i+1)
frontier   H1 (home)  C  (capital)  H2 (home)   F  (frontier; medium bandits; shared by i and i+1)
outer      —          S2 (start)    —           —
```

Edges:

- C–S1, C–S2, C–H1, C–H2
- S2–H1, S2–H2
- H2(i)–F(i), F(i)–H1(i+1), F(i)–M(i)
- M(i)–S1(i), M(i)–S1(i+1), M(i)–I(i)
- I(i)–S1(i), I(i)–S1(i+1), I(i)–I(i+1), I(i)–Citadel

The same wedge rotated N times means every player has exactly the same graph around them, at every count. The only
differences are which terrain is drawn from the decks and where the gold mines fall. The fairness tests (brief G1)
check that those stay inside tight limits.

**3. Terrain per wedge** (`WEDGE_TERRAIN`). Every player gets every basic resource at the same distance.

| Region  | Terrain                                                                                            | Hops from the capital | Bandits                                 |
| ------- | -------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------- |
| C       | plains (food)                                                                                      | 0                     | —                                       |
| S1, S2  | one plains, one forest, shuffled (food, wood)                                                      | 1                     | — (start land)                          |
| H1      | mountain **with iron** (stone and iron)                                                            | 1                     | **none: settle** (G3)                   |
| H2      | river (double food)                                                                                | 1                     | small camp `{ spearman: 6, archer: 2 }` |
| F       | `['forest', 'plains', 'mountain']` in order around the ring                                        | 2                     | ring `frontier`                         |
| M       | pasture (horses)                                                                                   | 2                     | ring `middle`                           |
| I       | gold mines `max(1, round(N/3))` spread evenly, the rest from `['ruins', 'river', 'mountain+iron']` | 3                     | ring `inner`                            |
| Citadel | great citadel                                                                                      | 4                     | `MAP_SCALING.citadel` (table)           |

This replaces today's random iron and pasture placement. Every player now has stone, iron, double food, wood and
horses within 2 hops, and only gold and ruins are contested.

**4. Scaling table** (new `MAP_SCALING` in `packages/shared/src/config/map.ts`, plus the files named in the rows).
`MAX_SEASON_PLAYERS` becomes 20.

| Value (config)                                                      | Rule                                            | 3    | 5    | 8    | 12   | 15   | 20   |
| ------------------------------------------------------------------- | ----------------------------------------------- | ---- | ---- | ---- | ---- | ---- | ---- |
| Regions on the map (`map.ts`)                                       | 8 × (N + R) + 1                                 | 33   | 49   | 73   | 113  | 137  | 161  |
| Reserve wedges R (`LATE_JOIN.reserve`)                              | clamp(floor(N/5), 1, 2), never past 20 in total | 1    | 1    | 1    | 2    | 2    | 0    |
| Regions per player (`season.ts` `REGIONS_PER_PLAYER`)               | 8                                               | 8    | 8    | 8    | 8    | 8    | 8    |
| Private home wilds per player                                       | 2 (H1 settle, H2 small camp)                    | 2    | 2    | 2    | 2    | 2    | 2    |
| Shared bandit regions per player (F, M)                             | 2, each shared with one neighbour               | 2    | 2    | 2    | 2    | 2    | 2    |
| Gold mines (`PLAYERS_PER_GOLD_MINE`)                                | max(1, round(N/3)), reserve wedges excluded     | 1    | 2    | 3    | 4    | 5    | 7    |
| Citadel garrison at open (`MAP_SCALING.citadel`)                    | spear 60+6N, sword 50+4N, archer 50+5N          | 205  | 235  | 280  | 340  | 385  | 460  |
| Citadel decay (`CITADEL`, exists)                                   | 8% a day down to a 35% floor                    | same | same | same | same | same | same |
| Season length in days (`SEASON_LENGTH_BY_PLAYERS`)                  | N ≤ 4: 14; otherwise 21                         | 14   | 21   | 21   | 21   | 21   | 21   |
| Phases (`SEASON_PHASES`, exists)                                    | thirds of the season                            | 5/10 | 8/15 | 8/15 | 8/15 | 8/15 | 8/15 |
| Catch-up bottom group (`CATCH_UP`)                                  | clamp(floor(N/3), 1, 6)                         | 1    | 1    | 2    | 4    | 5    | 6    |
| Leader bounty (`LEADER_BOUNTY`, exists)                             | ×1.5; allies in a joint attack also get it (G6) | 1.5  | 1.5  | 1.5  | 1.5  | 1.5  | 1.5  |
| Full alliance cap (`politics.ts`)                                   | N ≤ 5: 2; N ≤ 14: 3; else 4                     | 2    | 2    | 3    | 3    | 4    | 4    |
| Ruins events a day from Contest (`RUINS_EVENTS`, G6)                | max(1, floor(N/4))                              | 1    | 1    | 2    | 3    | 3    | 5    |
| Vassal points cap (`POINTS.vassalPointsMax`, G6)                    | 120 at every count                              | 120  | 120  | 120  | 120  | 120  | 120  |
| Citadel points per Cairo day (`POINTS.citadelPointsPerCairoDayMax`) | 24 at every count                               | 24   | 24   | 24   | 24   | 24   | 24   |
| Free regions before the admin cost (`ADMIN.freeRegions`, G3)        | 6 at every count                                | 6    | 6    | 6    | 6    | 6    | 6    |
| Journal top battles and rankings shown (`journal`)                  | min(N, 5)                                       | 3    | 5    | 5    | 5    | 5    | 5    |
| Draw radius factor (client world size)                              | clamp(sqrt((N+R)/6), 0.8, 1.85)                 | 0.8  | 1.0  | 1.22 | 1.47 | 1.62 | 1.83 |

Notes on the numbers:

- **The phases row** gives the days the Citadel opens and the endgame starts. A 14-day season opens the Citadel on
  day 5.
- **Bandit garrisons per ring stay fixed.** They model the distance from home, not the number of rivals. Camp
  growth is unchanged.
- **Points per region stay fixed** (20 for ordinary land, 40 for rare). The caps keep the Citadel and vassals from
  outscoring land at any count.
  - A normal player ends on about 8 regions with an independent capital, about 300 points (GDD).
  - The Citadel is worth at most 24 a day, about 330 over the 14 days it is open, so it decides the season without
    deciding it alone.
- **3 players:** the Citadel opens on day 5 of a 14-day season with a 205 garrison. Two players together beat it on
  day 6–7 after decay, which makes the third player the swing vote. That is politics at its smallest. The full
  alliance cap of 2 stops 2 against 1 from being permanent: the third can always pact with one of them.
- **20 players:** 161 regions. The default camera frames your own wedge plus one neighbour each side, so the
  screen shows about the same 20–25 regions at every count. The world overview zooms out to the whole ring. The
  inner ring has 20 regions touching the Citadel, and the Citadel sprite scales ×1.3 above 12 players.

**5. Recommended maximum: 20.** 12–15 is the sweet spot for this group.

- Above 20, the single ring breaks down: the frontier wedges get too thin to tap on a 360 px phone even zoomed in,
  and the journal can't tell everyone's story.
- **Region names:** at 20 players, 161 names need the pools in `REGION_NAME_SUFFIXES`. There are 40 suffixes ×
  2 prefixes per terrain, and the generator's numbered fallback stays as a safety net.
  - Add 20 suffixes so the fallback never shows.
- Under 3 the game has no politics, so 3 stays the minimum.

### 3.4 Expanding into empty land (point 4)

**Problem.** The only way to grow is the attack flow. Empty land shows "احتل بكل جيشي", and a tap often opens a site
sheet with "nothing to plunder" (shot 03). The user said it plainly: "I don't want to plunder, I want to expand my
kingdom."

**References**

- _Civilization_: settlers found a city, and culture grows the border tile by tile. The border growing is the reward.
- _Polytopia_: a unit stands on a village for one turn, then captures it. One verb, one turn.
- _Northgard_: you claim a scouted tile for food, and each new tile costs more. Wildlife must be cleared first.
- _Travian_: three settlers found a new village, and the hero annexes oases. Peaceful growth is a separate verb.
- _Kingdom Two Crowns_: you pay coins and the wall visibly moves outward.

**Target design: two verbs, one feeling.**

1. **استوطن (settle)**, for unowned land with no bandits that touches your land.
   - **Cost** (config `SETTLE` in a new `packages/shared/src/config/expansion.ts`): 100 food + 80 wood + 8 people,
     × `(1 + 0.15 × max(0, ownedRegions − 3))`.
   - The 8 people leave the population when the settlers depart and become the region's first crew.
     They staff its site, if it has one, so the land produces at once.
   - **Time:** the march time from the nearest owned region (3 h minimum, as for armies), plus 2 h to build a palisade.
     Settling is building, so it continues during truce (CLAUDE.md rule 3: only army, battle and siege times shift).
     Arrival is a scheduled event `settle_arrive`, then `settle_done`.
   - **Visible claim:**
     - while settlers walk, the target shows a dotted border and a small flag in your colour on every map that can
       see it;
     - neighbours get a push: "أحمد بيستوطن جنب حدودك" (politics, rule 1).
   - **Contested:**
     - if an army or other settlers arrive first, your settlers turn back with a 50% refund;
     - an enemy army can intercept settlers on the road (they don't fight, and they return).
   - **Payoff:** on `settle_done` the border animates outward in your colour (0.8 s), a banner drops, a horn sounds, a
     toast says "حدودك كبرت: سهل الريح بقى ليك" and the journal records it.
2. **طهّر الأرض وخدها (clear and take)**, for bandit land: the existing capture march.
   - Goals are hidden. On a win:
     - the region is yours;
     - the army stays as its garrison until moved;
     - a **loot chest** pays out (config `BANDIT_LOOT`).

   | Ring      | Loot                                                  |
   | --------- | ----------------------------------------------------- |
   | home (H2) | 60 of the region's resource                           |
   | frontier  | 120 of the region's resource                          |
   | middle    | 200 of the region's resource                          |
   | inner     | 300 of the region's resource + 100 gold               |
   | ruins     | the GDD treasure, or 400 gold if heroes are not built |
   - The same border animation plays.

3. **Expansion has a price** (the GDD rule, not built yet). Config `ADMIN`: regions beyond `freeRegions` = 6 each cost
   gold upkeep `2 + n` gold/h (n = 1, 2, 3…) and −2 popularity.
   - It shows on the settle card as "الإقليم رقم 8: هيكلفك 4 🪙/س".
   - This is the anti-snowball brake on land (Northgard's growing tile cost).

**Settle card**

```
┌────────────────────────────────────────────┐
│ سهل الريح · أرض فاضية                    ✕ │
│ 🌾 هتنتج أكل +50/س · ⭐ 20 نقطة آخر الموسم   │
│ ─────────────────────────────────────────── │
│ المستوطنين: 🌾100  🪵80  👥8                 │
│ يوصلوا بعد 3س · يبنوا السور الخشب 2س         │
│ [            استوطن             ]           │
│ جارك هيشوف علمك وانت رايح                    │
└────────────────────────────────────────────┘
```

**First-hour guidance.** The existing guidance quest gets a beat after "build a farm": "وسّع مملكتك: استوطن
الأرض الفاضية جنبك", with the home wild H1 glowing.

### 3.5 Region defence (point 5)

**What it is now:**

- `apps/client/src/map/RegionFieldView.tsx` (M3 step 4) draws 4–5 named posts (hill, road, bridge, forest edge,
  camp), each a brown box with a number (shot 09).
- You drag troop tokens between posts and pick صمود / أخّر وانسحب / كمين.
- Most regions hold 0 troops, so the page is an empty form.
- The map card also says "المهاجم محتاج حوالي 0 جندي" (shot 08).
- The region battle replay is an empty grass field with tiny labels (shot 04).

**Decision: remove the field editor, and fold region defence into the region card as three things you can see.**

- The GDD already says regions are "a fort level and a garrison only".
- Defence belongs on the map:
  - how many troops stand there;
  - what wall it has;
  - what they do if attacked.
- The terrain bonuses stay. The sim places troops on the best post for the terrain automatically, and the card
  tells you in one line.

**References**

- Schell's _Lens of Simplicity/Complexity_: emergent depth from few rules beats many rules.
- _Kingdom Two Crowns_: a wall you can see is the defence UI.
- _Travian_ and _Rise of Kingdoms_: troops at a city and its wall level are the whole defence of an outpost.
- Subterfuge: the outposts' only defence choices are shields and drillers, and that is enough for real tension.

**Target design**

```
┌───────────────────────────────────────────────┐
│ جبل العنبر · ملكك                           ✕ │
│ 🪨 +24/س · خط الإمداد متصل                       │
│ ┌───────────────────────────────────────────┐ │
│ │ [picture: palisade or stone fort + troops] │ │  ← the region's look on the map, larger
│ └───────────────────────────────────────────┘ │
│ 🛡 الحامية 12   [ ＋ زوّد ]  [ − رجّع ]          │  ← steppers send or recall from the nearest army
│ 🏰 سور خشب (1) → [ طوّره حجر · 🪨150 · 2س ]       │
│ لو اتهاجم:  (🛡 اصمد)  (↩ انسحب)  (🌲 كمين)     │  ← 3 tiles; كمين only in forest or mountain
│ "اصمد": يحاربوا لآخر واحد والسور معاهم            │  ← one line, what happens to you
│ ⚔ يصمد قدام حوالي 30 جندي                        │  ← honest strength line
│ الأرض: التل بيقوّي الرماة +25%                    │  ← automatic terrain post, one line
└───────────────────────────────────────────────┘
```

**Rules (config `REGION_DEFENCE` replacing the `REGION_FIELD` UI parts; the sim's posts stay)**

- **Stances**, all existing in the sim as `hold` / `delay` / `ambush`:
  - **اصمد (hold):** fort bonus applies, and they fight to the last.
  - **انسحب (delay):** survivors walk to the nearest owned region once losses reach 40% (the existing
    `fallbackLossPct` default). The region falls, but the army lives. This is the rule-3 stance: the default for
    regions of a player who has not visited for 24 h.
  - **كمين (ambush):** forest or mountain only. +25% first-strike damage. A fresh enemy scout reveals it, and then
    it is a −10% surprise lost.
- **Placement is automatic:** `fieldDeployment` picks each unit's best post by `FIELD_TERRAIN` (archers on a hill,
  spearmen at a bridge or ford, infantry at a pass). There is no manual placement.
- **Fort:** palisade L1 for 120 wood and 2 h, stone L2 for 150 stone and 4 h, stone with moat L3 (existing
  `REGION_FIELD.fort` levels). It is drawn on the world map as a ring around the region's tower, so a neighbour sees
  it.
- **The strength line** uses the existing `defenceEstimate`. With 0 troops it says "مفيش حامية: أي جيش ياخده" instead
  of "0 جندي".
- **Region replays** use a framed field: the camera fits the fort and the troops, at most 60% grass, labels at 14 px.

**Align with batch C** (capital defence 2.0): use the same three tactic tiles style and wording pattern ("X: بيعملوا
Y"), so the capital and the regions speak one language.

### 3.6 Always beautiful, fun and playable (point 6)

Rules for every brief below:

- **The moment test:** every verb ends in a moment, with a visible change on the map within 100 ms of the tap and a
  celebration when it lands. Border growth, a loot chest, a banner, a horn.
- **The "you" sentence:** every choice says in one line what it does to _you_, not what the system does.
- **One verb per tap:** a tap on a region always opens that region's card. Sites are chips in it (review 2, R2).
- **Visible state:** a fort, a garrison, a claim and a siege all show on the world map without opening anything.
- **Honest numbers:** previews never contradict themselves, and "unknown" is said out loud.
- **Click-through acceptance** on the real app at 390×844, DPR 3, logged in as a bot (M6 working agreement).

---

## 4. Other gameplay problems, ranked

| #   | Problem                                                                                                                                                                                                                                                                                                                                                 | Seen in            | Fix (brief)        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------ |
| 1   | **Taps on a region open a site sheet.** Shots 03 and 06, the same as review 2, S1. The main verb of the game misfires                                                                                                                                                                                                                                   | my play, review 2  | G0 (= review 2 R2) |
| 2   | **Day 1 has no win:** 0 starting troops, no population growth at the defaults, first camp too big and growing                                                                                                                                                                                                                                           | my play            | G2                 |
| 3   | **Too little land; the mid-season freeze; the snowball.** Round 3: 572 against 210, mid players frozen from day 6                                                                                                                                                                                                                                       | round 3, generator | G1, G3, G6         |
| 4   | **No expansion verb**, and nonsense goals on neutral land                                                                                                                                                                                                                                                                                               | user, my play      | G3, G4             |
| 5   | **Previews contradict themselves** (all lost, yet losses ~10). The send button is live on a certain loss                                                                                                                                                                                                                                                | shots 02, 05       | G4                 |
| 6   | **Three overlapping economies** (capital deposits, region buildings, world sites)                                                                                                                                                                                                                                                                       | shot 08, code      | G7 (user decision) |
| 7   | **Region defence page** is an empty form, and the region replay is empty grass                                                                                                                                                                                                                                                                          | shots 04, 09       | G5                 |
| 8   | **The popularity levers are hidden.** I found tax and rations only in the CLI. In the client they sit inside the capital's people panel, and nothing points there when growth is 0                                                                                                                                                                      | my play            | G2                 |
| 9   | **The capital's two labels.** "سهل الرعد" sits on the castle and "سهل الرمان" under it (shots 01, 07). Whose castle is it?                                                                                                                                                                                                                              | shots 01, 07       | G0                 |
| 10  | **The "رجوع" plate in "المزيد…" has no text** (shot 08)                                                                                                                                                                                                                                                                                                 | shot 08            | G0                 |
| 11  | **Plains regions list "مرعى" (pasture) sites with 0 workers**: a site kind that doesn't match the region's terrain                                                                                                                                                                                                                                      | shot 08            | G7                 |
| 12  | **No daily reason to march in Contest** for players without a war. Fix: **ruins events.** Each day at 09:00 one ruin per 4 players "opens" in the middle and inner rings for 24 h. It has a guardian (`ring` bandits × 0.8) and pays 300 gold + 200 of a random resource to the first to clear it. The journal announces it (GDD ruins, made recurring) | round 3, GDD       | G6                 |
| 13  | **The leader runs away.** Cap vassal points at 120. A coalition bonus: when two kingdoms with a pact fight the #1 within the joint-attack hour, both get the ×1.5 battle points. Citadel points capped at 24 per Cairo day (the round-3 proposal, made real)                                                                                            | round 3            | G6                 |

---

## 5. Codex briefs

Order and dependencies:

```
G0 taps (= review 2 R2) ─┐
G1 map 2.0 ──────────────┼─> G3 expansion ─> G4 war card ─> G6 balance + ruins ─> G8 playtest 3/6/12
G2 first day ────────────┘                └─> G5 region defence (can run beside G4; different files)
G7 one economy: needs the user's decision first; do it after G8 or skip
```

- G0, G1 and G2 touch different files and can run in parallel.
- Batch B (capital, in progress) touches `kingdom/` and `CapitalScreen.tsx`. These briefs avoid those, except G2's
  small popularity hint. Run G2 after B is merged.
- Batch C (capital defence) can run beside G5. Share the tactic tile style.

Each brief below is self-contained: paste it as-is.

---

### G0. Taps land where you mean (review 2 R2, plus two small bugs)

```
You are working in the Al-Mamalik repo (pnpm TypeScript monorepo; read CLAUDE.md and docs/progress.md first).
Goal: a tap on a region always opens that region's card; resource sites are chips inside it.
Acceptance:
- "A new player taps anywhere inside a neutral or own region at the default zoom and the region card opens
  (never a site sheet). The card lists the region's sites as icon chips; tapping a chip opens the site sheet."
- At the closest zoom tier, a tap exactly on a site icon may open the site sheet directly.
- Only one sheet is open at a time; tapping the dim scrim or dragging the handle down closes it.
- The capital region shows ONE name plate (the capital's), not two stacked plates.
- The "رجوع" button in the region card's "المزيد…" view shows its label.
Read: docs/uiux-review-2.md §F7 and batch R2; docs/gameplay-review.md §4 rows 1, 9, 10; shots
docs/gameplay2/03-neutral-tap-hits-site-sheet.png, 06-own-region-tap-hits-site.png, 07-own-region-card.png,
08-own-region-more.png.
Files: apps/client/src/map/WorldMap.tsx, map/sitesLayer.ts, map/regionStatus.ts (labelShown), map/mapLabel.ts,
screens/RegionCard.tsx (extraMore → chips), ui/panel/PanelScene.ts / PanelCanvas.tsx (empty button label), App.tsx
(sheet manager: opening a sheet closes the previous one).
Hit-test order: own army sprite > region (anywhere inside its polygon) > site (only at the detail zoom tier).
Tests: unit tests for the hit-test order and labelShown (one plate per region); a Playwright click-through against
the local playtest server (docs/playtest.md: pnpm playtest:start --players 6 --reset, client on :5180,
?playtest=bot1) at 390x844 DPR 3 that taps the centre of an own region, a neutral region and a region with a
site, and asserts the region card title each time.
Screenshots (docs/g0/): the three taps above, the "المزيد…" view, the capital name plate.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations, if any, are files only under supabase/migrations); all UI in Phaser (DOM only for native
inputs); never use Phaser text rtl: true (use the existing textOnMap / kit text helpers); Western digits only;
plain Egyptian Arabic words, no dev names on screen; test by clicking through the real app, not ?demo pages.
Finish: format, lint, typecheck and tests pass; update docs/decisions.md; write docs/g0-demo.md with the shots and a
real-phone checklist.
```

### G1. Map 2.0: a season lobby, and a map that scales from 3 to 20 players

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/GDD.md § الخريطة والأراضي, and
docs/gameplay-review.md §3.3 — its scaling table is the source of every number below).
Goal: a season works for any count from 3 to 20. The map is generated at season start from the players who
actually joined (plus reserve wedges for late joiners), with 8 regions per player, 2 private home wilds, every
basic resource at the same distance for everyone, capitals 4 hops apart, and per-count rules (Citadel, gold,
season length, catch-up, alliance cap, ruins, journal size) read from config.
Acceptance:
- "An admin creates a season; 5 friends join; at the start time the map appears with 49 regions (5 wedges + 1
  reserve), every player has a home wild to settle next to their capital, and nobody's capital is closer than 4
  hops to another's."
- "With only 2 joined at the start time, the start moves 24 h later and both get a push; a third join lets it
  start."
- "A friend who joins on day 2 gets the reserve wedge and the catch-up bonus for 72 h; on day 3 joining is closed
  and the unused reserve wedge is bandit land."
Config (packages/shared/src/config/):
- map.ts: MAX_SEASON_PLAYERS = 20; MAP_SCALING = { regionsPerPlayer: 8, citadel: { spearman: [60, 6],
  swordsman: [50, 4], archer: [50, 5] } (base, perPlayer), drawRadius: { perPlayers: 6, min: 0.8, max: 1.85 },
  citadelSpriteScaleOver12: 1.3 }; WEDGE_TERRAIN as in §3.3 point 3 (H1 mountain with iron, H2 river, M pasture,
  F deck ['forest','plains','mountain'], I deck gold mines max(1, round(N/3)) spread evenly + ['ruins','river',
  'mountain'] with iron); HOME_CAMP = { spearman: 6, archer: 2 }; reserve start regions = UNCLAIMED_START_GARRISON
  × 3; add 20 more REGION_NAME_SUFFIXES.
- season.ts: REGIONS_PER_PLAYER = 8; SEASON_LENGTH_BY_PLAYERS = [{ maxPlayers: 4, days: 14 }, { maxPlayers: 20,
  days: 21 }]; LATE_JOIN = { hours: 48, reserve: { perPlayers: 5, min: 1, max: 2 }, catchUpHours: 72 };
  SEASON_START = { minPlayers: 3, postponeHours: 24, maxPostpones: 3 }.
- lateGame.ts: CATCH_UP bottom count = clamp(floor(N/3), 1, 6).
- politics.ts: full-alliance cap = N <= 5 ? 2 : N <= 14 ? 3 : 4.
- journal: top items = min(N, 5).
Wedge graph (θ = player angle, h = π/N, N here = wedges incl. reserve): S2 outer@θ; C frontier@θ; H1
frontier@θ−h/2; H2 frontier@θ+h/2; F frontier@θ+h; S1 middle@θ; M middle@θ+h; I inner@θ+h; Citadel centre.
Edges: C–S1, C–S2, C–H1, C–H2, S2–H1, S2–H2, H2(i)–F(i), F(i)–H1(i+1), F(i)–M(i), M(i)–S1(i), M(i)–S1(i+1),
M(i)–I(i), I(i)–S1(i), I(i)–S1(i+1), I(i)–I(i+1), I(i)–Citadel; crossesRiver as today. H1 has no bandits (settle
land, brief G3; until G3 lands any army can take it). Keep generateMap pure and deterministic (same N + seed →
same map); it returns which wedges are reserve.
Server (apps/server/src/services/seasons.ts and the join path): split createSeason (season row, status pending,
seats_max, no map) from startSeason(db, seasonId): count joined N; if N < 3 postpone (SEASON_START) and push;
else generateMap(N + R, seed), insert regions / adjacency / start slots in one transaction, give the N players
wedges in join order via spreadOrder, mark reserve wedges, set active, schedule journal/late-game as today with
the season length from SEASON_LENGTH_BY_PLAYERS. Worker event 'season_start' at starts_at (idempotent) and an
admin route to start early. A join before start makes a kingdom with no regions; a join after start takes a free
reserve wedge only within LATE_JOIN.hours. The Citadel garrison and all per-count rules use the number of
playing kingdoms at start (late joiners update catch-up and alliance cap, not the Citadel).
Migration (file only, supabase/migrations/<timestamp>_season_lobby.sql): whatever lets a kingdom exist before it
has regions (check kingdoms / start_slots constraints), seasons.seats_max int, seasons.reserve_wedges int,
start_slots.is_reserve boolean, seasons.start_postponed int default 0.
Client: Seasons.tsx shows "مستنيين الموسم يبدأ · N لاعبين" while pending; the world map multiplies its world size
by the draw radius factor and frames the player's own wedge plus one neighbour per side by default.
Bots: apps/worker/src/playtest/start.ts and round.ts start seasons through startSeason; `--players` 3–20.
Tests (packages/shared/src/map/generateMap.test.ts and the server):
- Generate maps for N = 3, 5, 8, 12, 15, 20, each with 3 seeds. For each: region count = 8 × wedges + 1; same seed
  → identical output; the graph is connected; every capital's shortest path to every other capital ≥ 4.
- Fairness for 3 and 20 (and all counts above), computed by BFS from each player's capital:
  - hops to the nearest bandit camp: identical for every player (it is 1, the H2 camp);
  - hops to the nearest region of each basic resource (food plains/river, wood forest, stone mountain, iron,
    horses pasture): identical for every player and ≤ 2;
  - hops to the Citadel: identical for every player (4);
  - hops to the nearest gold mine: max − min ≤ 1 across players;
  - not boxed in: every player has exactly 2 neutral regions adjacent only to their own land (H1, H2), and at
    least 4 neutral regions within 2 hops; no player's capital is adjacent to another player's land;
  - reserve wedges: a reserve wedge's start regions border exactly two players, the same way for each side.
- Gold mine count = max(1, round(N/3)) with reserve wedges excluded; Citadel garrison matches the formula.
- Server: lobby → postpone with 2 players → start with 3 → late join on hour 24 takes the reserve → join at hour
  49 is refused → unused reserve wedge has its bandits; season length 14 days for 4 players, 21 for 5.
Screenshots (docs/g1/): the world map at the default zoom and fully zoomed out for 3, 8 and 20 players (pnpm
playtest:start --players N --reset, ?playtest=bot1) at 390x844 DPR 3; the pending season card.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md entry (map 2.0, lobby, per-count rules); docs/g1-demo.md
with the shots and the fairness numbers per count.
```

### G2. The first day has a win

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/gameplay-review.md §3.1 A).
Goal: a new player gets a first success in the first session and a new region by the first evening.
Acceptance:
- "A new player who opens the game for 5 minutes at 10:00, builds a farm and barracks and sends the starting
  army at the small camp next door, owns 4 regions before 22:00 the same day."
- "A new player with default tax and rations sees people grow (+1/h or more) until the house cap."
- "When growth is 0, the capital and the army training screen say why and offer the fix in one tap."
Changes (config, packages/shared/src/config/):
- STARTING_ARMY = { spearman: 12, archer: 4 } stationed at the capital at join (apps/server kingdoms join / season
  start; scripted bots must see it).
- Popularity: people grow at the default settings. Change config/popularity.ts so the growth threshold sits at 45
  (so popularity 50 gives at least +1/h while below the cap); keep the leave threshold where it is. Check the
  M5 step 4 tests and update their expectations.
- First camp: H2 home-wild camp { spearman: 6, archer: 2 } (G1) does NOT get BANDIT_REINFORCEMENTS for the first
  72 h (add homeCampGraceHours: 72 to BANDIT_REINFORCEMENTS).
- If G1 is not merged yet, apply the same small camp to the outer start-adjacent bandit region of each slot.
- Guidance (screens/Guidance.tsx, kingdom/guidance.ts in shared): the first quest beats become
  1 farm → 2 barracks → 3 "خد أول أرض: ابعت جيشك على المعسكر الصغير جنبك" (the target glows) →
  4 (after G3) "استوطن الأرض الفاضية".
- Growth hint: when populationChangePerHour <= 0 and population < cap, the people panel / training refusal shows
  "الناس مش بتزيد: خفّض الضرايب أو زوّد الأكل" with a button that sets tax to low.
  Coordinate with M6 batch B (capital builder): touch only the people panel text and one button.
Tests: shared unit tests for growth at defaults; a server test that a fresh kingdom has the starting army; a
scripted-bot run (pnpm playtest:round --scripted 4 --days 2 --no-media) where every builder bot owns 4+ regions by
the end of day 1; a Playwright click-through at 390x844 DPR 3 that does the 3 quest beats on the real app.
Screenshots (docs/g2/): quest beat 3 with the glowing camp, the first victory toast, the growth hint.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md; docs/g2-demo.md.
```

### G3. Expansion: settle empty land, clear bandit land, and the border grows

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/gameplay-review.md §3.4).
Depends on: G0 (region taps) and G1 (home wilds). G2 recommended.
Goal: growing your kingdom is its own satisfying action, separate from attacking.
Acceptance:
- "A new player taps the empty land next to their border, sees 'استوطن' with the cost, time and what the land
  makes, taps it, and watches settlers walk there; when they finish, the border grows in their colour with a sound
  and a toast."
- "Tapping a bandit camp shows 'طهّر الأرض وخدها' with the loot; no plunder/burn/siege chips appear on neutral land."
Rules and config (new packages/shared/src/config/expansion.ts):
- SETTLE = { cost: { food: 100, wood: 80 }, people: 8, costGrowthPerRegionOver3: 0.15, buildHours: 2,
  refundOnFailShare: 0.5 }. Target must be unowned, with no bandits, adjacent to an owned region. Travel time =
  army march time from the nearest owned region (MIN_MARCH_HOURS applies). Settling is building: it does NOT
  pause in truce. The 8 people leave population at departure and become the new region's first site crew.
- BANDIT_LOOT by ring: home 60, frontier 120, middle 200 (of the region's resource), inner 300 + 100 gold;
  ruins 400 gold. Paid on a capture win against bandits, capped by storage (overflow lost, said in the report).
- ADMIN = { freeRegions: 6, goldPerHourBase: 2 (region n beyond free costs base + n gold/h), popularityPerExtra: -2 }
  applied lazily through the existing rate / popularity calculation (no ticking loops).
Server: command 'settle' { kingdomId, targetRegionId } in packages/shared/src/commands.ts; validation in shared
(pure); service in apps/server; scheduled events settle_arrive (claim check: if owned or occupied by an army now,
settlers return, refund 50%) and settle_done (region owned, crew placed). Enemy armies arriving at the target
before settle_done intercept: settlers go home. Pushes: neighbours of the target get "<name> بيستوطن جنب حدودك";
the settler gets "حدودك كبرت: <region>". Journal: one line per settled region. Points: unchanged rules.
Migration (file only): settlements table (id, season_id, kingdom_id, region_id, status, departs_at, arrives_at,
done_at, cost jsonb) or reuse armies with a kind column — pick the smaller change and note it in decisions.md.
Client:
- RegionCard for unowned land with no bandits: the settle card (sketch in docs/gameplay-review.md §3.4): what it
  makes (+/h, points), cost chips, time, one red "استوطن", the line "جارك هيشوف علمك وانت رايح".
- Bandit land: header with bandits and loot, primary "طهّر الأرض وخدها", no goal chips.
- Map: a dotted border + small flag on a claimed target while settlers walk (visible to all who see the region);
  settlers drawn as a small cart walking the route like armies.
- On settle_done and on a bandit capture: the border animates outward in the kingdom colour over 0.8 s, a banner
  drops, sound, toast.
- Guidance beat 4 (G2) "استوطن الأرض الفاضية".
Bots: CLI `pnpm -s bot <name> settle <region>`; scripted builder/turtle bots settle home wilds first, raider
clears camps. Update docs/playtest.md table.
Tests: shared validation + cost scaling + admin cost; server event tests (arrive, done, contested, intercepted,
truce does not delay); a Playwright click-through at 390x844 DPR 3 on the real app: settle → advance the dev clock
→ border grown.
Screenshots (docs/g3/): settle card, settlers walking with the claim flag, the border-grow moment, bandit card
with loot, the loot line in the report.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md; docs/g3-demo.md.
```

### G4. The war card: honest attack cards per target

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/gameplay-review.md §3.2,
docs/uiux-review-2.md §F7, docs/m5-step8-demo.md).
Depends on: G0, G3 (neutral land uses the settle / clear cards).
Goal: attacking a player's region or capital is one clear card that says what you win, what it costs, how likely
you are to win, and offers only goals that make sense.
Acceptance:
- "A player taps an enemy region and in one card sees what it produces, the defenders (or 'مجهول' with a scout
  button), valid goals as icon tiles, how many troops to send (كله / النص / اللي يكفي), a 5-step odds bar, the
  ETA with truce hours, and a button that says the goal and the count."
- "On a certain loss the button needs a long press and says 'هاجم برضه'; losses read 'هتخسر لحد ما ينسحبوا'."
- "Burn appears only when the target has something to burn; siege only on capitals; nothing on own vassals."
Config: WAR_CARD in packages/shared/src/config/raids.ts: oddsSteps [0.9 'مضمونة تقريباً', 0.65 'كويسة',
0.35 'متقاربة', >0 'ضعيفة', 0 'خسارة أكيدة'], holdToConfirmMs 800, enoughStepShare 0.1, enoughTarget 'كويسة'.
Goal validity (pure function in shared, unit-tested): enemy region → capture, plunder (if stock > 0 in the
preview), burn (if burnTargets non-empty); enemy capital → capture (label 'إخضاع'), plunder, burn, siege; pact
partner → same + break-pact warning; own vassal → none.
Server: /marches/preview already exists; add winShare to its response if missing, and accept a unit-count subset
(already supported via units-json in the CLI) so "اللي يكفي" can search in 10% steps (at most 10 calls, client side
or one server endpoint, your call — note it). Odds stay null without fresh scouting (round 3 rule).
Client: screens/RegionCard.tsx (hostile branch), screens/goalPicker.ts (tiles with icons, filtered),
screens/quickAttack.ts (count presets, labels, hold-to-confirm), MarchSheet.tsx keeps the full form behind
"ارسم الخطة" for capitals only. Sketch in docs/gameplay-review.md §3.2. Truce line when the route crosses
01:00–09:00 Cairo (use the shared truce helpers).
Bot CLI: `march` refuses at 'ضعيفة' and 'خسارة أكيدة' without --yes.
Tests: shared goal-validity and odds-step tests; client unit tests for the label text; a Playwright click-through at
390x844 DPR 3 on the real playtest app: tap enemy region → pick plunder → النص → send; tap a certain-loss target
→ short tap does nothing, long press sends.
Screenshots (docs/g4/): enemy region card, enemy capital card (4 goals), unknown-defenders card with scout,
certain-loss card, the truce line.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md; docs/g4-demo.md.
```

### G5. Region defence: three things you can see, on the region card

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/gameplay-review.md §3.5,
docs/m3-step4-demo.md). Can run beside G4 and M6 batch C (keep the same tactic-tile style as C).
Goal: defending a region is garrison + wall + one stance, shown on the region card and on the map. The separate
region field page is removed.
Acceptance:
- "A player opens their border region, adds 10 troops with one tap, upgrades the palisade, picks 'انسحب', and sees
  'يصمد قدام حوالي N جندي'. On the world map the region now shows a fort ring and a troop shield."
- "No screen asks the player to drag troops between named posts."
Rules (config REGION_DEFENCE in packages/shared/src/config/regionField.ts):
- Stances hold / delay / ambush keep their sim behaviour; Arabic: اصمد / انسحب / كمين with one line each
  ("اصمد: يحاربوا لآخر واحد والسور معاهم", "انسحب: لو خسروا 40% يرجعوا لأقرب أرض ليك", "كمين: يضربوا الأول
  +25%، بس لو العدو كشفك يضيع"). Ambush only on forest and mountain. delay fallbackLossPct fixed at 40.
- Default stance 'delay' for a kingdom not seen for 24 h (rule 3), applied lazily at battle time.
- Placement is automatic: troops go to the best post for their unit by FIELD_TERRAIN (fieldDeployment with an
  'auto' mode); ignore stored manual placements (keep the column; stop writing it).
- Fort levels as today (palisade 1, moat 2, stone 3) with costs from config; drawn on the world map as a ring
  around the region tower; level visible to neighbours who can see the region.
- Strength line from defenceEstimate; with 0 troops: "مفيش حامية: أي جيش ياخده".
Server: PUT /kingdoms/:id/regions/:id/field accepts stance only (placements ignored); validation in shared.
Garrison steppers use the existing march/split commands from the nearest own army (minimum MIN_MARCH_HOURS rule
applies; show the arrival time).
Client: remove the RegionFieldView route and file (apps/client/src/map/RegionFieldView.tsx) and its entry in
RegionCard "المزيد…" and WorldMapScreen; add the defence block to RegionCard for own regions (sketch in
docs/gameplay-review.md §3.5): region picture (palisade/stone sprite from Tiny Swords + troop shield), garrison
steppers, wall upgrade button, 3 stance tiles, strength line, terrain line. Region battle replays: camera fits the
fort and troops (at most 60% empty ground), unit labels 14 px.
Bots: CLI `field <region> <stance>` (orders-json still accepted, placements ignored); docs/playtest.md updated.
Tests: shared stance and auto-placement tests (golden-file battle tests must stay deterministic; update goldens
only where placement changes, and say which); server field command test; Playwright click-through at 390x844
DPR 3 on the real app: open own region → +10 → upgrade wall → انسحب → back on the map the fort ring shows.
Screenshots (docs/g5/): region card defence block (0 troops and 12 troops), forest region with كمين, the map fort
ring, a region replay frame.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md; docs/g5-demo.md.
```

### G6. Mid-season reasons to march, and brakes on the runaway leader

```
You are working in the Al-Mamalik repo (read CLAUDE.md, docs/progress.md, docs/gameplay-review.md §4 rows 12–13,
docs/playtest/round3.md "The leader runs away", docs/decisions.md "Scoring proposal").
Depends on: G1, G3.
Goal: every day of Contest and Endgame has something worth marching for besides your friends' capitals, and the
leader cannot run away on vassals and the Citadel alone.
Acceptance:
- "At 09:00 each day from day 8 the journal says 'أطلال <name> اتفتحت' and the map shows a glowing ruin; the
  first kingdom to beat its guardians gets the treasure, and the journal names them."
- "In a season where one player holds the Citadel all day, they get at most 24 Citadel points that Cairo day."
- "Two kingdoms with a pact that both fight the #1 within one hour both get ×1.5 battle points."
Config (packages/shared/src/config/lateGame.ts):
- RUINS_EVENTS = { fromDay: 8, perPlayers: 4 (count = max(1, floor(N/4))), hourLocal: 9, openHours: 24,
  guardianShareOfRing: 0.8, rings: ['middle','inner'], reward: { gold: 300, random: 200 } } — pick unowned or
  any-owner regions? Use unowned middle/inner regions first, else ruins terrain; never a capital.
- POINTS caps: vassalPointsMax 120; citadelPointsPerCairoDayMax 24 (late days still 2/h until the cap).
- LEADER_BOUNTY.coalition = { pactRequired: true, windowHours: 1 } extends the ×1.5 to each allied attacker in a
  joint attack on the #1.
Server/worker: daily 'ruins_open' event (idempotent, scheduled with the journal), 'ruins_close'; capture of a ruin
pays and clears it; journal lines; push to all at open.
Client: ruin glow + timer pin on the map (RegionPins), card header "أطلال مفتوحة · الكنز 300 🪙 + …", standings
show the capped points with a small note.
Bots: scripted raider and builder go for open ruins when odds are 'كويسة' or better.
Tests: shared scoring caps; worker idempotency; scripted round (pnpm playtest:round --scripted 6 --days 21
--no-media) reporting top-to-second points ratio before/after in docs/g6-demo.md (target: under 2×).
Screenshots (docs/g6/): map with an open ruin, its card, the journal line.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
Finish: format, lint, typecheck, tests; docs/decisions.md; docs/g6-demo.md.
```

### G7. One economy per place (decided 2026-11-22: option 1, sites only)

```
Do not start until docs/decisions.md records the user's choice below.
Problem: food/wood/stone/iron come from three places at once — capital buildings on deposits (M5 step 3), region
buildings (farm/woodcutter/quarry/mine in regions, M1) and world sites staffed with people (M5 step 5). A plains
region shows a farm AND two "مرعى" sites (docs/gameplay2/08-own-region-more.png).
Proposal (reviewer's pick): regions produce ONLY through their site(s): one site per region, its kind set by the
region's terrain (plains → farm field, forest → forest, mountain → quarry or iron mine, river → farm field ×2,
pasture → pasture, gold mine → gold); "build in a region" becomes "upgrade the site" (levels 1–5 raise max crew and
rate). Region buildings are converted 1:1 to site levels in a migration (file only). The capital keeps its
deposit buildings. Region screens show one picture, one crew stepper, one upgrade button.
Alternative: keep region buildings, remove world sites.
Acceptance once decided: "A new player can say where their food comes from by looking at the map."
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase (migrations as files only); all UI in Phaser; never Phaser text rtl: true; Western digits; plain Egyptian
Arabic; click-through tests on the real app, not ?demo pages.
```

### G8. Playtest round 4: 3, 8 and 20 players

```
You are working in the Al-Mamalik repo (read docs/playtest.md, docs/playtest/round3.md, docs/gameplay-review.md).
Depends on: G0–G6 merged.
Goal: prove the map scales and the season has an arc at 3, 8 and 20 players.
Do: three runs of pnpm playtest:round --scripted N --days 21 (N = 3, 8, 20; a 3-player season is 14
days; media for the 8-player run only, --max-battles 6). For each run record in docs/playtest/round4.md: the G1
fairness numbers for the generated map; regions per player at days 1, 3, 7, 14, 21; day of first player-vs-player
battle; settles vs captures; ruins taken; top/second points ratio; refused orders that look like bugs; Citadel
holder hours.
Targets: every builder bot owns 4+ regions on day 1 and 6+ by day 7; first PvP battle between day 3 and day 6;
top/second ratio under 2×; no seat left as an empty wedge (only the configured reserve wedges).
Fix only bugs that block the run (small, with tests); list balance changes as proposals, do not apply them.
Rules: do not run git commit; do not change the 4 package.json test scripts; do not read or edit .env; do not touch
Supabase; keep media under 30 MB.
```

---

## 6. References

These links are cited from memory. They were not re-opened during this session.

**Design**

- Jesse Schell, _The Art of Game Design: A Book of Lenses_. Lenses used here: Essential Experience, Meaningful
  Choices, Triangularity, Visible Progress, Simplicity/Complexity. https://schellgames.com/art-of-game-design
- Sid Meier, "Interesting Decisions", GDC 2012. "A game is a series of interesting decisions."
  https://www.gdcvault.com/ (search "Interesting Decisions")
- Hunicke, LeBlanc and Zubek, "MDA: A Formal Approach to Game Design and Game Research" (2004). Designers see
  mechanics first, players see aesthetics first. https://users.cs.northwestern.edu/~hunicke/MDA.pdf
- Raph Koster, _A Theory of Fun for Game Design_. "Fun is just another word for learning."
  https://www.theoryoffun.com/
- Daniel Cook, "Loops and Arcs" (Lost Garden, 2012). https://lostgarden.com/
- Matthew Davis, "Into the Breach Design Postmortem", GDC 2019: honest previews of enemy intent.
  https://www.gdcvault.com/ (search the title)
- Soren Johnson, Designer Notes: on players optimising the fun out of a game, and on anti-snowball design.
  https://www.designer-notes.com/

**Async multiplayer**

- Neptune's Pride (Iron Helmet): async, real-time travel, the galaxy sized per player. https://np.ironhelmet.com/
- Subterfuge: async, outposts, few defence choices, high tension. https://subterfuge-game.com/
- Diplomacy: negotiation is the game, and the board is re-cut for fewer players.
  https://en.wikipedia.org/wiki/Diplomacy_(game)
- Travian: settlers found villages, and the hero annexes oases. https://en.wikipedia.org/wiki/Travian
- OGame: colonisation as a separate ship and verb. https://en.wikipedia.org/wiki/OGame
- Lords Mobile and Rise of Kingdoms: march presets, the mission picked first, and peace shields (rule 3 cousins).

**Expansion and territory**

- _Civilization VI_: map sizes scale players and land together.
  https://civilization.fandom.com/wiki/Map_(Civ6)
- _The Battle of Polytopia_: capture a village by standing on it for a turn. https://polytopia.io/
- _Northgard_: claim cost rises with each tile, and you clear wildlife first. https://northgard.net/
- _Kingdom Two Crowns_: the wall you can see is the defence. https://www.kingdomthegame.com/
- _Stronghold_ (Firefly): popularity from tax, rations and events (already the model for M5 step 4).

**Map scaling**

- _Catan_ 5–6 player extension: land grows with the seats. https://www.catan.com/
- _Twilight Imperium_ 4th edition: equal home slices, with the map size set by the player count.
  https://www.fantasyflightgames.com/

---

## 7. Screens captured (`docs/gameplay2/`, real client, playtest server, bot1, day 2)

| File                                 | What it shows                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `01-map-day2.png`                    | My 4 regions (blue border); bandit land looks like any other land. Two name plates on the capital      |
| `02-bandit-gold-mine-card.png`       | Gold mine card: "all simulations lost", losses 10–12, the red button still live. No "gold" in the card |
| `03-neutral-tap-hits-site-sheet.png` | A tap on a region opens a forest _site_: "صاحبه: محدش … مفيش حاجة تتنهب"                               |
| `04-region-battle-replay.png`        | Tapping my new region opens its battle replay: an empty grass field                                    |
| `05-bandit-pasture-card.png`         | Pasture camp 80–84: 18.5 h ETA with no word about truce                                                |
| `06-own-region-tap-hits-site.png`    | A tap on my own forest opens its site crew sheet, not the region                                       |
| `07-own-region-card.png`             | Own plains region card: build / send army / more                                                       |
| `08-own-region-more.png`             | "المهاجم محتاج حوالي 0 جندي", a farm _and_ two "مرعى" sites on plains, the empty back button           |
| `09-region-defence-page.png`         | The region field page: brown boxes with 0s                                                             |
