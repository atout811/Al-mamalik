# Progress

One page: what is live, who is doing what, what comes next. Replace old lines instead of adding below them. Test numbers and
long findings belong in the commit message or in the item's section of [al-mamalik-version-2.md](al-mamalik-version-2.md).
Everything up to 2026-12-30 is in [archive/2026-12-30/progress.md](archive/2026-12-30/progress.md).

## Live

- `codex/deploy-playtest` at `75c780a` (2026-12-29): the war rules for new seasons.
- The trial season in the room «تيست» runs with the rules it started with. No updates to it, only fixes.

## Active

| Work | Where | State |
| --- | --- | --- |
| `MAP-01`, `MAP-02`: bridge river map, 95 regions, royal garden, reserved lands | `../Al-Mamalik-river`, `feat/v2-bridge-river` | Built, not committed. Next: guards that grow stronger towards the middle, a real phone, then Hesham's word to merge |
| Achievements | `../Al-Mamalik-achievements`, `feat/achievements` | Notes only, not committed |
| War rules study | `../Al-Mamalik-v2sim`, `study/v2-war-rules` | Simulation code, not committed, not for merging |
| `WAR-01` war rules | on `main`, live for new seasons | Watch the first season that starts with them |

Two older worktrees with uncommitted work, owner unknown: `.claude/worktrees/agent-a7d38b7aedc292325` and `fix-garrison-cap-stepper`.

## When you bring `main` into an older branch

The cleanup of 2026-12-31 moved things:

- `ui/tsAssets.ts` is now `ui/gameArt.ts` (`loadGameArt`), and `ts:` texture keys are gone.
- `docs/` was rewritten. If a document conflicts, keep the one on `main` and add your own facts in a line or two.
- Unused rules, refusal codes and the old Hex battle code were removed from `packages/shared`, `errors.ts` and `format.ts`.
- Deleted files are in the tag `pre-cleanup-2026-12-30` and in git history.

## Next

- Next season's list and what Hesham approved: [al-mamalik-version-2.md](al-mamalik-version-2.md).
- Found on 2026-12-31, waiting for Hesham:
  - Joint campaigns and paid protection only work with the removed daily war hour, so no player can reach them. Bring them back on
    arrival time, or delete them.
  - The daily journal names the battlefield only for old battle versions (`services/journal.ts`, `sim_version` 10 or 11), so new
    battles have no terrain line.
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
