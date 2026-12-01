# Demo — M2 step 2 (fortifications)

1. `pnpm dev` (or the `client` launch config), open `http://localhost:5173/?demo`, tab **العاصمة**.
2. Press **صمّم الدفاع**. Pick a piece (سور خشب / سور حجر / بوابة / برج / خندق / حفرة خوازيق / زيت مغلي / امسح) and tap grid cells. Pan and pinch still work (a tap moves less than 8 px).
3. Starter layouts: **الحلقة الخشبية**, **القلعة الحجرية**, **الخندق والسور** fill the draft in one tap. **فضّي الكل** clears it.
4. The bar shows new / demolished counts, cost and build time, or the Arabic reason the edit is invalid (e.g. a gate must touch a wall). **ابني** is disabled until it is valid and affordable.
5. In `?demo` the edit is checked with the real shared rules and applied at once. Against the real server it becomes a timed batch: the capital shows ghost pieces and a countdown with a cancel (full refund) button; when it ends the pieces appear and a push goes out.

API: `POST /kingdoms/:id/fortifications` `{ remove: [{col,row}], place: [{kind,col,row}] }`, `DELETE /kingdoms/:id/fortifications/order`. `GET /kingdoms/:id` now has `fort: { pieces, order }`.
Not tried on a real phone yet.
