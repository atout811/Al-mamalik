# G0 map taps and sheets

Playwright used the local six-seat game as bot1 at 390 × 844, DPR 3. The test tapped the centres of an owned
outpost, neutral land and a region with a site, and checked each title in the Phaser scene. It also tapped a
site icon at both zoom tiers, opened the site from its chip, checked «رجوع», and closed sheets using the scrim,
the handle and the HUD pull-down. The capital card opened the town, and a HUD resource replaced its people sheet.

| Screenshot                                       | What to look for                                |
| ------------------------------------------------ | ----------------------------------------------- |
| [Owned region](g0/01-own-region.png)             | The outpost card opens and its sites are chips. |
| [Neutral region](g0/02-neutral-region.png)       | The neutral land’s name is the card title.      |
| [Region with a site](g0/03-region-with-site.png) | The region’s card opens with a site chip.       |
| [More](g0/04-region-more.png)                    | «رجوع» is legible on the dark button.           |
| [Capital plate](g0/05-capital-name.png)          | The castle has one plate for its own region.    |

## Run locally

In separate terminals, start the local API and client from the repo root.

```sh
pnpm playtest:start --players 6 --reset
pnpm --filter @mamalik/client playtest
```

Once both ports are ready, run the click-through. It opens `http://127.0.0.1:5180/?playtest=bot1` and
puts the PNGs in `docs/g0/`. It uses an installed Chromium browser with a temporary profile and closes it
at the end.

```sh
pnpm --filter @mamalik/worker exec tsx scripts/g0-playtest.mjs
```

Lint, typecheck and Prettier passed. All 798 tests passed with
`pnpm -r test --configLoader native --maxWorkers 2` in the Windows sandbox, where the default config bundler
hit a parent-directory access error.

## Real-phone checklist

- [ ] On iPhone Safari and Android Chrome, open a reachable playtest client as bot1.
- [ ] At the opening zoom, tap the centre and an edge of owned and neutral land. Tap a visible site icon
      at the same zoom. Each tap should open the card for that land.
- [ ] Tap a site chip, then open a HUD resource and the HUD pull-down in turn. Each should replace the
      previous sheet, and closing it should return to the map.
- [ ] Close a card by tapping the dim area, reopen it and pull the handle down. Scroll a tall card by its
      body and check that it stays open.
- [ ] Pinch to the closest tier. Tap a site sprite and then the ground beside it. Tap one of your own
      army sprites when present and check that its controls open.
- [ ] Check one name plate at the capital. Open the capital card and enter via «ادخل العاصمة». Open an
      outpost’s «المزيد…» and make sure «رجوع» is readable and returns to the first page.
