# Mobile checklist (every UI step)

Test at 360x640, 375x667, 390x844, 393x852, 412x915 and 430x932, at DPR 2 and 3, in portrait.

## Layout

- [ ] Every canvas fills its host with no letterbox. **Grid trap:** `.game` is `grid-template-columns: minmax(0, 1fr)`.
      A hi-DPI canvas (width = CSS px x zoom) otherwise widens the column and the right half of every screen is
      clipped at DPR 2+. Check `canvas.getBoundingClientRect().width <= innerWidth`.
- [ ] Sizes come from `viewSize(scene)` / the host's `clientWidth`, never a fixed 390.
- [ ] Safe areas: top (notch) is padded by `.hud-slot`, bottom by `.tab-slot`, sides by `.game`. Anything new that is
      `position: fixed` needs `env(safe-area-inset-*)` itself.
- [ ] Nothing important in the top corners; primary actions sit in the thumb zone (lower half).
- [ ] Floating controls: use the `tools` block (48 px round seals, 10 px gap, 10 px from the edge, glyphs from
      `ToolGlyph`). No mixed frame styles. At most two per screen.
- [ ] Hit area at least 44 px. Text on a plate must fit: `kitRow` and `KitButton` shrink labels (down to 13/18 px)
      instead of wrapping onto the next line. Long Arabic titles: test "جيش سلطنة الصعيد جاي" in a row.
- [ ] Sheets taller than the screen scroll inside the sheet (PanelScene does this); check the last row is reachable.

## Browser behaviour (all in `index.html` / `styles.css` / `main.tsx`)

- [ ] Viewport: `viewport-fit=cover`, `user-scalable=no`, `interactive-widget=resizes-content`.
- [ ] `html, body`: `overflow: hidden; overscroll-behavior: none` (no pull-to-refresh or rubber band).
- [ ] `body`: `touch-action: manipulation` (no double-tap zoom), `user-select: none`, `-webkit-touch-callout: none`.
      Native inputs opt back in (`.native-input`, 16 px+ so iOS does not zoom on focus).
- [ ] Portrait only: manifest `orientation`, plus `screen.orientation.lock` in `main.tsx` (ignored where unsupported).
- [ ] PWA: `display: standalone`, `theme-color` `#1c120b`, iOS `black-translucent` status bar (the HUD pads the inset).
- [ ] Canvas zoom: panels, tab bar, HUD and loading use `min(3, round(DPR))`; the world map and replay use native DPR up to 3.

## Screenshots

`docs/mobile-polish-demo.md` shows how to shoot with device emulation and a safe-area override.
