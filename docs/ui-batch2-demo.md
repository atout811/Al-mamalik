# UI batch 2: command tabs, 2-tap attack, region sheet, map labels and pins (2026-11-21)

Items from `docs/uiux-review.md`: **C2, C3, C4, C5, C6, C7, D1, D2**. Shots are 390x844, DPR 1, from the real client
(`?demo&visuals`, and `?demo&away` for the incoming strip) in headless Edge over the DevTools protocol. No migration.

## Command split (C2) and one-tap train (C3)

| Before                                  | After                                 |
| --------------------------------------- | ------------------------------------- |
| ![before](ui-batch2/before-command.png) | ![after](ui-batch2/after-command.png) |

Command now has three chips under the title: **الجيوش** (training, armies, defence orders), **البنّايين والإنتاج**
(rates, builders queue, pacts) and **التقارير** (battle reports). The incoming-attack card ("إنذار!", plus vassalage and
fury notes) stays above the chips so it is first on every tab. Reports tab: `ui-batch2/after-reports.png`; builders
tab: `ui-batch2/after-builders.png`.

Train: beside the unit chips are "درّب +5", "درّب +10" and, once you have trained before, "زي المرة اللي فاتت: N وحدة".
They train at once, and are off when the order is not plainly fine (not enough resources, no barracks, or income would go
negative: then the normal red "درّب" button with its warning is the way). The last order is kept on the device. The demo
kingdom has no barracks, so the chips show greyed in the shots.

**Incoming strip on the map:** a tappable strip at the top ("⚠ 1 جيش عدو جاي · سهل الرمان · بعد 1 س 59 د", tap flies to
the target) stays until the army lands: `ui-batch2/after-incoming.png`.

## Attack in 2 taps (C4) and the region sheet (C7)

| Before (enemy region)                  | After                                |
| -------------------------------------- | ------------------------------------ |
| ![before](ui-batch2/before-region.png) | ![after](ui-batch2/after-attack.png) |

Tap an enemy or bandit region: the bottom sheet shows one line about the owner, the preview strip (odds, losses estimate
when known, ETA) and one big red "هاجم بكل جيشي". Tapping it sends the normal `march` command with the biggest stationed
army that has a road there (all its units); the server validates it as before. If the preview says a pact would break or
food runs out the button says "انقض العهد وهاجم" / "هاجم برضه". "غيّر الخطة" opens the full MarchSheet
(`ui-batch2/after-plan.png`), unchanged. The map slides so the tapped region sits above the sheet.

Own region (`before-own.png` / `after-own.png`): two big actions (build, send army; the capital has "ادخل العاصمة"), one
summary line, and "المزيد…". "المزيد…" shows the facts and the entries list (`ui-batch2/after-more.png`).
The entries are data: `RegionCard` takes `extraMore?: MoreEntry[]` (`{id, label, sub?, onTap}`) so the sites session can
add a "المواقع" row without touching the card.

## One primary colour (C5)

New tertiary button colour `grey` (paper strip, dark text) in the kit. Red is the one primary per sheet; blue secondary.
Now grey: practice battle (capital dock, one word changed), "رجوع" in pickers and the region sheet, cancel buttons,
rename and dismiss in the army list, "معاينة الهجوم". The train button is red; "ابعت جيش" per army is blue.

## Map labels and pins (D1, D2) and report pins (C6)

| Before                              | After                             |
| ----------------------------------- | --------------------------------- |
| ![before](ui-batch2/before-map.png) | ![after](ui-batch2/after-map.png) |

- **Labels (D1):** every name sits on a dark plate, 13 px minimum. Mine are gold and 15 px, always shown from region zoom.
  Enemy names show when selected, when the region shares a road with mine, or at close zoom. Neutral names show only at
  close zoom (I read "region zoom" as the zoomed-in tier; the middle tier is the default view). A selected region always
  shows its name. Rule and test: `map/regionStatus.ts` (`labelShown`).
- **Status pins (D2):** own layer `map/RegionPins.ts`, fed by `statusPins()`. Red "!" with a pulsing ring = enemy army
  coming or siege; blue shield = troops standing there; letter = a treaty proposal waiting from that kingdom (on its
  capital; read from `api.politics`, refreshed every 2 minutes). At most two badges per region. The batch 1 crate is
  unchanged and sits in the middle.
- **Report pins (C6):** an unseen fight from the last 24 h puts a green "نصر · الإعادة" or red "هزيمة · الإعادة" banner on
  its region. Tapping the region opens the replay (`ui-batch2/after-replay.png`) and clears the banner (seen ids on the
  device). Fights with an old text log just clear the banner. The return card already lists fights.

## Notes for the sites session

Pins and labels live in `map/RegionPins.ts` / `map/regionStatus.ts`, drawn by their own layer. MarchSheet's goal handling
is untouched. The quick attack (`screens/quickAttack.ts`) calls `api.march` with no goal, like the sheet's default; a new
"raid site" goal can sit beside it.

## Phone checklist (to do on a real phone)

- Can a thumb reach "هاجم بكل جيشي" and "المزيد…" on the sheet? Is the sheet clear of the region you tapped?
- Arabic on plates and banners (drawn with `textOnMap`, not `rtl: true`): no vanished or clipped words.
- Do the red pulse and the badges read as urgent without noise at the default zoom?
- Are 3 command chips enough, or should the tab names be shorter?

## Not done / limits

- Quick-train buttons could not be shown enabled in the demo (no barracks there). The "same as last time" chip only appears
  after a first train.
- Badge sizes follow the zoom (kept near 15 px); at the lowest zoom they overlap on crowded regions.

## Resource sites after the merge (M5 step 5)

Main was merged in, so the sites layer, the site sheet and the `raid` goal sit beside the new region sheet. The region
sheet's "المزيد…" lists the region's sites (one row each, through `extraMore`); tapping one opens the site sheet.

| Sites on the map (`?demo`, zoomed in) | Site sheet (tap a site)             |
| ------------------------------------- | ----------------------------------- |
| ![sites](ui-batch2/sites-map.png)     | ![sheet](ui-batch2/sites-sheet.png) |

Limits of these shots: the demo kingdom has no idle people, so no crew could be staffed and no workers or "+N" show on
my sites (only the empty rings). I could not reach a rival site in the headless driver (it zooms but cannot pan), so the
raid preview was not captured. In the site sheet, the tools button label ("جيب الأدوات ×1.5 · 60 خشب + 10 حديد") is
taller than its 96 px button and overflows; this is in `SiteSheet.tsx`, left as is.
