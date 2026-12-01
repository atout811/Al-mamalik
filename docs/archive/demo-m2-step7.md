# Demo — Milestone 2, step 7 (share)

```powershell
pnpm --filter @mamalik/client dev
```

1. Open `http://localhost:5173/?demo&share=demo`: the public share page. No login; the ~60 s replay plays with controls, lessons and the text report. Close goes to the app.
2. In `?demo` → tab الجيش → تقارير المعارك: each battle has **انسخ لينك للواتس** (copies an Arabic message with the link) and **الغي اللينك**. In demo the link is a fake token.
3. Real server: `POST /battles/:id/share` → `{token}`; open `http://localhost:3000/s/<token>` for the Open Graph preview page (redirects to the app), `GET /shared/<token>` for the JSON. Set `APP_URL` in `.env` when the client is on another host.

Live fights still store M1 logs, so a real shared link shows the text report; v2 logs play as a replay. Code: `apps/server/src/services/share.ts`, `apps/client/src/share/`. Tests: `apps/server/src/share.test.ts`.
