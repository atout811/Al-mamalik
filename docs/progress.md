# Progress

One page: what is live, who is doing what, what comes next. Replace old lines instead of adding below them. Test numbers and
long findings belong in the commit message or in the item's section of [al-mamalik-version-2.md](al-mamalik-version-2.md).
Everything up to 2026-12-30 is in [archive/2026-12-30/progress.md](archive/2026-12-30/progress.md).

## Live

- `codex/deploy-playtest` at `607f0e9` (2026-12-31): the cleanup, the resource arrows, the 150 cap on returning soldiers, full 100 from a
  saved 8-squad formation, and the (+) button of the soldier picker. No migration. Site and API checked live; none of it on a real phone.
- The trial season in the room «تيست» ended on 2026-12-30. No season is running; the next one starts with the war rules.

## Active

| Work | Where | State |
| --- | --- | --- |
| `MAP-01`, `MAP-02`: districts map for 3 to 20 players, royal garden, reserved lands | on `main`, not in `LIVE_SEASON` | Merged 2026-12-31. Next: a real phone, then Hesham's word to switch new seasons to it |
| `BAT-01` the assault: battles over land led by hand, and the owner builds his defence | on `main`, flag `assault` off in `LIVE_SEASON`; migration `20261231120000_assault` is not on the live database and **must go there before the next deploy of `main`**, even with the flag off | Works end to end in a local season (`pnpm playtest:start … --assault`). Seen in headless Edge at 360 to 430 px, **not on a real phone**, and not yet played by friends. Next: Hesham tries a local season, then his word. The trial page's code is `../Al-Mamalik-lanes`, `trial/assault` |
| Fort tower (`BAL-04`), Haddam's order against it, no 8% for the defender | `t3/fort-tower-prototype`, not pushed, flag `fortTower` off | Prototype works. Waits for the shape of the battle (hand-led battle talks). A trap plus a level 3 tower gives the defender 80% |
| `ECO-03`: resources from playing (camps, expedition, looting, monster twice, kingdom powers) | design in [al-mamalik-version-2.md](al-mamalik-version-2.md), bot study on `t3/land-economy-research` (not for merging) | Direction by Hesham 2026-12-31, numbers not approved. Bots: waste fixed, the evening player still runs out of land |
| Sanad's skills (`BAL-02`) | study on `t3/sanad-character-skills`, not pushed, not for merging | Stopped 2026-12-31. Hesham moved skills to the battle thread |
| `PVE-01`: battle led by hand, real time | `../Al-Mamalik-wings`, `trial/wings-command`, committed there only | Wings trial (swipes, horn): Hesham found it not fun, moving an army is the hard part. He then asked for the scorpion **in turns** (2026-12-31): pick a squad, land its blow by hand, raise the shields in time. Code `apps/client/src/beast/turns/`, private page https://claude.ai/artifact/PdmcWVU1WEdrMmjL5qKALm . He enjoyed it, and asked for clearer guidance and all seven squads to pick from. Guidance is in (`pad.ts`: one button, hand, lessons that stop the fight once), seen in headless Edge only. He approved the other four squads and a page to pick 3 of 7: built (`moves.ts`, `pick.ts`), bots win with nearly any three, played in headless Edge only. He is sending it to his friends: open link https://aqrab-trial.pages.dev (own Cloudflare Pages project `aqrab-trial`, uploaded by hand with wrangler, apart from the game), with an opinion page that copies a message for the group. They liked it a lot; nearly all found the guard's timing too hard. Cause: the sign was small and only 330 to 460 ms long. New guard: a ring closes where the blow lands, 620 to 760 ms (x0.8 in her rage), slightly wider windows; on a second link https://guard.aqrab-trial.pages.dev until Hesham says it replaces the first. Codex's painted hand and button are in that second link too (`assets/beast/turns/`). After playing it Hesham asked for timing in Watar's shot and for aim that counts what he sees: now Watar lets go as a ring shuts, Barq taps once more on impact, the wounded call one by one, and spears and pots count anywhere on her, however she lies (`shape.ts`). Reviewed by the designers and Gemini at his request: the hand works, choosing a squad matters little to a good player, she repeats herself, the mood is thin. He approved the five that followed, built on the second link: turns on the end card and in the message, `guard.bare` 0.05 and no fixed order after the tail cut, cheering soldiers, red storm and faster music in rage, a death into the sand with her own cries (CC0). His plan (2026-12-31): five or six monsters, each with its own attacks and way to be beaten, partly random skills, at most two a season at random. He then approved the shared system for them, and it is built on the scorpion, on the second link only: each limb wears a coat (stone, fur, thorns; Codex's art in `assets/beast/coats/`), she raises the limb she will strike with, stripping it stops her, whoever strikes from close by stands in front for her blow, and she leaves at sunset after 14 turns with the damage counted. Which limb wears what is the same for everybody; in the trial it changes every day (`?d=0` to `5` on the link shows each). Bots, average hand: reading her wins 92% with the ten best threes, a fixed rotation 9%; a good hand always wins, a weak one 15%. The coats change how a fight goes more than which three to bring. Full fights played in headless Edge at 360, 390 and 430 px; not on a real phone, no friend has tried it. Next: his and his friends' word on it, then skills (`BAL-02`, first with Sanad), then the second monster (the Rukh). Bandits: Gemini's draft (a gate the thumb holds shut, `src/beast/bandits/`) was turned down by Hesham on 2026-12-31. He chose storming their den and asked that they be clever and the den change; he then said to build it: `src/beast/den/`, https://den.aqrab-trial.pages.dev . In turns, three places (road, way in, yard), three posts in each, any one opens the way; two shapes of each place, so eight dens (`?d=0` to `7`), the next one after a win. They answer each blow by running to it or to a fire, which leaves another post thin; tricked once, they may only pretend to run (heads show behind the post). Hesham played it, liked it, found the bandits a bit weak and asked for 100 soldiers as on any land: now 100 against about 100 bandits, harder blows, losses even behind a good guard, and past the road a crowded post strikes second. He then wanted any number of squads, as in a normal attack, and found a target that sways left and right childish. Built with his yes: a page to arrange 1 to 8 squads (`muster.ts`, kinds may repeat), and new throws (`aim.ts`): nothing sways, Sakhr's spears draw together while he holds still under their arrows, Shoela's fire grows in the hand and may burst, and it matters what is hit (men, base, oil or stones). Bots, average hand, four mixed armies: reading them wins 74%, greedy 3%, always the same post 1%, a fixed rotation 2%; a weak hand 38%; a good hand 96% with 61 of 100 left. Two to seven squads all work, one kind alone seldom, eight about half. Codex's art in `assets/beast/den/`. Played to all four endings in headless Edge at 360, 390 and 430 px; this last version not yet by a person. The den now grows with the attacker's kingdom (asked by the ECO-03 thread, Hesham agreed there on 2026-12-31): 25 bandits up to the third land, 100 from ten, x0.85 poor and x1.2 rich (`banditsFor` in `den.ts`); up to 37 it is the yard only, up to 67 the way in and the yard. The trial opens on a page that shows the number and why (`lands.ts`), with an army as large as a normal den. Bots, average hand, same size on both sides: 25 wins 85%, 50 75%, 75 70%, 100 73%. The real game still uses `map/bandits.ts`. Shared by both fights now: `turns/theatre.ts`. Not built: dens that learn from what the group did before. Earlier trials: `art-src/lab/bandit-battle-2026-12-31` |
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
