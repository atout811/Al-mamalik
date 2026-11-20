# Demo — M1 step 4: worker + "building finished" push

## What was built

- **Worker** (`apps/worker`): every 10 seconds it finishes all due `scheduled_events` (oldest `fires_at`
  first), then sends the notifications those events queued. Safe to run more than once.
- **Outbox**: finishing a build adds a row to `push_outbox` inside the same transaction. The worker sends it
  afterwards, so a failed send is retried (up to 5 times) and never undoes game state.
- **Web Push**: `push_subscriptions` table, `GET /push/key`, `PUT` / `DELETE /push/subscription`, a service
  worker (`apps/client/public/sw.js`), a manifest, and a notifications card in the app with the iPhone
  "Add to Home Screen" instructions.
- Migration `20261120155204_push` (applied to the Supabase project).

## Try it

1. `pnpm --filter @mamalik/server dev`, `pnpm --filter @mamalik/worker dev`, and the `client` launch config.
2. Log in, open the kingdom, press **فعّل الإشعارات** and allow. (On iPhone: install to the home screen first.)
3. Start a build and close the tab. When the timer ends, the worker logs `1 event(s), 1 push(es)` and the
   notification appears: «خلص مزرعة (مستوى 1) في …».

## Not done / not verified

- Not tried on a real phone or with a real push service yet. Tests use a fake sender.
- The icon is an SVG placeholder; iOS needs PNG icons (180×180, 192, 512) for a proper home-screen icon.
- `VAPID_SUBJECT` in `.env` is a placeholder mailto; set a real contact.
