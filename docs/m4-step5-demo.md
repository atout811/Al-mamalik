# M4 step 5: the rest of the interface in Phaser

Branch `m4/05-engine-ui`. Run `pnpm --filter @mamalik/client dev`, open `/?demo` (or `/` for the login screen). Screenshots
(preview pane, 1024 wide, so the 430 px column is centred): `docs/visuals/m4-05/`.

## What changed

Every React panel and form is now parchment in Phaser: the **command page** (builders' queue, alerts, battle reports with
"copy link for WhatsApp", training, armies), **journal** (copy-for-WhatsApp = kit button, then the clipboard),
**notifications**, **account + seasons**, **login / first name / join season** (title screen), the **region card**
(bottom sheet), **build menu**, **march sheet** (with the attack planner), **garrison board**, the capital's **fortification
dock**, the map's **zoom buttons, notes, region list and kingdoms key**, and the **shared-link page**.

## For the next steps

```tsx
<PanelCanvas mode="page|sheet|modal|float" model={{ title, onClose, blocks }} />
// blocks: { k: 'title'|'heading'|'text'|'row'|'button'|'buttons'|'chips'|'bar'|'stepper'|'input'|'tools'|'card'|'custom' }
```

- A new screen = a React component with state and API calls that returns a model (see `screens/Journal.tsx`, small, or
  `screens/Army.tsx` for the full range). Step 6's what-changed lines and quests are new blocks or cards.
- `ui/panel/picker.ts` is the in-game `<select>`. `ui/panel/shared.ts` has the title-screen lead and `useMuted`.
- `custom` blocks draw with Phaser (`ctx.scene`, `ctx.parent`) and get `lockScroll`, `scrolled`, `toLocal` for drags.

## Check on a real phone

- Arabic wrapping inside cards, rows with two-line subtitles (build menu rows are 78 px) and the long attack-planner sheet.
- The email / name / kingdom-name field sits exactly on the parchment box, also with the keyboard open and after scrolling.
- Sheets: slide-up feel, close seal, tapping the dim closes a modal, the region sheet shrinks to its content.
- Garrison board: long-press a squad, drag onto wall / gate / reserve; page must not scroll while dragging.
- Scrolling a long page does not trigger taps; countdowns tick without eating a tap.

## Known gaps

- `ReplayPlayer` is still React (step 8). Buttons are the kit's minimum height (about 96 px), so button-heavy sheets are
  long; a smaller button art could be added in step 7 (juice).
