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
| `ECO-03`: resources from playing (camps, expedition, looting, monster twice, kingdom powers) | design in [al-mamalik-version-2.md](al-mamalik-version-2.md), bot study on `t3/land-economy-research` (not for merging) | Direction by Hesham 2026-12-31, numbers not approved. Bots: waste fixed, the evening player still runs out of land. Storm corridor trial (first stage and beast) on `trial/storm-path`, waiting for Hesham to play it |
| Sanad's skills (`BAL-02`) | study on `t3/sanad-character-skills`, not pushed, not for merging | Stopped 2026-12-31. Hesham moved skills to the battle thread |
| `PVE-01`: bandit battle led by hand, real time | trials only, `art-src/lab/bandit-battle-2026-12-31` (this computer) | Five ideas rejected, the camp raid has no answer yet. See the item in [al-mamalik-version-2.md](al-mamalik-version-2.md) |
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
