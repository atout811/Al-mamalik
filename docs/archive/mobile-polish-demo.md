# Mobile polish (2026-11-22)

Branch `claude/mobile-polish-a7e3cf`. Shots: headless Edge through Playwright, device emulation (`isMobile`, touch,
DPR 3) with a safe-area override (CDP `Emulation.setSafeAreaInsetsOverride`: 47 px top / 34 px bottom at 390 and 430,
24 px bottom at 360), against `http://localhost:<port>/?demo&visuals`. Return card: `?demo&away`; battle:
`?battledemo=plan-replay`. Headless software GL is slow, so capture each screen alone with a long first wait.

## The bug behind "cut off" and "not responsive"

At DPR 2+ every Phaser canvas has CSS box = clientWidth, but its intrinsic width is clientWidth x zoom. The `.game`
grid had an implicit `auto` column, so the column grew to the canvas width (780 px in a 390 px phone) and the right
half of the HUD, tab bar, map and every sheet was clipped. Fix: `grid-template-columns: minmax(0, 1fr)`. This is why
the tab bar in the "before" shot shows only three tabs, and why the tool frames lost their right side.

## Map tool buttons

| Before (390x844, DPR 3)                           | After (same size, safe areas on)                |
| ------------------------------------------------- | ----------------------------------------------- |
| ![before](mobile-polish/before-map-390.png)       | ![after](mobile-polish/after-map-390.png)       |
| ![before](mobile-polish/before-tools-closeup.png) | ![after](mobile-polish/after-tools-closeup.png) |

- Three mismatched frames (two big square patches, a small shield) became **two identical 48 px round seals**, the same
  art as the tab bar, 10 px apart and 10 px from the edge, in a 56 px host column: fit-the-map and the lists.
- The shield ("go to my capital") is gone: the capital is a tab. Pinch still zooms. New drawn glyphs: fit, list, map,
  plus, minus (`ToolGlyph`, drawn in code like the tab bar's map and book).
- The capital screen had four (+, −, fit, 🗺 emoji); it now has fit and the map seal (when it has an `onOpenMap`).
- Replay (`ReplayHud.ts`): its +/−/fit buttons are already 44 px, equal and inside the edge, so left alone to keep
  the merge with the live-battle step easy.

## Other fixes

- Viewport meta: no zoom, `interactive-widget=resizes-content` (keyboard), iOS web-app tags, `black-translucent`.
- `html/body`: no overscroll or pull-to-refresh, `touch-action: manipulation`, no long-press callout or selection
  (native inputs opt back in, 16 px+ so iOS does not zoom on focus). Portrait lock attempted in `main.tsx`.
- `.game` pads left/right safe-area insets (landscape notch). Top and bottom were already handled by HUD and tab slots.
- Sharper UI: panels, HUD, tab bar and loading render at DPR up to 3 (was 2).
- Text on plates: `kitRow` titles/subtitles and `KitButton` labels shrink until they fit instead of wrapping over the
  next line ("جيش سلطنة الصعيد جاي" in the return card; "صمّم الدفاع" on the capital buttons at 360).

## Screens at 360x640 and 430x932

360x640 (24 px bottom inset): map, capital, region sheet, command, battle replay, return card.

![360](mobile-polish/grid-360.png)

430x932 (47/34 px insets). The "region" cell shows the field view of the tapped region, not the bottom sheet.

![430](mobile-polish/grid-430.png)

## Not covered, needs a real phone

- Real notch, home indicator and Android gesture bar (the override is only an emulation).
- Keyboard over the login email field on iOS Safari and Android Chrome (`resizes-content` is set; not tried).
- Standalone PWA: status bar colour, portrait lock (iOS ignores `screen.orientation.lock`), pull-to-refresh gone.
- Arabic shape on the shrunken labels, and thumb reach of the two seals (right hand and left hand).
- 375x667, 393x852 and 412x915 were not captured; the layout is width-driven, so 360/390/430 bracket them.
- The world map canvas stays capped at DPR 2 for speed; check it is sharp enough at DPR 3.
- One failing worker test (`bot.test.ts`, stderr on the same output stream) is unrelated to this change.
