# UI/UX and gameplay-feel review (2026-11-21)

Goal: make Al-Mamalik feel smooth and nice ("سلسة وحلوة") on a phone. This review has three parts: principles from
mobile-game sources, an audit of our screens, and a ranked fix list in batches.

**Method and limits.** Sources were read through web search/fetch. Where a page would not load in full, the
principle is marked "secondary" and should be checked before we quote it. The audit uses the screenshots in `docs/`
plus a read of `apps/client/src`. I started the client at 390 px with `?demo`, but the Phaser map stayed a flat
teal rectangle in the preview pane (the console showed a script-fetch error), so no new screenshots were taken. Phaser
text and canvases are not reliable in that pane. Everything below is from existing screenshots and code. Nothing was
tried on a real phone.

---

## 1. Principles with sources

Each line: what it is · example/source · why it applies to us.

### A. Layout, reach and touch

1. **Targets about 9–10 mm, with spacing.** Nielsen Norman: 1 cm x 1 cm minimum, about 2 mm gaps. Material: 48 dp and 8 dp.
   Apple: 44 pt. · [NN/g touch targets](https://www.nngroup.com/articles/touch-target-size/),
   [Android accessibility](https://support.google.com/accessibility/android/answer/7101858) · Our resource chips (11–12 px
   text), plot labels and the zoom column are near or under this. Players are 28+ and some wear reading glasses.
2. **Put frequent actions where the thumb rests, not at the top corners.** Hoober's grip study found 49% one-handed use
   and called the upper-left corner hard to reach. He later said the old reach charts were wrong and that people touch the
   centre most. Read it as "keep hot controls central and low; keep rare ones at the top". ·
   [Hoober, UXmatters 2013](https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php) ·
   Our only menu is a gear in the top-right corner; the bottom is used for two red "map lists" buttons.
3. **Core-loop actions get a permanent, equal-weight bottom bar.** Supercell's UI revamp put Battle bottom-left and Build
   bottom-right "to give the two halves equal weight". It also consolidated scattered upgrade entry points into one menu. ·
   [Supercell, CoC UI revamp](https://supercell.com/en/games/clashofclans/blog/news/weve-revamped-the-clash-of-clans-user-interface/) ·
   Our bottom slot shows "الممالك / أقاليم الخريطة", which are lists, not the core loop (build, train, march).
4. **Controls should not hide the thing you act on.** A finger covers the label under it. Apple suggests hiding controls
   until touched to cut overlap with the content. · Hoober (above);
   [Apple HIG, game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls.md) · Our region
   card and bottom sheet each cover about 25–30% of the map.
5. **Controls on the surface, tabs that load instantly.** Clash Royale keeps controls on the surface and swipes between
   tabs with no load wait. ·
   [Game Developer, 6 UI examples](https://www.gamedeveloper.com/audio/6-examples-of-ui-design-that-every-game-developer-should-study) ·
   Our capital is rebuilt on each visit behind a loading screen (up to 12 s fallback), and switching screens is
   gear, then menu, then a full-screen scene.

### B. Clutter, status and readability

6. **Minimal HUD: show only what the decision needs.** Kingdom Two Crowns has one gold pouch and context-only UI; the dev
   says each coin is one coin, not an aggregate number. Mini Motorways keeps a clear, symbolic UI.
   · [Kingdom Two Crowns coverage](https://kotaku.com/kingdom-strips-strategy-games-to-the-bone-1738153839),
   [Game Developer, Mini Motorways](https://gamedeveloper.com/audio/-i-mini-motorways-i-and-the-delicate-art-of-marrying-complexity-and-minimalism)
   · Six resource chips plus a score line are always on; most players need two or three at a time.
7. **Keep the system status visible.** NN/g heuristic 1: "The design should always keep users informed about what is going
   on." · [NN/g 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) · Build timers, training queues
   and marching armies are in Command or on plots, not on the home screen.
8. **Recognition over recall.** "Minimize the user's memory load" (NN/g heuristic 6). · same source · Armies are named by a
   UUID fragment, and the objective banner is the only "what now" cue.
9. **Rare things must not compete with routine things.** Rise of Kingdoms has been criticised for many icons and red
   badges with no order of priority. Supercell gave temporary events "a dedicated home" because they were easy to miss. ·
   [Common Sense Media on Rise of Kingdoms](https://www.commonsensemedia.org/app-reviews/rise-of-kingdoms) (a parent's
   view, not a UX review; secondary), Supercell post above · An incoming attack and a finished farm should look different.

### C. Feedback and juice

10. **Every input gets an immediate, layered response** (visual, sound, motion). Juice is "things that wobble, squirt,
    bounce". · [GDC Vault, Juice It or Lose It](https://gdcvault.com/play/1016487/Juice-It-or-Lose) (2012; the page
    summary only) · We have sounds, press states and notices. We have no haptics and few numbers that fly out of a
    building ("+40 wood" over the barn).
11. **Make key states readable at a glance, pair actions with sight and sound.** Hearthstone shows which creatures can
    attack and pairs almost every action with feedback. · Game Developer, 6 UI examples · On the map you cannot see which of
    your regions is idle, under attack or ready to collect.
12. **Don't over-juice.** A GDC 2014 rebuttal says polish can cost immersion. · [GDC Vault, Don't Juice It or Lose It](https://gdcvault.com/play/1020861/Don-t-Juice-It-or)
    · Our hit-stop and shakes are fine for battles; keep sound and motion off the five-times-a-day routine screens.
13. **Interactions that feel like play beat forms.** Our own CLAUDE.md already says this. Bad North's dev talks about
    making touch controls feel good on mobile. · [Game Developer, Bad North gamefeel](https://gamedeveloper.com/design/-i-bad-north-s-i-richard-meredith-talks-about-making-good-gamefeel-)
    (teaser only; secondary) · Our drag-to-march and place-a-building flows follow this; the panels around them do not yet.

### D. Onboarding and first session

14. **Teach the core loop first, one step at a time, short.** Apple's game-onboarding page: show "the core loop",
    "short and clear instructions", build on earlier lessons. ·
    [Apple, onboarding for games](https://developer.apple.com/app-store/onboarding-for-games/) · Our day-one quests (farm,
    5 spearmen, first region) are good; they sit behind one banner row.
15. **Start at the game, not at menus.** Apple: avoid splash screens, menus and agreements at launch; delay push opt-ins,
    ratings and leaderboards until after onboarding. · same page · Our flow is login, profile, season list, then the
    map. The push permission is only on a settings screen, which is right, but nothing prompts it at a good moment.
16. **Several short tutorials at the right moment, with a skip, replayable later.** Clash Royale splits onboarding into five
    short tutorials. · Apple page above; [PocketGamer.biz on Clash Royale FTUE](https://www.pocketgamer.biz/ftue-clash-royale/)
    · No skip or replay; everything is pull (open the banner), not push.
17. **Give a reason to come back tomorrow.** Daily rewards that grow with consecutive visits. · Apple page · Our journal at
    09:00 is the social version of this and it is the strongest thing we have. A personal "your day" card is missing.

### E. Async play and notifications

18. **Tell the player what changed while away, on return, in one place.** Clash of Clans shows a message listing what was
    upgraded "while you were away" and an event on login after a break. ·
    [Clash.ninja history](https://Clash.Ninja/guides/history-of-updates-what-has-changed) (secondary; the Supercell
    patch notes cover attack alerts) · `useMoments` stays silent on first load by design, so a player returning after
    ten hours sees no summary.
19. **Notifications: relevant, specific, batched, controllable.** Apple HIG for notifications (content from memory, page
    text did not load; check before quoting). Supercell lets players pick which notification types they get. ·
    [Apple HIG, notifications](https://developer.apple.com/design/human-interface-guidelines/notifications),
    [Supercell QoL post](https://supercell.com/en/games/clashofclans/blog/news/quality-of-life-changes/) · Our rule-3 pledge
    (3 h warning) depends on this. We have no per-type switches yet.

### F. RTL and Arabic

20. **Mirror layout and direction cues; leave numbers, clocks and media icons alone; pick one numeral system.** Spotify
    chose Western numerals app-wide. Material says back/forward icons flip. ·
    [Spotify engineering, RTL](https://engineering.atspotify.com/2019/04/right-to-left-the-mirror-world/),
    [Material bidirectionality](https://m2.material.io/go/design-bidirectionality) · We mix Western digits and Arabic
    labels ("٥ رماة" on plots vs "5" in the HUD); the replay slider runs left-to-right, which is right for a timeline.
21. **Test Arabic on a real phone.** Our own CLAUDE.md says Phaser RTL text is unreliable in the preview pane, and round
    4 had text vanish with `rtl: true`. · `CLAUDE.md`, `docs/m5-plan.md` · Keep a phone checklist in each step's demo note.

### G. Map, scale and scope (from our own screens and the genre)

22. **One zoom level, one job.** Show names at region zoom, icons at kingdom zoom, detail when selected. ·
    Mini Motorways and Polytopia are the usual references; I found no primary source, so treat as general practice ·
    M5 step 1 already moved this way; the field of 20+ labels at default zoom is still the main noise (see audit).
23. **Cut clutter by moving the rare to a drawer, not by adding a screen.** Supercell moved scattered entry points into
    one filterable Build menu. · Supercell revamp · Our Command screen stacks six cards on one scroll.

I could not confirm primary sources for Townscaper, Polytopia, Northgard mobile or Rise of Kingdoms UI. They are not
cited above for that reason.

---

## 2. Screen-by-screen audit

Rule used for severity: **P1** blocks or confuses the main loop, **P2** friction or noise, **P3** polish.

### 2.1 Shell and navigation (HUD, menu)

Files: `apps/client/src/ui/hud/HudCanvas.tsx`, `apps/client/src/App.tsx`. Shot: `docs/m5-step1/after-390-regions.jpg`.

- **P1. All navigation lives behind a gear at the top-right** (`HudCanvas.tsx` `seal(... 'menu')`). The gear opens a
  dimmed full-screen list of six rows. The gear icon says "settings", but the list holds the capital, army, politics and
  journal. Principles 2, 3, 5. Getting from the map to training is gear, "الجيوش والبناء والتقارير", then scroll.
- **P1. Capital is two taps away** (gear, then row) or one tap on the capital region plus a button. The home of the
  game should be one thumb tap away from the map and back.
- **P2. Bell icon is an emoji (`🔔`) in a seal at the top-left,** the other hard corner. It opens Notifications, which
  is a settings screen (push on/off), not a list of alerts. There is no unread badge in the shot, though `incoming` is
  in the HUD data. Principle 9.
- **P2. The HUD strip is 82 px tall and always on,** with six chips whose text is 11–12 px and a score line in about 11
  px (`HudCanvas.tsx` sizes). The strip eats 10% of a 844 px screen. Principles 1, 6.
- **P2. Resource chips are tap targets** (they open `ResourceDetails`) but are about 24 px tall. Below the 44 pt guidance.
- **P3. Back seal replaces the menu seal on non-map screens** — consistent and good. But non-map screens are
  Phaser panels with no bottom navigation, so the thumb has to reach the top-right for "back".
- **Good:** the HUD is one Phaser scene, press states exist on seals, rows have pressed alpha, a scene-fade covers
  screen changes, `play('page')` gives sound on change.

### 2.2 World map

Files: `map/WorldMap.tsx`, `screens/WorldMapScreen.tsx`, `map/mapStyle.ts`. Shots: `docs/m5-step1/after-390-*.jpg`,
`docs/playtest/round4/screens/1-world-map.jpg`, `docs/playtest/m5-step2-sample/media/map-day*.png`.

- **Improved by M5 step 1:** owner borders are readable (blue/red/purple), roads are faint. This is much calmer than
  `before-390.jpg`.
- **P1. The bottom dock fights the map.** At 390 px the dock is an objective row ("ابني مزرعة · افتح") plus two big red
  buttons ("الممالك", "أقاليم الخريطة"), about 150 px tall (`WorldMapScreen.tsx` lines ~250–275). That is roughly 18% of
  the screen, in the prime thumb zone, for two list-pickers that are rarely used. The red "primary" colour says "act now"
  but opens lists. Principles 3, 4.
- **P2. Label density.** In `after-390-regions.jpg` there are 20+ Arabic names, many with a worker/house prop and a coin
  or sword badge. Names sit directly under props and sometimes on borders (e.g. "جبل الفجر", "غابة النسور"). The
  names are readable, but the eye has no hierarchy: your own regions, enemies and neutral all use the same label weight.
  Principles 6, 22.
- **P2. Zoom column (+, −, fit, shield)** is four 48 px buttons stacked on the right, over the map, at the top. Pinch
  also works, so the buttons are redundant for most players and cost about 190 px of map height. Principle 4.
- **P2. The "shield" button** (partly visible under the zoom column) has no label; its meaning is not clear
  from the shot.
- **P2. Fog/war state not visible at a glance.** I could not see in the shots which regions are under attack, idle or
  ready to collect. Principle 11.
- **P3. Landscape captures** (`1-world-map.jpg`, `2-region-card.jpg`) are not 390 px portrait; the region card
  (`2-region-card.jpg`) is a tall centre modal that covers the map you are acting on.
- **Good:** marching armies are lit only when selected (step 1), drag-to-march exists (`holdBegin/holdMove/holdEnd`),
  objective banner gives a next step.

### 2.3 Region card and sheets

Files: `screens/RegionCard.tsx`, `screens/MarchSheet.tsx`, `ui/panel/PanelScene.ts`. Shots:
`docs/m5-step3/after-placing-390.png`, `docs/playtest/round4/screens/2-region-card.jpg`.

- **P1. Action buttons mean different things by place.** On the capital card: "ادخل العاصمة"; on others "دفاع الإقليم",
  "ابني أو طوّر", "ابعت جيش". The two main verbs for a hostile region are "ابعت جيش" and "هاجم", and "ابني أو طوّر" is
  in the same row at the same size. Fine in function, but there is no "most likely next action" highlight.
- **P2. Many "red" buttons.** Red is used for primary, for practice battles and for map lists. Colour no longer carries
  meaning. Principle 9.
- **P2. The attack path is a sheet with many fields** (`MarchSheet.tsx`: army, target, unit steppers, "العدد اللي
  يفضل", scout, preview, "يلا"). For a casual player this is a form, against CLAUDE.md's "Engine for everything". Taps for
  the simplest attack: tap region (1), "ابعت جيش" (2), maybe pick army (3), "معاينة الهجوم" (4), "يلا" (5).
  Drag-to-march shortens this to about 3.
- **P3. Region name above and the sentence "المهاجم محتاج حوالي 15 جندي"** is a useful hint, but it reads as a
  warning on your own capital. Say "الدفاع الحالي كافي" or give a colour.
- **Good:** the attack preview and "needs about N soldiers" estimate are excellent decision aids.

### 2.4 Capital (overlaps with another session)

> **Another session is changing the capital screen (popularity, label tidy-up). Items here are marked [CAPITAL] and may
> overlap. Coordinate before starting them.**

Files: `screens/CapitalScreen.tsx`, `kingdom/CapitalGrid.tsx` (1485 lines), `kingdom/townLayout.ts`, `kingdom/siteArt.ts`.
Shots: `docs/m5-step3/after-*.png`, `docs/playtest/m5-step2-sample/media/capital-day14.png`.

- **P1 [CAPITAL]. The capital opens with a tall paper card at the top** ("سهل الرمان — عاصمة المملكة"), the zoom column
  next to it, and a 25% bottom sheet with "صمّم الدفاع / الحامية / معركة تجريبية". In `after-deposits-390.png` that leaves
  about 45% of the screen for the town. The practice-battle button is as large as the defence button.
- **P1 [CAPITAL]. Plot labels are tiny and crowd the town** ("فريق", "غابة · حطّاب", "خرز · منجم" at about 8–9 px). Placement
  now matters (step 3) but the player cannot read the deposit names while placing. Principles 1, 4.
- **P2 [CAPITAL]. Practice battle ("معركة تجريبية") on the home screen** is a tester feature. It teaches the replay
  (good) but sits at the same level as real defence design.
- **P2 [CAPITAL]. Building info is a floating card over the plot** (`after-placing-390.png`: "حطّاب · إنتاج 65٪ …
  المخزن لسه ما اتبناش: ×0.85") — good content, but it covers the forest you are placing on. Dock it at the bottom.
- **P2 [CAPITAL]. Mixed numerals:** "٥ رماة", "٣ بيوت" (Arabic-Indic) on plots and "5/150" in HUD. Principle 20.
- **P3 [CAPITAL]. Rebuilt each visit** behind a loading screen. A cached scene would feel instant (principle 5).
- **Good:** workers and carts walking routes (`capital-day14.png`) is the feeling the user asked for.

### 2.5 Command, Army, Training

Files: `screens/Command.tsx`, `screens/Army.tsx`. No screenshot exists for these; judged from code.

- **P1. Armies are named with a UUID fragment:** `جيش ${a.id.slice(0, 8)}` (`Army.tsx` ~lines 267 and 331). Players
  cannot tell armies apart. Give armies names ("جيش الشمال") or show the region and troop icons as the title.
  Principle 8.
- **P1. One screen holds everything:** your rates, builders' queue, incoming warnings, battle reports, training form,
  armies, disband, break-pact. It is a long scroll of cards (Command is a settings-like page, not a command post).
- **P2. Training is a form:** pick a unit chip, a stepper (1–500), a "درّب" button, then wait. On the capital, plots offer
  "train 5 X" in one tap (`CapitalScreen.tsx` ~line 465), which is better. Principle 13.
- **P2. Battle reports are a card with a "شوف الإعادة" button each.** Reading one needs gear, Command, scroll. The result
  of a fight should arrive as a moment and a map pin (see 2.8).
- **P3. Incoming warning ("إنذار!") is a card at the top of Command,** so it is only seen if you open Command. The map's
  HUD shows `incoming` count only as data; check whether it displays prominently (it was not visible in the shots).

### 2.6 Replay and live battle

Files: `replay/ReplayScene.ts`, `replay/ReplayHud.ts`. Shots: `docs/playtest/m5-battle-sample/media/*.png`.

- **Best-looking part of the game.** Formations, volleys, damage numbers, side bars for attackers (red) and defenders
  (blue), a siege wall. This is where the game feels alive.
- **P2. Controls are a heavy wooden bar** (pause, x2, skip, "الحرارة" heat map, "التقرير" report) at the bottom, about 130
  px tall with the slider. Buttons are about 44 px wide with 13 px labels; "الحرارة" is jargon for casual players.
- **P2. Header names the fight in one line** ("حصار قلعة: مملكة النيل ضد إمارة الدلتا"). Good, but there is no
  immediate "who is winning" call-out; the bars at the top are small (11 px text).
- **P2. No story beats:** the first 6 s of `siege-6s.png` is the same as 34 s. A "breach!" or "gate falls!" banner at
  key log events would help (principle 11).
- **P3. Replays load from `sample.ts` for practice;** real battles need the same entry from a push ("watch now"). That is
  M5 step 7; make sure the push opens the replay directly (principle 14: start at the game).

### 2.7 Politics, Journal, Notifications, Account, Login, Seasons

Files: `screens/Politics.tsx`, `Journal.tsx`, `Notifications.tsx`, `Profile.tsx`, `Login.tsx`, `Seasons.tsx`. No
screenshots; judged from code.

- **Login:** email, magic link, message. Short and clear ("من غير باسورد"). Good. The user then goes through profile and
  season list before the map: three screens before play. Principle 15.
- **Journal:** the "انسخ للواتس" button is the right social hook (design rule 1). **P2:** it is only reachable from
  the gear menu; it should be the first thing you see on the first open of the day.
- **Politics:** treaty and market screen, 384 lines. Not reviewed in depth. Politics is the heart of rule 1, but it is
  two taps deep behind "العهود والسوق" with no on-map hook (for example a pending proposal pin on a rival kingdom).
- **Notifications:** a settings page (push on/off). No list of past alerts, no per-type switches (principle 19).

### 2.8 First session, "while you were away", feedback

Files: `ui/useMoments.ts`, `ui/moments.ts`, `ui/MomentNotice.tsx`, `screens/Guidance.tsx`.

- **P1. No "while you were away" summary.** `useMoments` compares successive snapshots and ignores first load
  (`moments.ts`: "Initial history ... silent"). A player opening the app at 08:00 after a night truce sees the map.
  Battles, finished buildings and arrivals have to be found in Command or the journal. Principle 18. This is the biggest
  gap for an async game.
- **P2. Moments are queued one at a time** (4.2 s each, battle 6.5 s). If five things finished, the player waits through
  five toasts. Batch them into one card with rows.
- **P2. Day-one quests are good** (farm, 5 spearmen, first region) but pull-only: the banner says "افتح". Nothing points at
  the plot, button or region you need. The first minute has no spotlight. Principles 14, 16.
- **P2. No skip/replay for guidance; no "تمّت المهمة" celebration** for finishing quest 1 (principle 10).
- **P3. Push opt-in** is on Notifications. Offer it right after the first building finishes ("want a ping when it
  completes?"), which is when the value is clear (Apple: delay opt-ins).

### 2.9 Gameplay feel: what is satisfying in 5 minutes, and what feels dead

Satisfying already:

- Drag an army along roads and watch it walk; the replay with real formations; workers walking routes in the capital.
- The journal copied to WhatsApp (social payoff).

Dead or thin:

- **Check-in loop has no reward beat.** A 5-minute session today is: open, wait for the map, tap a plot, tap build,
  read a timer. Nothing "pops" when you collect or when a building completes unless you are already on that screen.
  Add collectable "ready" markers (a coin or crate above a finished building) and a tap-to-collect with number fly-outs.
- **Waiting has no visible progress on the home screen.** Timers and queues live in Command (principle 7).
- **Decisions are not framed.** The estimate "needs about 15 soldiers" is great; a "tonight's three moves" card that
  links to the plot, region or button would turn it into play. `todaysMoves` exists in shared; surface it as the home card.
- **Attacks you start are invisible until they land.** The marching army is lit on the map only while selected.
- **Defence you set up is invisible until attacked.** Consider a small "your defence held / broke" replay entry on the map pin.
- **No haptics.** None in the client code (search for `vibrate`). A light tap on build/collect/arrive would be cheap
  and feels premium on Android (iOS PWAs do not expose the Vibration API).

---

## 3. Ranked fix list

Impact: H/M/L. Effort: S (under 2 h), M (half a day), L (a day or more). Items marked **[CAPITAL]** may overlap with
the session now changing the capital screen; do them only after that session lands.

### Batch A: "Always know where I am" (navigation shell)

Files: `ui/hud/HudCanvas.tsx`, `App.tsx`, `ui/kit/parts.ts`, `screens/WorldMapScreen.tsx`, `ui/panel/PanelCanvas.tsx`.

| #     | Fix                                                                                                                                                                                                            | Impact | Effort |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| A1 ✅ | **Bottom tab bar** with 4–5 big seals: خريطة, عاصمة, جيوش, عهود, جرنال. The bell and gear move to a small "more" tab. Back seal stays top. Replaces the gear menu as the main nav.                             | H      | M      |
| A2 ✅ | **Move the map dock's two red list buttons** ("الممالك", "أقاليم الخريطة") into a small "list" seal near the zoom column or the tab bar; free the bottom 150 px. Keep the objective row, make it a thin strip. | H      | S      |
| A3 ✅ | **Alerts badge:** replace the emoji bell with a drawn icon and a red count; pulse it for an incoming attack. Show the count on the Army tab too.                                                               | M      | S      |
| A4 ✅ | **Slim the HUD:** 56 px strip, show 3 resources by default and a pull-down for the rest, raise chip text to 14+ px and make chips 44 px tall.                                                                  | M      | M      |
| A5 ✅ | **Drop the +/- zoom buttons** (keep fit/recenter only), rely on pinch and double-tap.                                                                                                                          | L      | S      |

### Batch B: "While you were away" and a rewarding check-in

Files: `ui/useMoments.ts`, `ui/moments.ts`, `ui/MomentNotice.tsx`, `useKingdom.ts`, `api.ts` (last-seen), `screens/Guidance.tsx`,
`packages/shared` (`todaysMoves`), a small server/DB field for `last_seen_at` (coordinator applies the migration).

| #     | Fix                                                                                                                                                                                                                                       | Impact | Effort |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| B1 ✅ | **Return card:** on app open after more than N minutes, one parchment card listing what finished, who attacked, what arrived, resource gain, with rows that tap to the place or replay. Store `last_seen_at` locally first, server later. | H      | M      |
| B2 ✅ | **Batch moments** into one card instead of a 4–6 s queue.                                                                                                                                                                                 | M      | S      |
| B3 ✅ | **Collect beat:** "ready" crate/coin over finished buildings and a tap-to-collect with number fly-outs and a short sound.                                                                                                                 | H      | M      |
| B4 ✅ | **Home card "today's 3 moves"** from `todaysMoves`, each row jumps to and highlights the plot/region/button (spotlight).                                                                                                                  | H      | M      |
| B5    | **Push opt-in at the right moment** (after the first building finishes), per-type switches in Notifications (build, incoming attack, treaty, journal).                                                                                    | M      | M      |
| B6    | **Haptics:** `navigator.vibrate` on build done, arrival, hit, with a setting (Android only; no-op elsewhere).                                                                                                                             | L      | S      |

### Batch C: Fewer taps and fewer forms (command and actions)

Files: `screens/Command.tsx`, `screens/Army.tsx`, `screens/MarchSheet.tsx`, `screens/RegionCard.tsx`, `map/WorldMap.tsx`,
`ui/panel/*`.

| #     | Fix                                                                                                                                                        | Impact | Effort |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| C1 ✅ | **Name armies** (player rename plus default from the region: "جيش سهل الرمان") and show troop icons instead of `id.slice(0,8)`.                            | H      | S      |
| C2 ✅ | **Split Command** into tabs or three seals: Armies, Builders/queue, Reports. Put the incoming-attack card first and also as a persistent strip on the map. | H      | M      |
| C3 ✅ | **One-tap train on armies/plots:** a "+5" / "+10" quick button beside the stepper; "same as last time" repeat.                                             | M      | S      |
| C4 ✅ | **Attack in 2 taps:** tap enemy region, then one big "هاجم بكل جيشي" with a preview strip and a small "غيّر الخطة" link to the full sheet.                  | H      | M      |
| C5 ✅ | **Primary/secondary colour rule:** one gold/red primary per sheet; blue secondary; grey tertiary. Practice battle is tertiary.                             | M      | S      |
| C6 ✅ | **Reports as map pins:** after a fight, put a banner on the region and a report row in the Return card; one tap opens the replay.                          | M      | M      |
| C7 ✅ | **Region card as a bottom sheet** that shows 2 big actions and "more…" (build, defend, politics), and does not cover the middle of the map.                | M      | M      |

### Batch D: Readability, onboarding and polish

Files: `map/WorldMap.tsx`, `map/mapStyle.ts`, `ui/kit/theme.ts`, `ui/kit/text.ts`, `screens/Guidance.tsx`, `replay/ReplayHud.ts`,
`replay/ReplayScene.ts`, `kingdom/CapitalGrid.tsx` **[CAPITAL]**, `screens/CapitalScreen.tsx` **[CAPITAL]**.

| #     | Fix                                                                                                                                                                                                                    | Impact | Effort |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| D1 ✅ | **Label hierarchy on the map:** your regions bold with a colour plate, enemy labels only when selected or near, neutral labels at region zoom only. Min text 13 px, plate behind the name.                             | H      | M      |
| D2 ✅ | **Status pins on regions:** idle army, under attack (red pulse), ready to collect, pending treaty.                                                                                                                     | H      | M      |
| D3    | **First-minute spotlight:** a pointing hand/glow at the plot, button or region the active quest needs; a celebration on each quest; skip and "how to play" replay.                                                     | H      | M      |
| D4    | **Skip the three pre-map screens when possible:** after magic-link login, go straight to the map; do profile and season choice inside the map as dialogs.                                                              | M      | M      |
| D5    | **Replay:** story banners at log beats (gate falls, wall breached, hero down), a "who is winning" bar bigger than 11 px, rename "الحرارة" to a plain word or hide behind a "more" seal; shrink the bottom bar.         | M      | M      |
| D6 ✅ | **One numeral system** (Western) across HUD, plots and reports; run a phone checklist for Arabic text each step.                                                                                                       | M      | S      |
| D7    | **[CAPITAL] Dock the building info** at the bottom instead of floating over the plot; label deposit names at 12+ px with plates; move practice battle into a "more" drawer; collapse the top card to a one-line strip. | H      | M      |
| D8    | **[CAPITAL] Keep the capital scene cached** between visits (no rebuild, no loading screen).                                                                                                                            | M      | M      |

> **2026-11-21:** ✅ items are done, see `docs/ui-batch1-demo.md` and `docs/ui-batch2-demo.md` (C2-C7, D1, D2). A1 is a bottom tab bar; B3 is crates on map
> regions only (not capital plots); C1 names live on the device; troop icons per army were not added.

### Suggested order

1. Batch A2, C1, D6 (all S, visible quickly), then A1.
2. Batch B1 + B2 (return card) and B3 (collect beat).
3. Batch C2 + C4 + C7, then D1 + D2.
4. D3 and D5 last. Do D7 and D8 once the other capital session is merged.

### Things to test on a real phone before and after

- Reach: can one thumb hit every tab in the bottom bar with a 390 px screen, held in the right hand and the left?
- Reading: can a 45-year-old read plot labels at arm's length?
- Arabic: no vanished text, correct digit shapes, no clipped names.
- Return card: close the app for 10 h in a playtest season, reopen, count the taps from open to knowing what happened.
