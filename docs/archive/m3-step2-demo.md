# M3 step 2 — demo note (living map, drag to march, region card)

Open the client with `?demo` (dev server) at 360–430px. Nothing needs a login.

1. **Score bar** (top of the map): "المركز 3 من 5 · 150 نقطة · باقي 20 يوم". Tap it for how points are earned and the table.
2. **Living map:** my columns walk the road (count + time left), a siege shows tents with fires, rare land glows gold, regions show what they produce, mine show a fort sprite and a `⚔ N` garrison banner, a fresh fight shows a `⚔` mark, an incoming enemy army shows `⚠`. Supply lines between my regions are green when joined to the capital and red when cut.
3. **Drag to march:** long-press (0.4 s) a region that holds an army, drag to any region. The road lights up, the banner shows travel time and what lies on the way; release → confirm sheet (units, time, arrival) → "يلا" calls the existing `march` command. Ordinary swipes still pan.
4. **Region card** (tap a region): mine → production, garrison, fort, supply line, build/upgrade (the old Kingdom tab's menu), send troops, enter the capital, scout (disabled, comes later). Neutral → bandit estimate range, production, points. Enemy → owner, last-seen, attack.
5. **Kingdom tab removed.** Builders queue, training, armies, battle reports and rates live in the sword button on the map ("مركز القيادة"). The capital screen has a 🗺 button back to the map; the map card of my capital has "ادخل العاصمة".

API additions: `GET /seasons/:id/map` now also returns `scores` (ranked, with breakdown), `season {startsAt,endsAt}` and `hasIron` per region; kingdom `armies[].path` while marching. Points live in `packages/shared/src/config/points.ts`, scoring in `season/score.ts`.

Tests: `pnpm test` (score, map helpers, server map scores). Browser check done in the preview at 375px; the preview pane did not draw Phaser text labels (also true for existing labels), so garrison banners and ETA text were not seen there.
