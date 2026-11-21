# M4 step 6 — Feedback and guidance

Run `pnpm --filter @mamalik/client dev` and open `/?demo`. The fresh demo kingdom is reset when you reload the page.

1. Tap **ابني مزرعة** at the bottom of the map, open the offered plot and tap **ابني**. In about 14 seconds the
   farm result appears. Tap the food chip to see the capital and farm rates and the army upkeep row.
2. Reopen guidance and collect the wood reward. Follow the barracks link, build it and reopen the quest. Train
   the 10 spearmen, then collect the food reward. The demonstration batch takes about 8 seconds.
3. Open the first-land quest and send the spearmen to the suggested bandit camp. A march takes about 12 seconds.
   The map changes owner after the win. The capture line appears and you can collect the gold reward.
4. Tap your castle or a region. The card shows roughly how many troops an attacker needs. Add a wall at the
   capital to see the estimate rise. Check the gold glow on a rare region such as **منجم العنبر**.

The guidance sheet also holds today's moves and recent results. A real incoming army is suggested ahead of the
bandits and affordable upgrade. The first-day demonstration starts without incoming armies.

Screenshots at 390×844 are in [docs/visuals/m4-06](visuals/m4-06/). Check on a phone at 360–430 px that the Arabic
wraps cleanly with Cairo and Aref Ruqaa, the sheets scroll without moving the map, and the resource chips and
quest actions all respond in the right place.

The SQL migration `20261121001900_kingdom_guidance.sql` adds two columns to existing tables. It was tested against
local PGlite.
