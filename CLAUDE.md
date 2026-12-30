# Al-Mamalik (الممالك): project guide for Claude Code

الممالك is an async strategy game for a group of friends. Each group has a **room** and plays a season (7 days by default) on one
shared map: gather, expand, raid, take land, sign pacts and break them. Battles are planned, then settled by the server and watched
as a replay. Nobody has to be online at the same time as anyone else.

> `CLAUDE.md` (Claude Code) and `AGENTS.md` (Codex, and Gemini through `.gemini/settings.json`) say the same thing. Edit both together.

## The code is the source of truth

Documents explain the idea of the game. If a document and the code disagree, the code is right: fix the document. Read what your
task needs, not everything.

| File                                                   | When you need it                                             |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `docs/GDD.md`                                          | What the game is and which rules exist                       |
| `docs/progress.md`                                     | What is live, who is working on what, environment            |
| `docs/al-mamalik-version-2.md`                         | Next season: ideas, owners, what Hesham approved             |
| `docs/decisions.md`                                    | Choices already made and why, before proposing something new |
| `docs/visual-language.md`, `docs/characters/`          | The look, before changing a screen or art                    |
| `docs/playtest.md`, `docs/deploy.md`, `docs/assets.md` | Running it locally, hosting, sources of art and sound        |

`docs/archive/` is history. Dates and "GDD §" numbers in code comments point to `docs/archive/2026-12-30/`.

## Where things are

TypeScript, pnpm workspaces.

- `packages/shared`: the rules. Pure functions and numbers (`src/config/`), no I/O. The battle is `simulateCombatRanks`.
- `apps/server`: Fastify API. Checks every command and saves the result. `LIVE_SEASON` in `services/seasonMap.ts` says which rules a
  new season gets.
- `apps/worker`: runs scheduled events when they are due. Also the bots and the local playtest.
- `apps/client`: Vite PWA. Everything on screen is Phaser 4; React is only the shell.
- `supabase/migrations`: the Postgres schema. `tools/`: scripts that build art and sound. `specs/tla`: formal checks of war rules.

Names with `V6` in the code are the current system, not an old one. Hex code only replays old battles.

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
pnpm playtest:start --players 6 --reset   # local game, no Supabase; see docs/playtest.md
```

## Do not break these

1. **The server decides.** The client sends commands and shows results. It never works out an outcome that counts.
2. **Battles are repeatable.** Same input and seed, same result. No `Math.random()` in `shared`; the client only plays the saved log.
3. **No ticking.** Resources are computed from a rate and a time. Anything timed is a `scheduled_events` row that is safe to run twice.
4. **Numbers live in config.** Balance changes do not touch logic.
5. **A running season keeps its rules.** Put a new rule behind a season flag.
6. **UTC in the database.** Cairo time only for the truce and for display.
7. **Phaser for every screen.** No HTML panels or forms, only inputs the browser must own. Arabic is right to left.
8. **Phone first.** Check a changed screen at 360 to 430 px wide, and say if it was not seen on a real phone.

## Working together

- **Hesham decides** game rules, new visual styles, and anything that goes live. Label ideas as ideas. Do not ask again about what he
  already approved; carry on until there is a real question.
- **Never discard work you did not make.** Other sessions share this repo. No `git checkout -- <file>`, `git restore`, `git stash drop`
  or force push on their changes; ask first.
- **Branches:** start from `origin/main` in a worktree, merge into `main` when tests pass, then remove the worktree. Keep the main
  folder on `main` and clean.
- **Going live** needs Hesham's word: `git push origin main:codex/deploy-playtest`, never forced. Never check out or commit on that
  branch. Migrations go to the live database first.
- **Patch note:** a change that matters to players adds an entry at the top of `apps/client/src/updates/patchNotes.ts` in plain
  Egyptian Arabic with real numbers. Small fixes and invisible changes get none. Never reuse an `id`.
- **Leave a trace:** when you pause or finish, update your lines in `docs/progress.md`. A decision by Hesham gets one line in
  `docs/decisions.md`. Keep both short and do not add new top-level documents.
- **Be honest about evidence.** Say what you saw, what you simulated and what you guess. Bots show balance, not fun.
- **Reviewers** (`.claude/agents`, `.codex/agents`, `.gemini/agents`) are there when Hesham asks for a review. They are not a required step.
