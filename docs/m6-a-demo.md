# M6 batch A · Quick visual fixes

| View                                      | Before                                                           | After                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Six navigation tabs with the map selected | ![Original navigation tabs](m6-a/before-tabs.png)                | ![Vector navigation tabs](m6-a/after-tabs.png)                                           |
| HUD and alerts bell                       | ![Original HUD](m6-a/before-hud.png)                             | ![HUD with vector bell](m6-a/after-hud.png)                                              |
| Fit and list seals on the world map       | ![Original map seals](m6-a/before-map-seals.png)                 | ![Vector map seals](m6-a/after-map-seals.png)                                            |
| People sheet                              | ![People sheet with Arabic-Indic digits](m6-a/before-people.png) | ![People sheet with Western digits](m6-a/after-people.png)                               |
| Practice attackers                        | ![Original practice attackers](m6-a/before-practice.png)         | ![Practice attackers with plain-language names and description](m6-a/after-practice.png) |

## Acceptance

- From the world map, a player can identify all six tabs, see which one is selected, and open notifications
  and the map lists through the round seals.
- From the capital, a player can open the People sheet and read `50%`, `40 من 60` and a zero change in Western digits.
- In «صمّم الدفاع», a player can choose «حصار تقيل» or «جيش صغير سريع» and read how that army fights before starting the practice battle.

## Capture and phone check

Headless Edge and Playwright used the local playtest client with a signed-in bot, a 390×844 touch viewport,
47 px top and 34 px bottom safe areas, and a DPR 3 backing buffer. PNG crops retain device pixels. The before
run served the branch's starting client source from Git. The after run served the edited worktree. Both runs
used the same local playtest data. Edge used the browser's fallback fonts because remote font requests were
blocked in this environment.

The signed-in touch test opened all six tabs, notifications, the map lists, the People sheet, and the
practice list. Selecting «جيش صغير سريع» changed the description. The HUD, tab bar and map tools also fit
at all six mobile-checklist sizes at DPR 2 and 3.

On a real phone, check the tab glyphs and selection, the bell and map tools, the direction of percentages in
the People sheet, and the descriptions after selecting each practice attacker.
