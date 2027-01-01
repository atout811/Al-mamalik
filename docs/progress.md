# Progress

One page: what is live, who is doing what, what comes next. Replace old lines instead of adding below them. Test numbers and
long findings belong in the commit message or in the item's section of [al-mamalik-version-2.md](al-mamalik-version-2.md).
Everything up to 2026-12-30 is in [archive/2026-12-30/progress.md](archive/2026-12-30/progress.md).

## Live

- `codex/deploy-playtest` at `caa8cb0` (2027-01-01, Hesham's word): new seasons start on the districts map with the assault and the
  den. The assault's migration is on the live database. Site and API answer; none of it was seen on a real phone. What came to `main`
  after it is not live, and needs the migrations `20270101120000`, `20270101130000`,
  `20270101140000`, `20270101150000` and `20270101160000` first.
- The trial season in the room «تيست» ended on 2026-12-30. No season is running; the next one starts with the war rules.

## Active

| Work | Where | State |
| --- | --- | --- |
| `MAP-01`, `MAP-02`: districts map for 3 to 20 players, royal garden, reserved lands | on `main`, open for new seasons | Merged 2026-12-31, opened by Hesham 2027-01-01. Next: a real phone |
| `BAT-01` the assault: battles over land led by hand, and the owner builds his defence | on `main`, open for new seasons (`assault`); migration `20261231120000_assault` is live | Works end to end in a local season (`pnpm playtest:start … --assault`). Seen in headless Edge at 360 to 430 px, **not on a real phone**, and not yet played by friends. Since 2027-01-01 Sanad's training battle is a small assault, and «who beats whom» is measured for it (`ASSAULT_COUNTERS`). Next: a real phone. The trial page's code is `../Al-Mamalik-lanes`, `trial/assault` |
| Fort tower (`BAL-04`), Haddam's order against it, no 8% for the defender | `t3/fort-tower-prototype`, not pushed, flag `fortTower` off | Prototype works. Waits for the shape of the battle (hand-led battle talks). A trap plus a level 3 tower gives the defender 80% |
| First day: 60 soldiers in every capital, every capital site at 3★ | on `main`, open for new seasons (`startSoldiers`), no migration | Hesham's word 2027-01-01. Sanad sends them out while the barracks is built. A rich capital gives no points. Seen in headless Edge, **not on a real phone** |
| `ECO-03`: resources from playing (camps, expedition, looting, monster twice, kingdom powers) | design in [al-mamalik-version-2.md](al-mamalik-version-2.md), bot study on `t3/land-economy-research` (not for merging) | Direction by Hesham 2026-12-31, split and numbers accepted as a start 2027-01-01. On `main` behind `activeEconomy`, closed: production, upkeep, storage, upgrade prices and eras, looting limits, the chest, the tries and the camps with their screens (camps button on the map; a free army of 100; four goals), the scorpion's prize in the same coin, the expedition (once a day, eight hours, two roads), one pinned upgrade with its percent on every camp and «رقّي دلوقتي», and a line in the return summary. Played in headless Edge at 360, 390 and 412 px, not on a real phone. Its three migrations (`20270101120000`, `130000`, `140000`) are not on the live database. Bot seasons (10 players): as many battles as without it, about 80 camp tries and 7,000 to 9,300 resources a day per kingdom, and storehouses still full on most days; bots hoard, so this says little about players. The guide has a page and tips for it, the lobby says the right hours of storage, and reports say why a raid took half or reached the day's limit. Not built: the trap and kit prizes, which have no meaning in assault seasons.  Bots: waste fixed, the evening player still runs out of land. Storm corridor trial on `trial/storm-path`: Hesham found the fight fun, asked for a free army of 100 and approved the rest of the path; all four stages and the beast are on the trial page (2027-01-01), played in headless Edge only, not seen on a real phone. 60 soldiers at the start, tested with bots (he approved the test, not the rule): one land for evening players on night one instead of none, and free land lasts the same. Waits for his decision |
| Kingdom powers and the storm corridor | on `main` behind `powers` in `LIVE_SEASON`, closed; migration `20270101150000_kingdom_powers`, not on the live database | The four powers work in the assault (attacker's hand, or laid in the owner's plan) and in the den. They are won in corridors: `battle/corridor/`, `config/corridors.ts`, `season/corridors.ts`, server `services/corridor.ts` and `services/powers.ts`, screens `powers/` and `beast/storm/`. Its stages open over three days (Hesham, 2027-01-01): 1 and 2, then 3 and 4, then the beast (`CORRIDOR.opensOn`, for all four). Only the storm's corridor is built: four stages and its beast, settled by the server from the orders, resumed where it was left. Ways in: «المزيد» and the camps' page. Without `activeEconomy` a corridor takes no tries and pays no resources. An owned power does not work inside camps and corridors. Played in a local season in headless Edge at 360, 390 and 430 px, **not on a real phone**. Local season: `--powers`, or `--all-powers` to own all four. Next: the other three corridors |
| `BAL-02` the characters' skills, Sanad first | on `main` behind `skills` in `LIVE_SEASON`, closed; migration `20270101160000_character_skills`, not on the live database | Sanad's four skills work in the assault on both sides, in the den, the camps and the corridors; not against the scorpion or a corridor's beast. Two are kept for the season, opened by his levels 2 and 4, one change. Picked under his row in «تطوير الجنود». Each shows its painted sign when it does its work, and is named in the summary only then. Rules in `battle/assault` and `battle/den`, numbers `config/skills.ts`, server `services/skills.ts`, screens `apps/client/src/skills/`. Bots: every pair helps a little and none wins everywhere (numbers in [al-mamalik-version-2.md](al-mamalik-version-2.md)). Seen in headless Edge at 360, 390 and 430 px, **not on a real phone**, and nobody has played it. Local season: `--skills`. Busy bot seasons with everything open (`activeEconomy`, `beasts`, `powers`, `skills`) against today's rules (10 players, 7 days, two seeds each): 297 and 307 battles against 302 and 323, 154 and 171 of them between players against 145 and 181, no broken rule. **Put off by Hesham (2027-01-01):** it touches everything, so it stays closed until the rest is finished; then he looks at the skills of all seven characters together. Nobody works on it before that. The older study on `t3/sanad-character-skills` is for the old battle and not for merging |
| `PVE-01` bandits: the den, stormed in turns | on `main`, open for new seasons (`den`), works only with `assault`; needs no migration of its own | Hesham played the trial page, liked it and said to merge it, small changes later (2026-12-31). Rules `packages/shared/src/battle/den/`, numbers `config/den.ts`, server `services/den.ts`, screen `apps/client/src/beast/den/`. Every free land that is no landmark is a den: 40 bandits at first, 12 more for each land the kingdom took, 100 from the fifth (x0.85 poor, x1.2 rich); the 25 at three lands of the trial never grew on the real maps. Each kind of soldier is one squad. The server plays the orders again; how sure each blow was is told by the phone. Local season: `pnpm playtest:start … --assault --den`. Bot seasons with these numbers (districts, 6 and 9 players, 7 days) broke no rule. An army left alone took 24 of 34 dens of about 40 and 1 of 12 of 75 or more; with bots of mixed hands, a third of them careless, 7 of 8 and 11 of 42. An average hand that reads the den wins nine in ten with a full, mixed army. So large dens may be hard for a weak player: watch it. Played in headless Edge at 360 and 390 px: won, closed half way and resumed, called back, left alone. **Not on a real phone, and not by a person inside the game.** Trial page (older numbers): https://den.aqrab-trial.pages.dev, `TRIAL=den`. Not built: dens that learn from what the group did before |
| `PVE-01` monsters: the scorpion in turns, twice a season | on `main` behind `beasts` in `LIVE_SEASON`, closed; no migration | In the game since 2027-01-01 in place of the real-time fight, which is deleted. Rules `packages/shared/src/battle/scorpion/`, numbers `config/scorpion.ts` and `config/beast.ts`, server `services/beastEvent.ts` (fights the same fight again from the orders), screen `apps/client/src/beast/turns/ScorpionScene.ts`. What was chosen is in [al-mamalik-version-2.md](al-mamalik-version-2.md). One bot season (6 players, 21 days, seed b1): beaten both times, after 17 and 23 of her 24 hours, 15 and 21 fights of about 560 each, no broken rule. Played in a local season in headless Edge at 360 and 390 px: whole fight, retreat, closing the game and going on, no tries left, both ends. **Not on a real phone, and friends have only played the trial** (https://aqrab-trial.pages.dev, newer guard on https://guard.aqrab-trial.pages.dev). Left over: the `guest`/`live` hooks in `replayV6/` that only the old fight used. Since Hesham's word of 2027-01-01: days 3 and 5, 1,200 health for each active player, at most 15% more after a win. Next: the second monster, the rukh, approved; its trial page is being built on `trial/rukh`. Until it is in the game both visits are the scorpion's |
| Bridge river map, replaced by districts on 2026-12-31 | `../Al-Mamalik-river`, `feat/v2-bridge-river` | Not committed. Holds the notes of the hand-led battle talks. Hesham asked to keep the folder |
| Achievements | `../Al-Mamalik-achievements`, `feat/achievements` | Notes only, not committed |
| War rules study | `../Al-Mamalik-v2sim`, `study/v2-war-rules` | Simulation code, not committed, not for merging |
| `WAR-01` war rules | on `main`, live for new seasons | Watch the first season that starts with them |

## When you bring `main` into an older branch

The cleanup of 2026-12-31 moved things:

- `ui/tsAssets.ts` is now `ui/gameArt.ts` (`loadGameArt`), and `ts:` texture keys are gone.
- `docs/` was rewritten. If a document conflicts, keep the one on `main` and add your own facts in a line or two.
- Unused rules, refusal codes and the old Hex battle code were removed from `packages/shared`, `errors.ts` and `format.ts`.
- Joint campaigns and paid protection were deleted from the code. Their tables (`campaigns`, `protection_clashes`) and
  `diplomatic_agreements.escrow` are still in the database, unused.
- Deleted files are in the tag `pre-cleanup-2026-12-30` and in git history.

## Next

- Next season's list and what Hesham approved: [al-mamalik-version-2.md](al-mamalik-version-2.md).
- Open design findings, none approved, are in the "Design review" part of the archived progress file: repeated attacks, how hard the
  planning screen is to learn, and how strong the defence is.

## Environment

- **Supabase:** dev `veqnaetalbqvvdzthuew` (local `.env`, `.mcp.json`). Live playtest `sssmxfuakzooxovzkaju`, reached with the claude.ai
  Supabase connector and `project_id`.
- **Live addresses:** https://al-mamalik-playtest.pages.dev and the API `p01--mamalik-api--n64g2h6c9j4f.code.run`.
- `DATABASE_URL` uses the session pooler; the direct host is IPv6 only and this computer cannot reach it.
- A migration applied through MCP gets a version there: rename the local file to match.
- `.claude/launch.json`: `server` 3000, `client` 5173, `playtest-api` 3100, `playtest-client` 5180. pnpm 10.12.1.
- Close every game tab you open: the music keeps playing.
