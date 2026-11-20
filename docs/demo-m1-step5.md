# Demo — M1 step 5: world map

## What was built

- **`GET /seasons/:seasonId/map`** (`apps/server/src/services/map.ts`): all regions (position, terrain, owner,
  total bandit troops) and all adjacency edges. 404 if you have no kingdom in that season. The exact bandit
  garrison is never sent, only the total.
- **Phaser 4 map** (`apps/client/src/map/WorldMap.tsx`): regions as dots coloured by owner (stable colours,
  sorted by kingdom id), yellow ring on your own regions, ⚔ on bandit-held land, blue lines for river
  crossings. Tap a region for details. The map screen is lazy-loaded so Phaser isn't downloaded at login.
- A **الخريطة** button on the kingdom screen opens it.

## Try it

1. Start `server` and `client` launch configs, log in, open your kingdom, press **الخريطة**.
2. Tap regions: yours show «إقليمك», the rest «قطاع طرق ⚔ (N مقاتل)».

Not tried in a real browser with a login yet (magic link needs a real inbox).
