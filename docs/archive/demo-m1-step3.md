# Demo — M1 step 3: build, upgrade, queue

1. `pnpm dev` (server :3000, client :5173) and open the kingdom screen of a joined player.
2. Under **أراضيك** open **ابني أو طوّر** on the plains region and press **ابني** next to the farm. The cost leaves
   the stock at once, and the farm appears in **الطابور** with a countdown (1 minute).
3. Queue more: two builds run at once, three more wait (`مستني دوره`). A sixth is refused.
4. When the countdown ends the farm shows up on the land and the food rate goes up by 40/hour.
5. **إلغاء** on any entry refunds it in full and starts the next waiting build.
6. Upgrading above the castle level is refused until the castle is upgraded.

Tests: `pnpm test` (build rules, economy, and the API flow with timers and a 10-day-late completion).
