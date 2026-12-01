# Milestone 6: make it a game, not a list of features

**Read first:** `CLAUDE.md`, `docs/progress.md`, `docs/uiux-review-2.md` (Opus review, flows F1 to F16, batches R1
to R12), `docs/mobile-checklist.md`, and the user's feedback below.

## Why (the user, 2026-11-22, after playing on a real phone)

> We keep throwing features in because I asked for them, without depth and without anything that says "this is a game".

1. **The tab bar icons look pixelated and cheap** (map, capital, armies, pacts...).
2. **Arabic text on the world map can't be read.** There is not enough contrast.
3. **Building the capital is very bad.**
   - I don't know what to tap to build or to move.
   - Tapping random places opens a yellow square, and I don't understand it.
   - I tap the barracks or the smith to build and get no feedback that building started. Only later does a builder
     show up.
   - I can't move what I placed to arrange my city.
   - I am not designing my capital or my city. That depth does not exist at all.
4. **Defence is broken and confusing.**
   - "الحامية" leads to "وزّع الجنود على أرض القلعة": I don't understand how to place troops, and nothing works. One
     tap gives a list, another a camera from above, and nothing happens.
   - "صمّم الدفاع" opens a list with "سور خشب، سور حجر، الجيش الذكي، هجوم كسول". What does that mean?
     (`الجيش الذكي` and `هجوم كسول` are the practice-battle sample attackers from `replay/sample.ts`: dev names that
     leaked to players.)
5. **Overall:** turn this into actions so the game becomes truly playable.

## What changes in how we work (applies to every M6 session)

- **No new features until the core loops work and make sense.** M5 step 9 (bot playtest) waits for M6 batch C.
- **"Done" means a new player can do it without help.** Each flow gets a written acceptance line, for example: "From the
  capital, a new player builds a farm in 3 taps and sees it start at once."
- **Click-through tests on the real app, not demo pages.** Use Playwright against the local playtest server
  (`docs/playtest.md`), logged in as a bot. The test taps through each flow at 390x844 DPR 3 and asserts what is on
  screen. Demo pages (`?demo`, `?battledemo`) are for screenshots only. They hid the broken defender board.
- **Player words only.** No dev names, codes or jargon on screen (`الجيش الذكي`, `reserve_to_breach`, tick counters).
  Every choice says in one line what it does to _you_.
- **Feedback within 100 ms of every tap:** a press state, a sound, and the thing visibly starting.
- Every screen gets a real-phone check by the user, listed in the demo note.

## Batches (one session each, in order)

### A. Quick visual fixes (now, in parallel with step 8)

- **Tab bar icons.** Redraw the six tab icons crisp at the real device resolution: vector paths in Phaser Graphics or
  high-res sprites, never pixel art scaled up. One consistent style, with a filled active state. The same goes for the
  HUD bell and the map seals.
- **Numbers and words** (review 2, R3): Western digits everywhere with a CI guard, spoken durations ("ساعتين"), the type
  scale, and muted-text contrast.
- **Map text contrast:** handled inside step 8 (it already fixes the label and pin overlap). White or cream text, at
  least 14 px, on a dark plate with an outline, readable at a WCAG 4.5:1 contrast ratio.

### B. Capital builder 2.0 (after step 8): "I design my city"

Target: Stronghold-like city building on a phone.

- **Build mode.**
  - One "ابني" button opens a tray of building cards: icon, name, one line on what it gives you, cost and time.
  - Pick a card, and a ghost of the building follows your finger. The ground shows green where it can go and red
    where it can't, and the output % appears ("هنا 100%").
  - ✓ to place and ✗ to cancel, both big and in the thumb zone.
- **Instant feedback.** On ✓ the scaffolding appears at once, a builder walks out, a progress ring and timer show over
  the plot, a sound plays, and a toast says "بدأ بناء الحداد · 12 د". No silent waits.
- **Tap means one thing.**
  - Tapping a building opens its card: what it does, level, upgrade, move, demolish.
  - Tapping empty ground does nothing, or closes the card. No mystery yellow squares.
  - Long-press and drag moves a building, with the same ghost rules, a confirmation and a small cost.
- **Placement that means something** (on top of step 3's deposit distance and inside or outside the walls). Proposals
  for the user, in `docs/decisions.md`:
  - **Neighbours.** Houses near the market or the square raise popularity. Industry (smith, quarry) next to houses
    lowers it. The granary next to farms carries faster.
  - **Roads.** Carriers walk faster on roads, so a road from a farm to the granary raises its output. You draw roads by
    dragging.
  - **Walls you draw.** Only what is inside your walls is safe from burn and plunder (step 8).
  - The effect of every rule shows on the ghost before you place it.
- **First-time coach marks:** "دوس ابني", then "اختار مزرعة", then "حطها على الأرض الخصبة".
- **Acceptance:**
  - A new player builds a farm in 3 taps and sees it start.
  - They move a house in 2 gestures.
  - They can say why one spot gives 100% and another 70%.

### C. Defence 2.0 (after step 8): "I understand my defence"

- **One "الدفاع" screen** replaces "صمّم الدفاع" plus "الحامية". It has two parts with pictures:
  - **Walls and towers:** build or upgrade them on the ground with the same ghost rules as the capital.
  - **Troops:** the placement board.
- **The board starts from a sensible plan.** Every badge already stands on a wall, the gate or in the reserve. You drag
  to change it, and it actually works. Fix the bugs where the list and the overhead camera toggle and nothing responds.
- **Plain choices.** The defence rules become 2–3 named tactics, each with an icon and one line of what happens, for
  example "الرماة على السور: بيضربوا المهاجمين قبل ما يوصلوا".
- **"جرّب دفاعك".** A practice attack against your own plan, played in the battle scene. The attackers get real names:
  "جيش صغير سريع" and "حصار تقيل" instead of `الجيش الذكي` and `هجوم كسول`. The result shows what to change.
- **Acceptance:** a new player places archers on the south wall and the reserve by the gate, tests it, and sees the
  difference.

### D. Then review 2's batches, in its order

R1 (push that lands) → R2 (taps land where you mean) → R4 (return card 2, visible truce) → R5 (iPhone login, kingdom
with a face) → R6 (first ten minutes) → R8 (army tab) → R9 (attack goals, boards, replay HUD) → R10 (الديوان) →
R11 (journal and season arc) → R12 (comfort and settings). R7 (capital dock) is folded into batch B.

### E. M5 step 9 (bot playtest round with media), then a real friends test week

## Open questions for the user

- ~~The placement rules in B: all three, or which first?~~ **Decided (user, 2026-11-22): all three** (neighbours, roads, drawn walls).
