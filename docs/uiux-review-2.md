# UI/UX review 2: every flow, deeper (2026-11-22)

Second review, after `docs/uiux-review.md` and the work it led to (UI batches 1 and 2, mobile polish, M5 steps 1–7).
It does not repeat that review. It walks **every flow** from the code and from new captures. It looks for what the
first pass could not see: where taps land, what happens off-screen (push, email, WhatsApp), and what a player who opens
the app for five minutes a day actually has to do.

**This is phase 1 (research, audit, spec). No game code changed.** Implementation follows in the batches of section 5,
after M5 step 8 (raids, burning, repair) is merged.

## 0. Top 10 findings, in plain words

1. **Every push opens the app at the start, not at the thing.** All 35 push calls on the server send `url: '/'`, the service worker
   only focuses an open tab without moving it, and the client reads no deep link. "The attack on your capital starts now,
   watch" lands on the map. (F14, S1)
2. **On iPhone, the magic link can log in the wrong app.** Push on iOS needs the home-screen app. The link in the email
   opens in Safari, which on iOS has its own storage, so the home-screen app may stay logged out. A 6-digit code would
   avoid this. Check this on a real phone first. (F1, S1)
3. **Taps on the map often open the wrong thing.** Site icons sit on top of regions and take the tap. Tapping your own
   region or an enemy capital opened a site sheet in the captures. Sheets do not close when you tap outside them, and two
   sheets can stack. (F7, S1)
4. **The first ten minutes have no hand to hold.** The first quest is "ابني مزرعة". A new capital shows unlabeled empty
   plots. Tapping one says "السوق · المبنى ده لسه مش متاح", and the dock says "المهاجم محتاج حوالي 0 جندي". Nothing points
   at the fertile land. (F2, S1)
5. **Rule 3 can't be seen.** Nothing on screen says "night truce, armies are stopped until 9". The absence shield in the
   GDD does not exist yet. The return card leads with "تحركاتي" even when an army is coming. At 360×640 its buttons are
   below the fold. (F3, S1)
6. **Diplomacy, the heart of rule 1, is a form.** A pact is: tab, pick a kingdom from a list, type the duration in hours on
   the keyboard, send. The kingdoms have no faces, there is no "what we are to each other", and nothing sits on the map.
   The empty state reads "مفيش عهود هنا." (F11, S2)
7. **Kingdoms can't be told apart by colour.** There are 14 earthy pigments, handed out by sorted id. You can't choose one
   and they aren't stable between seasons. Several are near twins (rust, brick, brown; olive, khaki). There is no
   emblem and no legend, and colour is the only cue. This fails colour-blind players and anyone in sunlight. (A11y, S2)
8. **The Arabic numbers came back, and an Arabic zero looks like a dot.** The popularity sheet uses `ar-EG` digits again
   ("٤٦ من ٨٠", "٥٠٪"). A zero change shows as "الرضا (٠)", which reads as "(·)". Durations read like a stopwatch
   ("2س 00د") rather than speech ("ساعتين"). (F4, S2)
9. **The season has no ending and no story arc on screen.** Phases arrive only as a push. There is no season-end
   ceremony, no "سجل الملوك" and no titles, though the GDD calls them the only thing that carries over. The journal is
   plain text that you copy by hand. (F13, F15, S2)
10. **Some screens are still website forms:**
    - Training is a stepper. Red means minus and blue means plus, so colour stands for a sign, not importance.
    - The "درّب" button is disabled with a red sentence and no way to the barracks.
    - The capital dock has two red primary buttons.
    - The replay still shows a raw tick counter ("22/40") and "الحرارة".
    - Close buttons sit in the top-right corner. (F5, F9, S2)

The batch list is in section 5.

## Method and limits

- **Code walk:** every screen in `apps/client/src` (screens, map, kingdom, replay, ui, share), `push.ts`,
  `public/sw.js`, and every route in `apps/server/src/app.ts` plus the push calls in `services/*.ts`.
- **Captures:** 32 shots in `docs/uiux2/`. Each comes from the real client in demo mode (`?demo`, `?demo&visuals`,
  `?demo&away`, `?demo&live`, `?battledemo=…`). They were taken in headless Edge through Playwright with mobile emulation
  (touch, DPR 3), safe-area overrides (47/34 px at 390 and 430, 24/24 px at 360) and a fixed clock (12:00 Cairo, and 02:30
  for the truce shot). Sizes: 360×640, 390×844 and 430×932. Shots are saved at CSS-pixel size as JPEG. The capture scripts
  are kept out of the repo (pattern as in `docs/mobile-polish-demo.md`).
- **Not seen:**
  - real login, profile and season join: this worktree has no `.env`, so the login shot shows the config error
    (`10-login.jpg`);
  - the march sheet in full;
  - scouting results;
  - market and gifts with data;
  - a vassal's screens.

  These were judged from code.

- **Not tried on a real phone.** Haptics, the iOS magic-link problem and Arabic shaping all need one (see the checklist at
  the end).
- **Sources:** web search. Where only a summary or snippet was readable, the item is marked _(secondary)_. Quotes are
  kept under 15 words.

Severity: **S1** loses the player or breaks a promise (a rule, a push), **S2** friction or confusion in a weekly flow,
**S3** polish.

---

## 1. Principles (new ones, with sources)

The first review's 23 principles still hold (thumb zone, minimal HUD, status visible, juice, RTL numerals…). These add
what it lacked: flows across apps, the social layer, and accessibility.

| #   | Principle                                                                  | Source                                                                                                                                                                                                                                                                                                                                                                    | What it means for us                                                                              |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| P1  | **Every notification lands on its exact screen.**                          | OneSignal: every push "should land the user on the exact screen" ([guide](https://onesignal.com/blog/onesignal-guide-push-notification-best-practices-2026)); web.dev shows `clients.openWindow(url)` per notification ([patterns](https://web.dev/articles/push-notifications-common-notification-patterns))                                                             | A push is half of the async loop. Ours all open `/`.                                              |
| P2  | **Collapse related notifications with a `tag`.**                           | web.dev: reusing a tag replaces the earlier notification ([patterns](https://web.dev/articles/push-notifications-common-notification-patterns))                                                                                                                                                                                                                           | A 3 h march sends warnings, siege ticks and results. They pile up today.                          |
| P3  | **Ask for push after the value is clear, through your own prompt first.**  | web.dev "Permission UX": double permission, the airline asks after booking ([article](https://web.dev/articles/push-notifications-permissions-ux)); a blocked prompt can't be asked again                                                                                                                                                                                 | Ask after the first build starts ("أبلغك لما تخلص؟"), never cold.                                 |
| P4  | **Settings for each notification type, and an easy way out.**              | web.dev Permission UX (same page); Clash Royale has distinct alert types ([wiki, secondary](https://clashroyale.fandom.com/wiki/Notifications))                                                                                                                                                                                                                           | One on/off switch is all we have. A 28+ player with a job wants attacks, not festivals.           |
| P5  | **Short first-run, teach by doing, attack early.**                         | Boom Beach's tutorial takes under 2 min against more than 6 for CoC; both follow attacked → build → army → attack back ([Game Developer](https://www.gamedeveloper.com/business/clash-of-clans-vs-boom-beach-part-1-the-hook))                                                                                                                                            | Our day-one quests are right, but nothing on screen leads you through them.                       |
| P6  | **Empty states teach and offer the next step.**                            | NN/g: empty states help users "get started with key tasks" ([video](https://www.nngroup.com/videos/empty-states-in-application-design-guidelines/), [article](https://www.nngroup.com/articles/empty-state-interface-design/))                                                                                                                                            | "مفيش عهود هنا." and "مفيش جيوش لسه" are dead ends.                                               |
| P7  | **Tap anything, get an answer; one tap, one meaning.**                     | Polytopia: "tap somewhere and information pops up"; reviewers praise its target sizes ([TouchArcade review](https://toucharcade.com/2016/04/20/super-tribes-review/), secondary)                                                                                                                                                                                          | Our sites and regions compete for the same tap.                                                   |
| P8  | **A modal sheet closes on a scrim tap, and the scrim is visible.**         | Material: tapping the scrim "dismisses both the modal bottom sheet and scrim" ([Material sheets](https://material.io/components/sheets-bottom))                                                                                                                                                                                                                           | Our sheets ignore taps outside and can stack.                                                     |
| P9  | **A small, clear split between player and system.**                        | Townscaper: "radically casual… simple interaction model" ([PC Gamer](https://pcgamer.com/townscapers-developer-on-how-its-radically-casual-design-is-inspiring-a-new-wave-of-low-stress-builders-to-adapt-the-blueprint)); Bad North resisted complexity ([PocketGamer.biz](https://www.pocketgamer.biz/interview/68638/indie-spotlight-plausible-concept-on-bad-north/)) | Each screen should hold one decision. Our popularity sheet holds three (tax, rations, festival).  |
| P10 | **Defence log, revenge and live spectating close the loop.**               | CoC: Revenge from the defense log; you can spectate a live attack from it ([Supercell notes](https://supercell.com/en/games/clashofclans/blog/release-notes/get-ready-for-ranked-update), [PocketGamer](https://www.pocketgamer.com/clash-of-clans/revenge-button-makes-a-return), secondary)                                                                             | After a defeat we show a replay. We should offer "رد الضربة" with the plan pre-filled.            |
| P11 | **Other players' help is one tap, and it appears where you already look.** | Rise of Kingdoms Alliance Help: a hand icon on the building, "Help All" on login ([BlueStacks guide](https://www.bluestacks.com/blog/game-guides/rise-of-kingdoms/rok-ultimate-alliance-guide-en.html), secondary)                                                                                                                                                        | Pacts and gifts should be one-tap acts with faces, shown on the map.                              |
| P12 | **Share through the OS share sheet.**                                      | web.dev Web Share: `navigator.share({text})` after a user tap; text alone is fine ([article](https://web.dev/articles/web-share))                                                                                                                                                                                                                                         | The journal and replays copy to the clipboard, so the player has to switch to WhatsApp and paste. |
| P13 | **Arabic needs more size and line height than Latin.**                     | Material: Arabic needs extra line height ([language support](https://m2.material.io/design/typography/language-support.html)); UAE design system: 16 px minimum, line height 1.5 ([typography](https://designsystem.gov.ae/guidelines/typography))                                                                                                                        | Our body text is 13–15 px and muted captions are smaller.                                         |
| P14 | **No essential information by colour alone; at most 8 distinct colours.**  | Game Accessibility Guidelines (basic level) ([site](https://gameaccessibilityguidelines.com/)); Okabe–Ito palette, 8 colours ([NYU](https://siegal.bio.nyu.edu/color-palette/))                                                                                                                                                                                           | 15 players cannot each get a safe colour. Add an emblem.                                          |
| P15 | **Let players set the text size.**                                         | GAG and Xbox XAG 101 ([XAG 101](https://learn.microsoft.com/gaming/accessibility/xbox-accessibility-guidelines/101))                                                                                                                                                                                                                                                      | Players are 28+ and some wear reading glasses.                                                    |
| P16 | **Haptics short, tied to events, used sparingly, matched to sound.**       | Apple HIG "Playing haptics" ([HIG](https://developer.apple.com/design/human-interface-guidelines/playing-haptics))                                                                                                                                                                                                                                                        | A tick on build placed, a thud on impact, nothing on routine scrolls.                             |
| P17 | **Motion: short and functional for utility, longer for "moments".**        | Material: standard ~300 ms against emphasized ~650 ms ([M1 duration](https://m1.material.io/motion/duration-easing.html))                                                                                                                                                                                                                                                 | Sheets 220–280 ms; collect and victory beats 500–700 ms.                                          |

---

## 2. Inventory: every flow, its taps and screens

Taps are counted from the app already open on the map, best case, today's build. "Type" means a native text field.

| Flow                                        | Steps today (screens)                                                                                                                                              | Taps                           | Sev          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------ |
| F1 First launch → map                       | Title+login (type email, "ابعتلي اللينك") → mail app → link → browser → Profile (type name, "يلا") → Seasons (type kingdom name, "أسّس مملكتك") → loading → map     | 4 taps + 3 typing + app switch | S1           |
| F2 First quest "ابني مزرعة"                 | Strip "افتح" → Moves card → "مهام أول يوم" → quest card → no button to the place → tab العاصمة → loading → find fertile deposit (unlabeled) → tap → ghost → hammer | 6–9 + guesswork                | S1           |
| F3 Daily return                             | Open → return card → read → "تمام" or a row                                                                                                                        | 1–2                            | S1 (content) |
| F4a Build on a region                       | Tap region → (site sheet may open instead) → "ابني أو طوّر" → BuildMenu → pick                                                                                      | 3–4                            | S2           |
| F4b Place in capital                        | Tab العاصمة → loading 1–3 s → tap deposit → ghost → hammer                                                                                                         | 3                              | S2           |
| F4c Collect                                 | Tap a region with a crate                                                                                                                                          | 1                              | ok           |
| F4d Popularity                              | Tab العاصمة → "الشعب" → tax chip / ration chip / festival                                                                                                          | 3                              | S2           |
| F5a Train                                   | Tab الجيوش → unit chip → "درّب +5" (or stepper + "درّب")                                                                                                             | 2–3                            | S2           |
| F5b Dismiss                                 | Tab الجيوش → army row → "سرّح" → confirm                                                                                                                            | 4                              | ok           |
| F6 Staff a site                             | Tap site → "+" ×N → confirm                                                                                                                                        | N+2                            | S2           |
| F7a Attack (2-tap)                          | Tap enemy region → "هاجم بكل جيشي"                                                                                                                                 | 2 (if the tap is not stolen)   | S1 (tap)     |
| F7b Drawn plan                              | Region → "غيّر الخطة" → "ارسم الخطة…" → side → drags → "خلّص الخطة" → "يلا"                                                                                          | 7+                             | S2           |
| F7c Raid a site                             | Tap site → "غارة على الموقع" → march sheet → "يلا"                                                                                                                 | 3                              | ok           |
| F7d Drag-to-march                           | Long-press region, drag to target → sheet → "يلا"                                                                                                                  | 2 + drag                       | ok (hidden)  |
| F8a Defender board                          | Tab العاصمة → "الحامية" → "وزّع الجنود…" → drags → "احفظ"                                                                                                           | 4 + drags                      | S2           |
| F8b Incoming attack                         | Push (opens `/`) → return card row → map flies → capital → "الحامية" → board                                                                                       | 5+                             | S1           |
| F9a Live battle                             | Push (opens `/`) → return card "مباشر" row → viewer                                                                                                                | 2 after push                   | S1           |
| F9b Replay                                  | Map banner "نصر · الإعادة" (1), or الجيوش → التقارير → "شوف الإعادة" (3)                                                                                           | 1–3                            | ok           |
| F9c Share a replay                          | الجيوش → التقارير → "انسخ لينك للواتس" → WhatsApp → paste                                                                                                          | 3 + app switch                 | S2           |
| F10 Scout                                   | Region → "غيّر الخطة" → "ابعت كشّاف" (inside the march sheet)                                                                                                        | 3, hidden                      | S2           |
| F11a Propose a pact                         | Tab العهود → "كل الممالك · اختار" → kingdom → "اعرض عهد…" → type hours → send                                                                                      | 5 + typing                     | S2           |
| F11b Answer a pact                          | Push (`/`) → map letter pin on their capital → … → tab العهود → card → accept                                                                                      | 3–4                            | S2           |
| F11c Vassal / rebellion                     | Tab الجيوش → vassal card → "اختار جيش الثورة" → "عاين" → "أعلن…"                                                                                                   | 4–5                            | S2           |
| F12 Market / trade / gift                   | Tab العهود → chip → resource chips → amount → send                                                                                                                 | 4–6                            | S3           |
| F13 Journal to WhatsApp                     | Tab الجرنال → "انسخ للواتس" → WhatsApp → group → paste → send                                                                                                      | 2 + 4 outside                  | S2           |
| F14 Push opt-in                             | المزيد → الإشعارات → "فعّل" → OS prompt (iOS: install first)                                                                                                        | 4                              | S1           |
| F15 Season phases / Citadel / end           | Push "مرحلة …"; Citadel only on the map and in the score pull-down; no end screen                                                                                  | —                              | S2           |
| F16 Account, sound, sign out, other seasons | المزيد → "حسابي والمواسم"                                                                                                                                          | 2                              | S3           |

**States and edges that every flow shares:**

| State                             | Today                                                                                                                                              | Sev         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Loading                           | Full-screen "بنحمّل" / "بنفرد الخريطة" / "بنبني العاصمة" (capital rebuilt on every visit, `21-capital-loading.jpg`)                                 | S2          |
| Empty                             | Plain one-liners with no next step ("مفيش عهود هنا.", "مفيش جيوش لسه. درّب جنود من فوق.", "لسه مفيش جرنال…")                                        | S2          |
| Error / refused command           | `errorToast` in the HUD; specific Arabic messages for each code (`format.ts` `ERROR_MESSAGES`). Config errors leak developer text (`10-login.jpg`) | S3          |
| Offline / slow                    | No offline banner; the map falls back after 25 s; nothing queues a command                                                                         | S2          |
| Truce hours                       | Not shown anywhere on screen (`35-truce-map.jpg` at 02:30 looks like noon)                                                                         | S1          |
| Absence shield (GDD)              | Not built                                                                                                                                          | S1 (rule 3) |
| Season not started / ended        | Small text in Command; no ending                                                                                                                   | S2          |
| Text size, contrast, colour-blind | No text-size setting; 11–13 px captions; owner colours alone                                                                                       | S2          |

---

## 3. Flow-by-flow audit and redesign

Each flow gives: what is wrong (severity), the target flow, then hierarchy, motion and copy.

### F1. First launch, magic link, profile, season join

Files: `screens/Login.tsx`, `screens/Profile.tsx`, `screens/Seasons.tsx`, `App.tsx`, `push.ts`. Shot: `uiux2/10-login.jpg`.

**Problems**

- **S1 (verify on a phone). The magic link and the iOS home-screen app.** Push on iPhone works only in the installed app
  (`push.ts` returns `needs-install`). The email link opens in the default browser. On iOS the home-screen web app keeps
  its storage apart from Safari, so a player who installs first and then logs in may end up logged in only in Safari. The
  text "افتحه من نفس الموبايل" does not cover this. Supabase can send a 6-digit code with the same `signInWithOtp` call;
  the player types it back with `verifyOtp`. That keeps the whole login inside whichever app is open.
- **S2. Three screens of forms before any game** (email, name, kingdom name), each on a plain parchment card. Apple's
  advice, already cited in review 1, is to start at the game.
- **S2. A kingdom has no identity at birth.** There is no banner, colour or emblem choice, though the colour will be how
  everyone sees you for 21 days (see finding 7).
- **S3. Developer error copy** ("VITE_SUPABASE_URL … ناقصين") on the title screen. Players never see it in production,
  but the same `TitleNote` shows raw `errorMessage` for network failures.

**Target flow (4 taps, 2 typing, no app switch on iOS)**

```
┌──────────────────────────────┐   ┌──────────────────────────────┐   ┌──────────────────────────────┐
│     (painted map, slow pan)  │   │  اكتب الكود اللي وصلك        │   │   اختار رايتك                 │
│        الممالك               │   │  ┌─┐┌─┐┌─┐┌─┐┌─┐┌─┐          │   │  [🦁][🦅][🐪][⚓][🌙][🗡]     │
│                              │   │  └─┘└─┘└─┘└─┘└─┘└─┘          │   │  اسم مملكتك  [__________]   │
│  إيميلك [______________]     │   │  (أو دوس على اللينك في       │   │  اسمك للشلة  [__________]   │
│  [  ابعتلي كود الدخول  ]     │   │   الإيميل لو على نفس الجهاز) │   │  [      أسّس المملكة     ]  │
└──────────────────────────────┘   └──────────────────────────────┘   └──────────────────────────────┘
```

- One merged "found your kingdom" card: name, display name, banner (emblem + colour from the free ones). Join the only
  open season automatically. Show a season picker only when there are two or more.
- Motion: the banner drops onto the capital and the camera lands there (600 ms emphasized), and the first quest begins
  (F2).
- Copy:
  - "ابعتلي كود الدخول";
  - "اكتب الـ6 أرقام اللي وصلوك على الإيميل";
  - error: "الكود ده مش شغال. اطلب واحد جديد";
  - network: "النت فاصل. هنحاول تاني لوحدنا".

### F2. First session and the first quest (FTUE)

Files: `screens/Guidance.tsx`, `screens/MovesCard.tsx`, `kingdom/CapitalGrid.tsx`, `screens/CapitalScreen.tsx`. Shots:
`02-fresh-map.jpg`, `03-moves-card.jpg`, `18-capital-fresh.jpg`, `19-capital-tap.jpg`.

**Problems**

- **S1. The first quest has no route.** The strip "ابني مزرعة · افتح" opens a card of moves, then the quest list, and
  none of them takes you to the fertile deposit. In the capital the deposits are unlabeled (labels show only zoomed in or
  while placing), and the plots are dashed boxes.
- **S1. Wrong first answers.** Tapping an empty plot says "السوق · المبنى ده لسه مش متاح" (`19-capital-tap.jpg`), a no
  with no reason. The capital dock says "المهاجم محتاج حوالي 0 جندي" on day one, next to two red buttons about defence.
- **S2. No celebration** when a quest finishes. "استلم المكافأة" is a button in a list.
- **S2. Map labels on a fresh kingdom show "×0" under every own region** (`02-fresh-map.jpg`). A zero looks like an
  error.

**Target: a guided first 3 minutes, three beats in the style of Boom Beach (P5)**

1. **Build:** open the capital with the camera on the fertile patch. A pulsing gold ring and a hand point at it, with a
   bubble: "الأرض دي خصبة. دوس عليها وابني مزرعة". One tap shows the ghost farm already placed at the best spot; the
   hammer pulses. Tap → the build starts with dust, a tick haptic and "+1 مزرعة بتتبني · 2د".
2. **Train:** while it builds, the hand moves to the barracks plot (built free on day 1, or the quest unlocks it): "درّب
   5 حاملي رمح". One tap.
3. **Take:** the hand moves to the map tab, then to the weakest bandit camp ring: "أول إقليم ليك. هاجم". The 2-tap
   attack.

- Each beat ends with a short ribbon "تمّت!" + coin fly-out + reward (500 ms, sound `win-small`). The fourth beat is the
  push opt-in (F14).
- Rules: never block the screen (the scrim is light, and other taps work); "تخطّى" is always visible, and "اتعلم تاني"
  lives in More.
- Empty plots say what they are for and when: "هنا تبني السوق · بيفتح في المرحلة التانية", not "مش متاح".
- Hide the attacker estimate until the player has walls or soldiers; on day one show "عاصمتك محمية لحد …" instead.

### F3. The daily return

Files: `ui/ReturnCard.tsx`, `ui/away.ts`, `ui/useAway.ts`, `map/*` (incoming strip). Shots: `04-return-card.jpg`,
`22-live-return.jpg`, `30-return-360.jpg`, `35-truce-map.jpg`.

**Problems**

- **S1. The return card doesn't fit.**
  - With 5–6 rows at 390 px, the gains line is cut and the buttons fall below the fold (`22-live-return.jpg`).
  - At 360×640 only four rows show and no button at all (`30-return-360.jpg`).
  - The red X in the corner is the only visible way out.
- **S1. The main button is "تحركاتي" no matter what happened.** If an army is coming, the one thing to do is "جهّز
  الدفاع", which should take you to the defender board. A live battle and an incoming army get the same "!" treatment as a
  finished farm row.
- **S1. Truce and absence are invisible.** At 02:30 Cairo the map looks the same as at noon. A player who opens the app
  at night does not learn that nothing can hit them until 9. This is our best rule-3 message, and it goes unsaid. The
  absence shield (GDD "درع الغياب") is not built.
- **S2. The gains line is a sentence of numbers** ("دخل المخزن: +560 أكل · +560 خشب · …") with no icons, in green 13 px.
- **S2. Durations read like a stopwatch:** "غبت 10س 00د", "بعد 2س 00د", "تخلص بعد 25د 00ث" (`format.ts`
  `formatDuration`).

**Target**

```
┌──────────────────────────────────────┐
│ ☾ صباح الخير يا ملك النيل · غبت 10 ساعات │  ← title, 20 px
│ ┌──────────────────────────────────┐ │
│ │ ⚔  جيش سلطنة الصعيد جاي على      │ │  ← urgent band (red edge),
│ │    سهل الرمان · بعد ساعتين        │ │     max 2 rows
│ │    [ جهّز الدفاع ]                │ │  ← inline primary
│ └──────────────────────────────────┘ │
│  🏆 كسبت دفاع قلعة الشمال    إعادة ‹ │  ← news rows, 1 line each,
│  🏗 خلصت مزرعة 2 وحطّاب 1          ‹ │     grouped by kind
│  🪖 10 حاملي رمح جاهزين             ‹ │
│  [🌾 +560] [🪵 +560] [🪨 +360] [💰 +260]│  ← gains as chips with icons
│                       [ تمام ]        │  ← one secondary close, always visible
└──────────────────────────────────────┘
```

- Group the rows ("خلصت مزرعة 2 وحطّاب 1"): 1 urgent band + up to 4 lines + chips fits 360×640. Anything beyond that
  goes behind "و3 حاجات تانية". The card never scrolls.
- The primary action is chosen by context:
  - incoming army → "جهّز الدفاع" (defender board);
  - live battle → "اتفرج دلوقتي";
  - otherwise → "تحركات النهارده".
- **Truce on the map:** between 01:00 and 09:00 Cairo, dim the sky slightly, show a moon seal in the HUD, and add a thin
  strip "هدنة الليل · الجيوش واقفة لحد 9 الصبح". Marching armies show a tent icon. In the return card at night the title
  is "تصبح على خير. محدش يقدر يهاجمك لحد 9 الصبح".
- Motion: the card rises in 260 ms; rows stagger 40 ms; the gains chips count up for 600 ms with `coin` ticks.
- Copy, natural durations: "ساعتين", "ساعة ونص", "ربع ساعة", "أقل من دقيقة"; clock times "9 الصبح", "الساعة 4 العصر".

### F4. Capital: build, place, collect, popularity

Files: `screens/CapitalScreen.tsx`, `kingdom/CapitalGrid.tsx`, `kingdom/peoplePanel.ts`, `screens/BuildMenu.tsx`. Shots:
`05-capital.jpg`, `15-people.jpg`, `18-capital-fresh.jpg`, `21-capital-loading.jpg`.

**Problems**

- **S2. Two red primaries in the dock** ("صمّم الدفاع", "الحامية") and a blue "الشعب". There is no build entry at all:
  you build by tapping the ground, which you have to know already. "صمّم الدفاع" wraps onto two lines at 390.
- **S2. Numerals regression** in `peoplePanel.ts` (`toLocaleString('ar-EG')`) and `CapitalScreen.tsx:729`: "الناس ٤٦ من
  ٨٠", "٥٠٪", "(٢٫٨+)". A zero shows as "(٠)", which reads as "(·)" in `15-people.jpg`.
- **S2. The popularity sheet is three decisions on one long scroll:**
  - 5 tax chips (they wrap, leaving "قاسية" alone on a second row);
  - 4 ration chips;
  - festivals below the fold.

  The meter's label overlaps its marker. The effects are shown as "دهب في الساعة (+2.8) · الرضا (0)", in brackets,
  in 13 px muted text.

- **S2. The capital is rebuilt on each visit** behind "بنبني العاصمة" (`21-capital-loading.jpg`). Tapping your capital on
  the map goes straight to that loading screen, with no sheet in between. (Review 1 D8, still open.)
- **S3. The top card** ("سهل الرمان · الشعب راضيين · 50%") takes 70 px for a name you already know.

**Target**

```
┌──────────────────────────────────────┐
│ HUD                                   │
│                                       │
│      (town, full height, no top card) │
│   ☺ 50%  ← mood seal over the square,  │
│            tap = people sheet          │
│                                       │
│ ┌──────────────────────────────────┐  │
│ │ [ 🔨 ابني ]  [ 🛡 الدفاع ]  [ ☺ الشعب ] │  ← one strip, 56 px; ابني = primary
│ └──────────────────────────────────┘  │
│ tabs                                   │
└──────────────────────────────────────┘
```

- "ابني" opens a horizontal tray of building cards (icon, name, cost chips, time). Pick one, and the valid deposits glow
  with their output % ("هنا 100%", "هنا 70%"); tap a glow to place. This is the CoC "build menu" consolidation
  (review 1, principle 23) applied to placement.
- "الدفاع" opens a two-choice sheet: "وزّع الحامية" (board) and "معركة تجريبية" (tertiary). "صمّم السور" is the wall
  editor.
- The people sheet becomes **one slider per decision**, shown as a balance:

  ```
  الضرايب   هدايا ◀──────●──────▶ قاسية        +2.8 💰/س   ·   الرضا ±0
  الأكل     بلا  ◀────────●────▶ دبل           −4.6 🌾/س   ·   الرضا ±0
  [ 🎉 اعمل مهرجان · 300 أكل + 40 دهب · +20 رضا لـ12 ساعة ]
  ```

  Each notch snaps, with a tick haptic and the people in the square reacting live (they cheer at lower taxes). The
  numbers change colour as you drag. This shows the cost of a decision while you make it (rule 2).

- Keep the scene in memory between tabs. When it has to rebuild, show the last frame as a still image under a small
  spinner, not a full loading screen.

### F5. Training and dismissing

Files: `screens/Army.tsx`, `screens/Command.tsx`. Shots: `06-armies.jpg`, `33-armies-360.jpg`.

**Problems**

- **S2. Colour means a sign, not importance.** The stepper is red "−10 −" and blue "+ +10". Red is our primary/danger
  colour (C5 rule).
- **S2. A dead end.**
  - The disabled pink "درّب" button sits under a red sentence: "لازم تبني المبنى بتاع التدريب الأول في العاصمة".
  - There is no button to go and build it.
  - At 360 px the button is below the fold.
- **S2. The armies tab is titled with the kingdom name** ("مملكة النيل"), and its chips are "الجيوش / البنّايين
  والإنتاج / التقارير". The tab is called الجيوش but holds the builders queue and the rates.
- **S3. Upkeep is explained in a long sentence** ("المصاريف بعد التدريب: 10 أكل كل ساعة وهما في أراضيك (الأكل ×1.35 برّه)…").

**Target**

- Train from the **barracks in the capital**: tap the barracks, and a radial of unit faces appears; each tap trains 5,
  and holding repeats. Soldiers walk out of the gate (the CLAUDE.md "soldiers walk out of the barracks"). The armies
  tab keeps a compact "درّب" row for remote use.
- No barracks → the row shows "ابني ثكنة · 120 خشب · 5د" as the primary, and tapping it places the ghost in the capital.
- The stepper becomes neutral grey "−" and "+", with the quantity in a 20 px field and presets "5 · 10 · 25 · الأقصى".
- Upkeep becomes a single chip line: "🌾 −10/س · 👥 10 مكان".
- Rename tab chips to "الجيوش · المباني · التقارير". The title is the tab name; the kingdom name sits in the HUD pull-down.
- Dismiss stays 4 taps (a destructive action deserves the confirm). The confirm copy: "هتسرّح 10 رماة. مش هيرجعلك
  تمنهم، بس هتوفّر 10 أكل كل ساعة".

### F6. Staffing resource sites

Files: `screens/SiteSheet.tsx`, `map/sitesLayer.ts`. Shots: `11-own-tap-opens-site.jpg`, `12-sheets-stacked.jpg`.

**Problems**

- **S2. Staffing 8 workers is 8 taps on "+" then a confirm.** "رجّع العمّال" shows as a large disabled button while 0 are
  assigned.
- **S2. The sheet text is dense.** It says "0 خشب في الساعة (فاضي)" and "العمّال (أقصى 8، فاضل 26 من الناس)" in brackets,
  and the hint line at the bottom is 12 px.
- **S1. It opens when you meant the region** (see F7).

**Target**

- A row of 8 worker pawns. Tap the 5th pawn → 5 workers (a direct-manipulation stepper). The output preview updates:
  "5 عمّال · +38 خشب/س". The primary is "شغّلهم"; "رجّعهم" shows only when staffed.
- Tools are a toggle chip with the price: "🔨 أدوات ×1.5 · 15 خشب + 10 حديد".
- Step 8 adds burned and repair states. The sheet must keep one primary: "صلّح · 40 حجر · 20د" when burned.

### F7. Marching, the 2-tap attack, the plan board, goals and raids

Files: `map/WorldMap.tsx`, `map/sitesLayer.ts`, `screens/RegionCard.tsx`, `screens/quickAttack.ts`,
`screens/MarchSheet.tsx`, `replay/PlanBoardScene.ts`, `replay/PlanHud.ts`, `ui/panel/PanelScene.ts`. Shots:
`11-own-tap-opens-site.jpg`, `20-enemy-tap-opens-site.jpg`, `12-sheets-stacked.jpg`, `24-plan-attack.jpg`.

**Problems**

- **S1. Tap priority.** Site icons are drawn inside regions and win the hit test. In the captures:
  - tapping my region's label area opened "غابة · غابة الصقر" (a site);
  - tapping the enemy capital's castle opened "غابة الضباب" with "غارة على الموقع".

  The 2-tap attack, the main verb of the game, can start a raid on a forest by mistake.

- **S1. Sheets don't close on a tap outside, and they stack.** In `12-sheets-stacked.jpg` a resource sheet opened on top
  of a site sheet, and the HUD pull-down then opened over both (`13-hud-pull.jpg`).
- **S2. Drag-to-march is invisible.** It is explained only by one muted line inside the region sheet ("أو اضغط مطوّل
  على الإقليم واسحب لأي وجهة").
- **S2. On the plan board** (`24-plan-attack.jpg`):
  - five unit badges overlap in the bottom zone, and one is hidden;
  - the instructions are two dense lines in a wooden bar;
  - the board is 70% empty grass with the castle small at the centre;
  - the close X sits in the top-right corner.
- **S2. Goals are a row inside the march sheet.** Step 8 adds plunder, burn and siege. If those become more radio chips in
  a long form, the march sheet turns into exactly the form that CLAUDE.md bans.

**Target**

- **Hit-test order:**
  1. Your own army.
  2. The region at its centre and label.
  3. A site, only when zoomed into the detail tier, or on a second tap of the same region.

  A tap on a region with sites opens the region sheet, and its sites are listed as icon chips in it (one tap more).

- **One sheet at a time** (a small sheet manager in `App.tsx`):
  - opening a new one closes the old;
  - the scrim is a 25% dark wash, and tapping it closes;
  - dragging the sheet's handle down closes it;
  - the HUD pull-down closes any sheet.
- **Goal as the first choice on the sheet, not a form field:**

```
┌──────────────────────────────────────┐
│ عاصمة إمارة الدلتا · حامية ~40 · سور 2  │
│  [⚔ احتلال]  [💰 نهب]  [🔥 حرق]  [⛺ حصار] │  ← 4 goal tiles, icon + word; one selected
│  الفرص: 🟢 كويسة · خساير ~12 · يوصل 4س   │  ← preview strip updates per goal
│  [        هاجم بكل جيشي        ]        │  ← primary
│  ارسم الخطة ›        ابعت كشّاف ›        │  ← tertiary links
└──────────────────────────────────────┘
```

- **Drag-to-march, teach it once:** the first time a player opens an army sheet, a ghost hand drags from the army to a
  neighbour with a dotted arrow (1.2 s). After that it never shows again.
- **Plan board:**
  - the zones become three wide lanes, and the badges sit in a lane with 8 px gaps and a count;
  - the camera frames the wall plus the lanes;
  - the instructions become a one-line coach mark that disappears after the first drag ("اسحب الفرقة لجناح");
  - close moves to a bottom-left "رجوع".

### F8. Defence: garrison board and incoming attack

Files: `kingdom/GarrisonPanel.tsx`, `replay/PlanBoardScene.ts`, `screens/Army.tsx`, `map/RegionPins.ts`. Shots:
`16-garrison.jpg` (note: the people sheet was still open; see F7, sheets don't close), `25-plan-defend.jpg`, `04-return-card.jpg`.

**Problems**

- **S1. The incoming path takes 5+ taps** from the push to the board: the push opens `/`, then a return-card row flies
  the map, then the capital, then "الحامية", then "وزّع الجنود على أرض القلعة".
- **S2. The defender board opens with every badge stacked in the middle** (`25-plan-defend.jpg`) and a two-line
  instruction. "خطة تلقائية" and "الاحتياطي للفتحة" (the rule cycle) look like equal choices.
- **S2. There is no defence log.** After you are attacked you get a replay, but there is no list of "who hit me, what
  they took, and a revenge button" (P10).

**Target**

- Push "إنذار! جيش جاي" → the deep link `?go=defend` opens the defender board with a red top band "جيش سلطنة الصعيد ·
  يوصل بعد ساعتين · حوالي 40 جندي". From the push, that is 1 tap.
- Board: badges start where the auto plan puts them (the player edits, not builds from zero). The rule is one labelled
  toggle ("القاعدة: الاحتياطي يسد الفتحة ▾"). The primary "احفظ" sits bottom-right in the thumb zone.
- **Defence log** in Reports: each row shows the attacker's emblem, the result, what was lost, and "شوف · رد الضربة". Rule
  1 lives here: a revenge has a name and a face.

### F9. Live battle, report, replay, share

Files: `replay/LiveBattle.tsx`, `replay/ReplayHud.ts`, `replay/ReplayScene.ts`, `share/useShare.ts`, `screens/Army.tsx`.
Shots: `26-replay.jpg`, `22-live-return.jpg`, `m5-step7/*`.

**Problems**

- **S1. The live push opens `/`** (F14).
- **S2. Replay HUD:**
  - a raw tick counter "22/40" under the slider;
  - "الحرارة" (jargon) as an equal button;
  - "التقرير" as a button;
  - close in the top-right corner;
  - strength labels at 11 px ("مهاجمين 65", "مدافعين 18").
- **S2. Sharing happens only from the reports list,** never from the replay where the excitement is. It copies to the
  clipboard and the player must switch to WhatsApp and paste.
- **S3. No "after" beat.** At the end, the player goes back to the map without a summary card (losses, loot, points) with
  next steps.

**Target**

- HUD: the top shows two bars with emblems and counts at 16 px. The bottom has play/pause, speed and "⏭ النتيجة" on
  the left, and "شارك" on the right. "الحرارة" moves into a "⋯" menu, and the slider shows game minutes ("دقيقة 12 من 40").
- End card (500 ms rise, sound `win`/`lose`):

  ```
  نصر!  قلعة الشمال صمدت
  خسرت 6 · العدو خسر 41 · +5 نقط
  [ شارك مع الجروب ]   [ رد الضربة ]   [ رجوع للخريطة ]
  ```

- "شارك" uses `navigator.share({ text, url })` where available (P12), falling back to copy. The text is written for the
  group: "قلعة الشمال صدّت هجوم الصعيد 💪 شوفوا الإعادة: …".

### F10. Scouting

Files: `screens/MarchSheet.tsx` (`ابعت كشّاف`), server `scout.ts`.

- **S2. Scouting is buried in the march sheet,** behind "غيّر الخطة". In fog the region sheet says "ابعت كشّاف أو جيش
  يقرّب منه" but has no button for it.
- **Target:** in the region sheet for a fogged or rival region, "اكشف · 20 دهب" is a secondary button next to the attack.
  The result arrives as a map pin with an eye, and the sheet then shows "آخر كشف: من ساعتين · حامية 38 · سور 2".

### F11. Pacts, vassal and rebellion

Files: `screens/Politics.tsx`, `screens/RebellionSheet.tsx`, `screens/Army.tsx` (vassal cards), `map/RegionPins.ts`
(letter pin). Shots: `07-pacts.jpg`, `32-pacts-360.jpg`.

**Problems**

- **S2. Politics is a long form.**
  - Chips: العهود / تجارة اللاعبين / تاجر اللعبة.
  - A "كل الممالك · اختار" picker row.
  - Proposing means typing the duration in hours in a native number field.
  - The text is fee prose, and the empty state is "مفيش عهود هنا.".

  No faces, no relationship, no history. For a game whose first rule is "people and politics matter more than numbers",
  this is the weakest screen.

- **S2. A proposal is easy to miss.** It reaches you as a generic push and a small letter pin on the rival's capital,
  and answering it takes the tab, the picker and the card.
- **S2. Oathbreaker is shown only as text** ("ناقض العهد لحد …"). The GDD says "everyone sees it". It should mark the
  kingdom everywhere: map label, journal, HUD list.
- **S2. Vassal and rebellion live in the armies tab** as cards. Being a vassal is the biggest state change in the game
  (rule 4) and should colour the HUD and the capital.
- **Missing vs the GDD:** private messages ("الرسايل الخاصة"). Out of this review's scope as a feature, but the court
  layout below leaves a slot for it.

**Target: "الديوان" (the court), people first**

```
┌──────────────────────────────────────┐
│            الديوان                     │
│ ┌──────────────────────────────────┐  │
│ │ 🦅 سلطنة الصعيد · حسام           │  │  emblem + kingdom + player name
│ │ جار · ⚔ هاجمك امبارح  ·  المركز 2 │  │  relationship line
│ │ [ اعرض عهد ▾ ]  [ 🎁 ]  [ 💬 ]     │  │  pact preset, gift, (later) message
│ └──────────────────────────────────┘  │
│ ┌──────────────────────────────────┐  │
│ │ 🐪 إمارة الدلتا · محمد   🤝 عهد    │  │  active pact: shield badge
│ │ عدم اعتداء · فاضل 18 ساعة          │  │
│ │ [ جدّد ]   [ فك العهد (إنذار 12س) ] │  │
│ └──────────────────────────────────┘  │
│ ⚠ 🗡 مملكة الشمال ناقضة العهد لحد بكرة  │  oathbreakers band
│                 السوق ›                │  market behind one row
└──────────────────────────────────────┘
```

- Sort: proposals waiting for you first (gold edge, "قبول / رفض" inline), then neighbours, then the rest.
- "اعرض عهد ▾" opens presets "يوم · 3 أيام · أسبوع" with the fee on each, so there is no keyboard. Sending plays a wax
  seal stamp (400 ms, `seal` sound, tick haptic).
- On the map: a waiting proposal is a scroll pin on their capital. Tapping it opens the same card in a sheet, with accept
  and decline (2 taps from the map).
- Oathbreaker: a broken-seal icon beside the name on every label, row and journal line for 72 h.
- Vassal: the HUD shows a chain seal with "تابع لـ X · ثورة؟". The capital shows the overlord's banner on the keep.
  "الثورة" is the primary in that sheet.

### F12. Market, trade and gifts

Files: `screens/Politics.tsx`. **S3** for now (low use), but the layout is a form: resource chips, an amount field,
"دفعات من 100", and a sentence quote. **Target:** a two-pan scale. Pick what you give on the right pan and what you want
on the left; the quote shows as the scale tipping. A gift is a row action in the court (one tap → resource → amount
preset → send), and it plays a caravan walking on the map.

### F13. Journal and WhatsApp

Files: `screens/Journal.tsx`, server `services/journal.ts`. Shot: `08-journal.jpg`.

**Problems**

- **S2. The journal is the game's strongest social hook (GDD), and it is plain text.** It is the WhatsApp text inside a
  card, with emoji bullets. The battles in it can't be tapped, though the GDD promises replay links.
- **S2. "انسخ للواتس" copies and stops.** The player then switches app, finds the group, pastes and sends.
- **S2. Only reachable from its tab.** On the first open after 09:00, the journal should be the return card's headline,
  since it is "what opens the conversation every day".

**Target**

- A newspaper page: masthead "جرنال الممالك · اليوم 9", a big headline battle with its replay thumbnail (tap → replay),
  "اتغيرت إيده" region chips (tap → map), the ranking with up/down arrows, and "بطل اليوم" and "خيبة اليوم" as two
  portrait cards with emblems.
- Primary "ابعته للجروب" → `navigator.share({ text })`. On Android this opens the share sheet with WhatsApp; elsewhere it
  falls back to copy plus a toast "اتنسخ. افتح الجروب والزقه".
- The return card after 09:00 starts with "📰 جرنال اليوم 9 طلع · اقراه".

### F14. Notifications and push opt-in

Files: `push.ts`, `public/sw.js`, `screens/Notifications.tsx`, `apps/server/src/services/push.ts`, and the `enqueuePush`
call in each service. No shot needed: the problem is in code.

**Problems**

- **S1. No deep links.** Every `enqueuePush` passes `url: '/'` (army, battle, siege, vassal, sites, journal, lateGame,
  popularity, exposure, economyWatch, fortify, events). `sw.js` `notificationclick` calls `w.focus()` on any open window
  and never navigates it. The client reads no route from the URL (only `?share=`).
- **S1. No `tag`.** Siege ticks, march warnings and results stack up one by one (P2).
- **S1. Generic titles.** Many pushes are titled "الممالك" (army, events, fortify, popularity), so the lock screen gives no
  reason to open.
- **S1. The permission request is buried.** It sits on a page two taps deep, is never offered at the right moment, and on
  iOS depends on the install step (P3).
- **S2. No inbox.** The bell opens push settings unless an army is coming. Past alerts can't be read again in the game.
- **S2. No per-type switches** (P4).

**Target**

- Every push has `{ title, body, url: '/?go=<kind>:<id>', tag: '<kind>:<id>' }`, with titles that say the thing:

  | Event         | Title                                      | Body                           | Opens            |
  | ------------- | ------------------------------------------ | ------------------------------ | ---------------- |
  | Army coming   | ⚔ جيش جاي على سهل الرمان                   | من سلطنة الصعيد · يوصل 4 العصر | defender board   |
  | Battle starts | 🔴 المعركة بدأت                            | الصعيد بيهاجم عاصمتك · اتفرج   | live viewer      |
  | Battle ended  | 🏆 نصر في سهل الرمان / 💔 خسرنا سهل الرمان | خسرت 6 · خدت 120 دهب           | end card         |
  | Pact proposal | 🤝 الدلتا عايزة عهد                        | 3 أيام · 40 دهب لكل طرف        | court card       |
  | Build done    | 🔨 المزرعة خلصت                            | مستوى 2 · +45 أكل/س            | capital, focused |
  | Journal       | 📰 جرنال اليوم 9                           | الشمال اقتحمت الوادي…          | journal          |

- `sw.js`: find a client, `client.navigate(url)` then `focus()`, or `openWindow(url)`. Also `postMessage({ go })` so the
  React shell can route without a reload.
- Opt-in: after the first build starts, a parchment bubble asks "أبلغك لما المزرعة تخلص؟ وكمان لو حد جه عليك؟" with
  "آه، بلّغني" and "بعدين". Only "آه" calls `Notification.requestPermission()`. On iOS Safari the bubble shows the install
  steps with a drawn share icon.
- Notifications page: a list of the last 30 alerts (from the push outbox, read-only), plus switches grouped as حرب
  (always on, explained), عهود, بنا وتدريب, جرنال, موارد.

### F15. Season phases, the Citadel and the season end

Files: server `services/lateGame.ts`, `services/seasons.ts`, client `App.tsx` (score help), `map/mapLive.ts`.

**Problems**

- **S2. Phases arrive as a push** ("مرحلة …") and as lines inside the score pull-down. Nothing on the map changes when
  phase 2 or 3 opens.
- **S2. The Citadel's hourly points are invisible** while you hold it. There is no ticking counter or crown on the HUD.
- **S2. There is no end.** The seasons list hides ended seasons. There is no final ranking screen, no titles (ملك
  الموسم، أمير الحرب، الصامد، الثعلب، التاجر), and no "سجل الملوك". The GDD says titles and records are the only thing
  that carries over.

**Target**

- **Phase change:** a one-time full-screen banner (a scroll unrolls, 700 ms) the first time you open the app in a new
  phase: "المرحلة التانية: القلعة الكبرى اتفتحت". It explains what opened in 2 lines and has a "وريني" button that flies
  the map to the Citadel.
- **Season clock in the HUD pull-down:** "اليوم 9 من 21 · المرحلة 2". A thin progress line under the HUD shows the
  phase colours.
- **Citadel holder:** a crown seal in the HUD with "+2/س", and a glowing crown on the map.
- **Season end:** "حفلة آخر الموسم".
  - A podium with the top 3 emblems.
  - Each title on its own card, 2.5 s each, tap to skip. Each card carries a sentence ready to share ("حسام الثعلب: 3
    خيانات ناجحة 🦊").
  - The whole thing shares as one image (a canvas snapshot), if `navigator.share` accepts files.
  - After that, the "سجل الملوك" page lists all seasons with their titles.

  Server work: store season results (a migration); the scores exist already.

### F16. Account and settings

Files: `screens/Profile.tsx` (`Account`), `ui/nav/TabBar.tsx` (More), `ui/sound.ts`. Shot: `09-more.jpg`.

- **S3.** More holds: الإشعارات, حسابي والمواسم, الصوت, الموسيقى. Account shows the name, email, sound, music, "خروج" (red, a
  primary colour for a destructive rare action) and the seasons list.
- **Target:**
  - More becomes a sheet of 6 tiles: الإشعارات, حجم الخط (A− A A+), ألوان واضحة (emblems on), الصوت, الاهتزاز,
    حسابي.
  - "خروج" becomes a grey tertiary at the bottom with a confirm.
  - Add "اتعلم تاني" (replay the FTUE) and "إزاي بتتكسب النقط" (the score help, now only in the pull-down).

### Cross-cutting: empty, error, loading, offline

- **Empty states (P6):** each names the next action as a button.
  - "مفيش جيوش لسه" → [ابني ثكنة] or [درّب 5 حاملي رمح].
  - "مفيش عهود" → the court still lists the kingdoms, with "اعرض أول عهد".
  - "لسه مفيش جرنال" → "أول جرنال بكرة 9 الصبح. لحد ما يطلع: [شوف الترتيب]".
- **Refused commands:** keep the specific messages, but show them next to the control that failed (a shake on the
  button + 2-line note under it) rather than only in the HUD toast at the top.
- **Offline:**
  - a slim strip under the HUD, "النت فاصل · بنحاول نوصل", that leaves the map usable;
  - commands disabled with a cloud icon;
  - a soft retry with back-off.
- **Loading:** never full-screen after the first boot. Keep the last frame and add a corner spinner.

### Cross-cutting: accessibility

- **Owner colours (S2):** 15 players can't all get a colour-blind-safe hue (P14 caps it at 8). Give each kingdom an
  **emblem** (lion, eagle, camel, anchor, crescent, sword, palm, tower, falcon, horse, key, star, scorpion, lotus,
  crown), chosen at join, and draw it on region labels, army banners, pins and report rows. Pick colours from a curated
  set of 10–12 with enough lightness spread, and keep them stable per player for the season. Owner borders also get a
  pattern per diplomatic state: allies dashed, rivals solid.
- **Text size (P13, P15):** a global scale (1.0 / 1.15 / 1.3) applied in `ui/kit/text.ts`. Default body 16 px, nothing
  below 13 px.
- **Contrast:**
  - muted captions (`tone: 'muted'`) on parchment are light brown at 12–13 px. Lift them to ≥ 4.5:1.
  - The green gains text on parchment is low contrast. Use dark green or icons.
- **Touch:** HUD pull-down chips are about 40×36 px with near-invisible icons (`13-hud-pull.jpg`); make them 48 px with
  the same icons as the top chips.
- **Motion:** honour `prefers-reduced-motion` for camera shakes and the hit-stop, plus a setting.

---

## 4. Design system (cross-cutting)

### 4.1 Arabic type scale

Fonts stay as `ui/kit/text.ts` has them (a calligraphic display face for banners, a sans body face). Sizes are CSS px at
scale 1.0. The scale setting multiplies all of them.

| Role     | Size / line height                                | Weight           | Use                                        |
| -------- | ------------------------------------------------- | ---------------- | ------------------------------------------ |
| Display  | 30 / 1.3                                          | display font     | Screen banners (الديوان، الجرنال), victory |
| Title    | 22 / 1.35                                         | bold             | Sheet titles, return-card title            |
| Headline | 18 / 1.45                                         | bold             | Card and row titles                        |
| Body     | 16 / 1.6                                          | regular          | Sentences, row subtitles                   |
| Caption  | 14 / 1.5                                          | regular          | Hints, timers under rows                   |
| Micro    | 13 / 1.4                                          | bold, on a plate | Map labels and badges only                 |
| Number   | same size as its role, **tabular Western digits** | bold             | Every number, everywhere                   |

- Never wrap a button label. Shrink it to the role's minimum, and if it still doesn't fit, shorten the copy.
- Never use Phaser `rtl: true` (M5 rule). Mixed strings ("10 حاملي رمح") go through `kitText`'s RTL embedding.
- **Numbers:** Western digits only. Ban `toLocaleString('ar-EG')` with a lint rule or a grep test in CI. The "%" sign
  follows the number ("50%").
- **Durations in words:** "ساعتين"، "ساعة ونص"، "3 ساعات"، "ربع ساعة"، "دقيقتين"، "أقل من دقيقة". Use the clock form
  ("4 العصر") for anything more than 2 h away.

### 4.2 Colour roles

| Role           | Colour                        | Use only for                                        |
| -------------- | ----------------------------- | --------------------------------------------------- |
| Primary action | Red seal (existing)           | The one main act on a screen: هاجم، ابني، احفظ، أسّس |
| Secondary      | Blue seal                     | The other useful act: ابعت جيش، الحامية             |
| Tertiary       | Grey paper (C5)               | رجوع، بعدين، معركة تجريبية، خروج                    |
| Danger confirm | Red with a dark border + icon | سرّح، فك العهد (only in the confirm step)            |
| Urgent state   | Red pulse + ⚔ icon            | An army coming, a live battle                       |
| Good news      | Gold (not green) + ✓          | Built, won, collected                               |
| Bad news       | Dark red + ✕ icon             | Lost, burned                                        |
| Info / truce   | Night blue + ☾                | Truce, shield, protected                            |
| Muted text     | Brown at ≥ 4.5:1 on parchment | Captions                                            |

The stepper's − and + are grey, never red or blue. Colour is never the only carrier: each state colour comes with its
icon.

**Owner colours:** 12 curated pigments, hue-spread, each with an emblem. Stable per player. Your own kingdom is always
gold-outlined. Allies get a dashed border and rivals a solid one.

### 4.3 Buttons

- Sizes: primary 56 px tall, full width in sheets; secondary 48 px; tertiary 44 px text-like; tool seals 48 px round
  (`tools` block, existing).
- **At most one primary per view.** A destructive act is never primary until its confirm step.
- Positions: primary at the bottom of the sheet, in the thumb zone. Close is a "رجوع" or "تمام" at the bottom, plus a
  scrim tap and a swipe down. The corner X stays only as a backup.

### 4.4 Sheets, cards, toasts

- **Sheet:**
  - bottom, rounded parchment, handle at the top, max 75% of the height;
  - a 25% scrim that closes it on tap;
  - **one open at a time**;
  - title row (Title role), one summary line, actions, then "المزيد…".
- **Card:** a parchment block in a list. Title + one line + one trailing affordance (‹ or a small button).
  Tapping the card opens it, so never put two buttons on a list card.
- **Toast:**
  - the top strip under the HUD, 2.5 s, one line;
  - stack at most 2;
  - three or more events become the return card (existing B2 rule);
  - errors sit next to their control (see Cross-cutting).
- **Coach mark:** a hand + bubble + gold ring. It never blocks the screen, it is dismissed by the action it teaches, and
  each one is shown once.

### 4.5 Icons

- One drawn set (`ToolGlyph`-style, 2 px dark outline on a seal). No emoji in the game UI except inside WhatsApp text.
  The return card and journal use 🏆🏗🪖 today; draw them.
- Needed: food, wood, stone, iron, gold, horses, people, mood faces (5), sword (attack), shield (defend), eye (scout),
  scroll (pact), broken seal (oathbreaker), chain (vassal), moon (truce), tent (camped army), crown (Citadel), fire
  (burned, step 8), hammer (build/repair), flag (capture), sack (plunder), bell, share, plus 15 emblems.
- Direction: chevrons and back arrows mirror in RTL (‹ = forward); media controls and the replay slider don't
  (review 1, principle 20).

### 4.6 Motion timings

| Kind             | Duration              | Easing                  | Examples                                        |
| ---------------- | --------------------- | ----------------------- | ----------------------------------------------- |
| Press            | 80 ms down, 120 ms up | ease-out                | Every button and seal                           |
| Sheet in / out   | 260 / 200 ms          | decelerate / accelerate | All sheets, return card                         |
| Camera fly       | 450–600 ms            | ease-in-out             | Moves rows, push deep links                     |
| Coach-mark pulse | 1.2 s loop            | sine                    | FTUE rings                                      |
| Reward moment    | 500–700 ms            | emphasized (overshoot)  | Collect fly-out, quest done, pact seal, victory |
| Ceremony         | 2–3 s per card        | —                       | Phase banner, season end                        |

Routine screens get press and sheet motion only. Shakes and hit-stop belong to battles (review 1, principle 12). Honour
reduced motion.

### 4.7 Sound

There are existing CC0 packs (`ui/sound.ts`); this is a mapping, not new assets.

| Event                       | Sound                          |
| --------------------------- | ------------------------------ |
| Tap / sheet                 | soft `tap`, `page`             |
| Build placed / repair       | hammer knock                   |
| Collect                     | `coin` (pitch up per chip)     |
| Quest done / pact sealed    | short fanfare / wax `seal`     |
| Army coming (in app)        | low horn, once                 |
| Live battle start           | drum roll                      |
| Victory / defeat            | `win` / `lose`                 |
| Truce (first open at night) | quiet night ambience, no music |

Music is off by default for the 5-minute check-in, and on in battles. Every sound respects mute.

### 4.8 Haptics

- Android: `navigator.vibrate`, with patterns:
  - tick 10 ms on snap or place;
  - double 15-30-15 on collect or quest done;
  - thud 35 ms on impact or defeat.
- A "الاهتزاز" switch, on by default.
- iOS PWAs have no Vibration API. A Safari 18 switch input (`<input type="checkbox" switch>`) toggled from code is reported
  to tick the Taptic Engine. Treat this as an experiment to try on a phone, not a plan _(unverified)_.
- Never vibrate on scrolls, camera moves or routine toasts (P16).

---

## 5. Implementation plan: batches, one coding session each

Effort: S under 2 h, M half a day, L a day. "After step 8" means start once `m5-step8` (raids, burn, repair) is merged,
because it touches the same files or adds pushes, sheets and states that the batch must cover.

| #       | Batch                                                  | Fixes                                                                                                                                                                                                                                                                                  | Main files                                                                                                                                                                                               | Effort | Depends on                                                                                                |
| ------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| **R1**  | **Push that lands**                                    | Deep links `?go=<kind>:<id>` for every push; `tag`s; titles that say the thing; `sw.js` navigate + postMessage; the client router in `App.tsx`/`main.tsx` (defend, live, replay, court card, journal, capital focus)                                                                   | `public/sw.js`, `apps/server/src/services/push.ts` + every `enqueuePush` caller, `App.tsx`, `main.tsx`, a new `nav/deepLink.ts`                                                                          | M      | After step 8 (its raid/burn pushes need links too). Must come before R4's "جهّز الدفاع" and R9's live link |
| **R2**  | **Taps land where you mean**                           | Hit-test order region > site; sites listed in the region sheet; one sheet at a time; scrim tap + swipe to close; HUD pull-down closes sheets; 48 px pull-down chips                                                                                                                    | `map/WorldMap.tsx`, `map/sitesLayer.ts`, `screens/RegionCard.tsx`, `ui/panel/PanelScene.ts`, `App.tsx` (sheet manager), `ui/hud/HudCanvas.tsx`                                                           | M      | After step 8 (sitesLayer gets burned states)                                                              |
| **R3**  | **Numbers and words**                                  | Western digits in `peoplePanel.ts`/`CapitalScreen.tsx` + a CI grep test against `ar-EG`; spoken durations and clock words in `format.ts`; type scale tokens and the text-size multiplier in `ui/kit/text.ts`; muted-text contrast; copy pass on empty states                           | `format.ts`, `ui/kit/text.ts`, `ui/kit/theme.ts`, `kingdom/peoplePanel.ts`, screens' empty states                                                                                                        | S–M    | None (can go before step 8; rebase is trivial)                                                            |
| **R4**  | **Return card 2 + truce you can see**                  | Grouped rows, urgent band, context primary, chips with icons, fits 360×640; truce sky + moon seal + strip; journal headline row after 09:00                                                                                                                                            | `ui/ReturnCard.tsx`, `ui/away.ts`, `ui/hud/HudCanvas.tsx`, `map/WorldMap.tsx` (night tint), `screens/WorldMapScreen.tsx`                                                                                 | M      | R1 (for the defend target), R3 (durations)                                                                |
| **R5**  | **Login that works on iPhone + a kingdom with a face** | 6-digit email code (`verifyOtp`), one merged found-your-kingdom card, auto-join the single open season, emblem + colour pick; emblems drawn on labels and pins                                                                                                                         | `screens/Login.tsx`, `screens/Profile.tsx`, `screens/Seasons.tsx`, `App.tsx`, `map/mapStyle.ts`, `ui/sceneArt.ts`, server `seasons.ts`/`kingdoms.ts`; **migration** `kingdoms.emblem`, `kingdoms.colour` | M–L    | None. Check the magic-link problem on an iPhone first (5 min)                                             |
| **R6**  | **First ten minutes**                                  | Coach-mark system; 3-beat FTUE (farm → train → first region) with best-spot ghost; celebrations; empty-plot copy; hide "0 soldiers"; push opt-in after the first build (double permission)                                                                                             | `screens/Guidance.tsx`, `screens/MovesCard.tsx`, `kingdom/CapitalGrid.tsx`, `screens/CapitalScreen.tsx`, `push.ts`, a new `ui/coach.ts`                                                                  | L      | After step 8 (capital), R2 (sheets), R3                                                                   |
| **R7**  | **Capital dock and build tray**                        | One strip: ابني (primary) / الدفاع / الشعب; build tray with glowing valid spots; popularity sliders with live crowd; mood seal; drop the top card; train from the barracks radial                                                                                                      | `screens/CapitalScreen.tsx`, `kingdom/CapitalGrid.tsx`, `kingdom/peoplePanel.ts`, `screens/BuildMenu.tsx`, `screens/Army.tsx`                                                                            | L      | After step 8 (repair lives here too), R6                                                                  |
| **R8**  | **Army tab and training**                              | Neutral stepper + presets; "ابني ثكنة" path; chip rename; upkeep chips; dismiss confirm copy; defence log with "رد الضربة"                                                                                                                                                             | `screens/Army.tsx`, `screens/Command.tsx`, server: a defence-log query (no migration, battles exist)                                                                                                     | M      | R3                                                                                                        |
| **R9**  | **Attack sheet goals + plan boards + replay HUD**      | Goal tiles (capture, plunder, burn, siege) with a preview per goal; scout button in the region sheet; plan-board lanes and coach mark; defender board starts from the auto plan; replay HUD (game minutes, ⋯ menu for heat, bottom close, 16 px bars); end card with share and revenge | `screens/RegionCard.tsx`, `screens/MarchSheet.tsx`, `screens/quickAttack.ts`, `replay/PlanHud.ts`, `replay/PlanBoardScene.ts`, `replay/ReplayHud.ts`, `replay/LiveBattle.tsx`                            | L      | **After step 8** (it defines the goals), R1, R2                                                           |
| **R10** | **الديوان (people-first politics)**                    | Court list with emblems and relationship lines; inline accept/decline; pact presets (no keyboard); gift as a row action; oathbreaker mark everywhere; vassal state in the HUD and capital; market behind one row                                                                       | `screens/Politics.tsx` (rewrite), `map/RegionPins.ts`, `map/regionStatus.ts`, `ui/hud/HudCanvas.tsx`                                                                                                     | L      | R5 (emblems), R2                                                                                          |
| **R11** | **Journal, share and the season arc**                  | Newspaper journal with tappable battles; `navigator.share` for journal and replays; phase banner; season clock; Citadel crown; season-end ceremony and سجل الملوك                                                                                                                      | `screens/Journal.tsx`, `share/useShare.ts`, `App.tsx`, `ui/hud/HudCanvas.tsx`, server `journal.ts`, `lateGame.ts`, `seasons.ts`; **migration** `season_results`                                          | L      | R5 (emblems), R1                                                                                          |
| **R12** | **Comfort and settings**                               | Instant capital (cached scene, no full loading); offline strip; More as tiles; text size, clear colours, haptics, reduced motion; notification inbox and per-type switches (**migration** `push_prefs`, and the outbox is read for the inbox)                                          | `App.tsx`, `ui/LoadingScreen.tsx`, `ui/nav/TabBar.tsx`, `screens/Notifications.tsx`, `screens/Profile.tsx`, `ui/sound.ts`, a new `ui/haptics.ts`, server `push.ts`                                       | L      | R1, R3                                                                                                    |

**Suggested order:**

1. R3 (can start now).
2. Once step 8 is merged: R1 → R2 → R4.
3. Then R5, R6, R8, R9.
4. Then R7, R10, R11, R12.

R1, R2 and R4 together fix most of the S1 findings. R6 and R10 change how the game feels most.

**Each batch keeps the working agreement:**

- tests where logic changes (deep-link parser, durations, hit-test order, numeral guard);
- a demo note with shots at 360/390/430 made with the capture approach above;
- `docs/decisions.md` updated;
- the phone checklist below.

## Real-phone checklist (before R1/R5, and after each batch)

- **iPhone:** install to the home screen, log in from inside the installed app, and open the email link. Which app ends
  up logged in? (Decides R5.)
- **iPhone and Android:** tap each kind of push with the app closed and with it open in the background. Does it land on
  the right screen? (R1)
- Does `navigator.share` offer WhatsApp on both phones, and is the text intact (Arabic, line breaks, the link)? (R11)
- Can one thumb reach the primary in every sheet at 360×640 without scrolling?
- Haptics: does the Android tick feel right? Does the iOS switch trick tick at all?
- Read the people sheet and the return card at arm's length, aged 45, in sunlight. Are there any Arabic-Indic digits
  left?
- Can a colour-blind tester tell the kingdoms apart with emblems on? (Use a simulator if no tester is available.)

## Screens captured for this review (`docs/uiux2/`)

| File                                                                                                                      | What it shows                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `01-map-390.jpg`, `34-map-430.jpg`, `31-map-360.jpg`                                                                      | World map, sample world, at three widths                                                                                  |
| `02-fresh-map.jpg`, `03-moves-card.jpg`                                                                                   | Day-one kingdom; today's moves card                                                                                       |
| `04-return-card.jpg`, `22-live-return.jpg`, `23-live-map.jpg`, `30-return-360.jpg`                                        | Return card (away, live), overflow at 360                                                                                 |
| `05-capital.jpg`, `18-capital-fresh.jpg`, `19-capital-tap.jpg`, `21-capital-loading.jpg`                                  | Capital, fresh capital, empty-plot answer, loading on each visit                                                          |
| `06-armies.jpg`, `33-armies-360.jpg`                                                                                      | Armies tab, training form                                                                                                 |
| `07-pacts.jpg`, `32-pacts-360.jpg`                                                                                        | Politics                                                                                                                  |
| `08-journal.jpg`, `09-more.jpg`, `10-login.jpg`                                                                           | Journal, More, title-screen error                                                                                         |
| `11-own-tap-opens-site.jpg`, `20-enemy-tap-opens-site.jpg`, `12-sheets-stacked.jpg`, `13-hud-pull.jpg`, `14-resource.jpg` | Tap priority, stacked sheets, HUD pull-down, resource details                                                             |
| `15-people.jpg`, `16-garrison.jpg`, `17-design-defence.jpg`                                                               | People sheet (numerals). The dock buttons under it could not be reached because the sheet does not close on a tap outside |
| `24-plan-attack.jpg`, `25-plan-defend.jpg`, `26-replay.jpg`                                                               | Plan boards, replay HUD (dev pages, no safe areas)                                                                        |
| `35-truce-map.jpg`                                                                                                        | 02:30 Cairo: no sign of the truce                                                                                         |

## Sources

- Game Developer, Clash of Clans vs Boom Beach, the hook: https://www.gamedeveloper.com/business/clash-of-clans-vs-boom-beach-part-1-the-hook
- PocketGamer.biz, FTUE Clash Royale: https://www.pocketgamer.biz/ftue-clash-royale/
- web.dev, common notification patterns: https://web.dev/articles/push-notifications-common-notification-patterns
- web.dev, permission UX: https://web.dev/articles/push-notifications-permissions-ux
- web.dev, Web Share: https://web.dev/articles/web-share
- OneSignal, push best practices 2026: https://onesignal.com/blog/onesignal-guide-push-notification-best-practices-2026
- MDN, Push API best practices: https://developer.mozilla.org/docs/Web/API/Push_API/Best_Practices
- Material, bottom sheets: https://material.io/components/sheets-bottom
- Material, language support (Arabic line height): https://m2.material.io/design/typography/language-support.html
- Material, motion duration and easing: https://m1.material.io/motion/duration-easing.html
- UAE design system, typography: https://designsystem.gov.ae/guidelines/typography
- NN/g, empty states: https://www.nngroup.com/articles/empty-state-interface-design/ and https://www.nngroup.com/videos/empty-states-in-application-design-guidelines/
- Apple HIG, playing haptics: https://developer.apple.com/design/human-interface-guidelines/playing-haptics
- Apple HIG, designing for games: https://developer.apple.com/design/human-interface-guidelines/designing-for-games
- Game Accessibility Guidelines: https://gameaccessibilityguidelines.com/
- Xbox Accessibility Guidelines 101 (text): https://learn.microsoft.com/gaming/accessibility/xbox-accessibility-guidelines/101
- Okabe–Ito palette (NYU): https://siegal.bio.nyu.edu/color-palette/
- Townscaper's design, PC Gamer: https://pcgamer.com/townscapers-developer-on-how-its-radically-casual-design-is-inspiring-a-new-wave-of-low-stress-builders-to-adapt-the-blueprint
- Bad North, PocketGamer.biz interview: https://www.pocketgamer.biz/interview/68638/indie-spotlight-plausible-concept-on-bad-north/
- Polytopia review, TouchArcade (secondary): https://toucharcade.com/2016/04/20/super-tribes-review/
- Rise of Kingdoms alliance help, BlueStacks guide (secondary): https://www.bluestacks.com/blog/game-guides/rise-of-kingdoms/rok-ultimate-alliance-guide-en.html
- Clash of Clans revenge, PocketGamer (secondary): https://www.pocketgamer.com/clash-of-clans/revenge-button-makes-a-return
- Supercell, ranked update notes: https://supercell.com/en/games/clashofclans/blog/release-notes/get-ready-for-ranked-update
- Clash Royale notifications wiki (secondary): https://clashroyale.fandom.com/wiki/Notifications
- Review 1 sources (Supercell revamp, Hoober, Apple onboarding, Spotify RTL…): `docs/uiux-review.md`
