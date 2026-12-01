# Progress

## Where we are (2026-12-01): design v2 reset

- The test season (20–26 Nov) failed. None of the friends liked the game. The capital city-builder had no meaning,
  the UX was bad and the UI wasn't consistent across screens.
- The design was rewritten:
  - `docs/GDD.md` v2: rooms, building on map regions, auto-chess battles with a formation per region.
  - `docs/visual-language.md`: the free Tiny Swords "small world" diorama, wood and paper UI.
- All older docs, plans, demos and reviews are in `docs/archive/`, and they are history only. That includes the
  v1 GDD, `decisions-v1.md`, `progress-v1.md`, and the side discussions in `archive/design-v2/`.
- The code still implements v1: capital builder, old battle sim and old schema. Nothing from v2 is built yet.
- Old step lists (M6 C, G6–G8, J1, review batches) are cancelled.

## Next

1. **v2 build plan (with the user):**
   - Decide which v1 code we keep, which we rewrite and which we delete. Candidates: the capital builder and roads
     (delete), the battle sim (rewrite for the 3×5 boards), map and regions (adapt to sites and stars), auth,
     worker, journal and push (keep).
   - Already decided for deletion: all long-siege code, and all population / satisfaction (popularity) / tax code.
   - Pick the smallest playable v2 loop: room, map with sites, build on sites, formations, one battle with an
     arena replay.
   - Write the plan as short steps in this file.
2. Settle the balance open questions in `docs/GDD.md` §15 on the simulator, not on paper.

## Environment

- **Supabase project:** `veqnaetalbqvvdzthuew` (eu-central-1). The Supabase MCP server is set up in `.mcp.json`.
- **`.env`** (git-ignored) has everything filled in. `DATABASE_URL` uses the **session pooler**
  (`aws-0-eu-central-1.pooler.supabase.com:5432`). The direct `db.…` host is IPv6-only, and this machine can't
  reach it.
- **Auth tokens are ES256, verified against the project's JWKS.** No JWT secret is needed.
- **Migrations:** see `supabase/migrations/`. The list of applied migrations is in `docs/archive/progress-v1.md`.
  `20261122094422_capital_builder` (roads) was never applied and belongs to the v1 capital builder.
  When you apply a migration through MCP, rename the local file to the version Supabase records.
- **Run:**
  - `.claude/launch.json` has these configs:
    - `server` (:3000).
    - `client` (:5173, proxies `/api` to the server).
    - `playtest-api` (:3100, local DB in `.playtest/`, fast clock).
    - `playtest-client` (:5180).
  - Playtest players open `http://127.0.0.1:5180/?playtest=bot1` (bot2, bot3 and so on for the others).
  - Details are in `docs/playtest.md`.
- **pnpm 10.12.1** is installed globally. Node 25 on this machine has no corepack.

## Working agreement

- **Save tokens.** Use a fresh session per step and ask all questions in one batch at the start. Filter command
  output down to summaries. Delegate only medium, self-contained coding tasks to cheaper models.
- **A step is finished when:**
  - Format, lint, typecheck and tests all pass.
  - `docs/decisions.md` is updated if a rule was decided.
  - The demo note is in the PR or commit, not a new file in `docs/`.
  - The work is committed on the step branch and merged to `main`.
