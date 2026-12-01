# M5 step 4: popularity (taxes, rations, festivals)

Branch `claude/m5-step4-popularity-401947`. Migration (applied by hand in the SQL editor): `supabase/migrations/20261121190000_popularity.sql`
(adds `kingdoms.tax_level, ration_level, settings_at, festival_kind, festival_until, popularity, popularity_updated_at`; makes `population` fractional).

## The rules (`packages/shared`, config in `config/popularity.ts`)

- **Taxes**: gifts, low, normal, high, harsh. Gold per person per hour from −0.03 to +0.15, popularity from +20 to −28.
- **Rations**: none, half, normal, double. People eat 0.1 food per hour at normal; popularity from −30 to +10.
- **Festivals**: `feast` (300 food + 40 gold, +20) and `games` (220 gold + 80 wood, +30), 12 hours, one at a time.
- **Other factors**: a recent defeat (−15 for 24 h), famine when food has run out (−25), crowded houses (up to −8).
- **People**: popularity moves toward its target at most 6 points per hour. From 62 people arrive (1.5 %/h, 3 %/h from 80); below 40 they leave (1.2 %/h, 3 %/h below 25). Growth stops at the cap from houses; leaving stops at 40 people and never goes below the soldiers.
- **Soldiers now come out of the people**: you can train while `people − soldiers − 20 workers` is positive. Before, the cap was shared with a fixed 40 people.
- **Lazy, no ticking**: the stored state is replayed in 15-minute steps aligned to the clock, so settling at any moments gives the same answer (tested). Rates (gold from taxes, food eaten) follow the headcount whenever the economy is refreshed. The worker gets a `popularity_watch` event only when something changes: a festival ends, a harsh setting lapses, a defeat is forgotten, or while people are still moving (every 3 h at most).
- **Rule 3 (nobody is punished for being away)**: harsh taxes and short rations (`high`, `harsh`, `none`, `half`) fall back to normal 12 hours after they were last set. Gifts, low taxes and double rations stay. People never fall below 40.

## Server

- `PUT /kingdoms/:id/popularity` `{ tax?, ration? }` and `POST /kingdoms/:id/festivals` `{ kind }`.
- The kingdom view has `people` (popularity, target, mood, reasons, settings, grace end, festival, recruit headroom). `resourceBreakdown` has a `people` line for taxes and food eaten.
- Tests: `packages/shared/src/kingdom/popularity.test.ts` (rules) and `apps/server/src/popularity.test.ts` (commands, grace, festival, wake-ups). Old tests were adjusted for the starting people eating 4 food and paying 2.4 gold per hour.

## Client (Phaser)

- **People on the capital**: pawns walk the square, one per five people (2 to 12). Happy: many, quick, carrying goods, hearts and smiles in bubbles. Unhappy: few, slow, grey, with frowns and anger. People who leave walk out of the south gate with a bundle; new ones walk in. A festival strings flags over the square and throws confetti.
- **Meter and reasons**: tap the card at the top (or the keep's ring, or the square). The sheet shows the bar (a marker for now, a dash for where it is heading), each plus and minus reason, then taxes, rations and festival as buttons.
- **Tidy**: building names show when zoomed in or when a building is selected (the ring card already names it); output tags and deposit names show only zoomed right in or while placing. A red shield marks buildings outside the walls instead of text. The old region card is a single row, and the bottom dock is one line and three buttons (the full dock stays for the design editor).
- Fixed on the way: patrols (haulers, strollers, sheep) were given cell coordinates as pixels and walked off to the top-left corner.

## Screenshots (390 px, demo mode: `?demo&visuals&mood=happy|unhappy&view=capital`)

| Happy capital               | Unhappy capital               |
| --------------------------- | ----------------------------- |
| ![](m5-step4/happy-390.png) | ![](m5-step4/unhappy-390.png) |

| Meter and reasons (unhappy) | Controls and festival (happy)  |
| --------------------------- | ------------------------------ |
| ![](m5-step4/meter-390.png) | ![](m5-step4/controls-390.png) |

| Before (m5-step3): labels collide   | Default now: no collisions           | Selected                              | Zoomed in: names                    |
| ----------------------------------- | ------------------------------------ | ------------------------------------- | ----------------------------------- |
| ![](m5-step3/after-capital-390.png) | ![](m5-step4/labels-default-390.png) | ![](m5-step4/labels-selected-390.png) | ![](m5-step4/labels-zoomed-390.png) |

## Bots

`pnpm bot <name>`: `people`, `tax <level>`, `rations <level>`, `festival <kind>`, `build <building> [plot] --at col,row`; `status` prints a people line. The help for `build` now says farm, woodcutter, quarry and mine are placed in the capital on deposits. Scripted bots keep a tax and ration per persona (builder low, raider high, turtle double rations, twice-a-day normal) and the turtle and twice-a-day hold a festival when popularity falls under 45.

## Known gaps

- Not seen on a real phone; the preview draws Phaser text but Arabic must be checked on the phone.
- The mood bubbles and the festival flags are drawn with shapes, not Tiny Swords art.
- Popularity has no effect on production output, only on people, gold and food.
- A defeat only counts battles lost as the defender; a vassal's tribute does not reduce it.
