# Demo — M1 step 8 (daily journal)

1. Every day at 09:00 Cairo the worker publishes "جرنال الممالك" for each season (a `daily_journal` scheduled event
   that books the next day's one). Every player gets a push: "جرنال اليوم N طلع".
2. Open the new **الجرنال** tab: the latest 7 journals, newest first. Each has the group text (battles, captured
   regions, ranking by regions, بطل/خيبة اليوم) and a button **انسخ للواتس** (plain text, emojis and line breaks kept).
3. Under each one, "ملخص مملكتي" is private: your battles, finished buildings and training, incoming armies (with
   Cairo arrival time), region count and stock. It is never part of the copied text.
4. Look without logging in: `http://localhost:5173/?demo`, tab الجرنال.
5. API: `GET /seasons/:seasonId/journals` (members only). Tests: `npx vitest run` (shared `journal.test.ts`,
   server `journal.test.ts`).
6. The live test season already has its first journal booked for 21 Nov 07:00 UTC (09:00 Cairo). The worker must be running.
