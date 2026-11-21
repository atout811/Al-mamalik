# M3 step 4 — Region fields

Open the client dev server at `http://localhost:5173/?demo` in a 360–430px viewport.

1. Tap your fortified forest outpost **غابة الصقر**. The field opens with five positions and troop counts.
   Tap a position to see its effect and the troops stationed there.
2. With the camp selected, press and hold a troop token and drop it on the hill or forest edge. Tapping a token
   and then a position also works. Use the lower-right control to switch between five troops and the whole group.
3. Tap **صمود**, **أخّر وانسحب**, or **كمين**. Delay lets you adjust the loss percentage with **−** and **+**.
   Tap **احفظ**, go back, and reopen the field to check the saved placements. Ambush is available in forests.
   Other kingdoms' fields show terrain and fort level.
4. Drag the capital's army toward **جبل العنبر**. The route ends early at the enemy fort in **أحراش العنبر**.
   Release to see the approach direction. In the command sheet, open the forest battle report with
   **شوف الإعادة** to see the terrain positions, spawn locations, and fort in the existing replay player.

The command is `PUT /kingdoms/:kingdomId/regions/:regionId/field`. It accepts `stance`, `placements` keyed by
position ID and unit type, and `fallbackLossPct` for delay. Saved orders appear in the owner's kingdom view.
The map supplies fort levels for the route preview. Fights produce a version 2 log.

The fixed-seed tests vary placement, stance and entry side with identical army rosters. Server tests cover
interception and warning, field command validation, capture, and delivery of fallback survivors.
Apply `supabase/migrations/20261121001800_region_fields.sql` before using the live API.
