Paste this as your first message in Claude Code, from inside the new project folder:

---

Read CLAUDE.md and docs/GDD.md first.

We're starting Milestone 1. Do step 1 only:

- Scaffold the pnpm monorepo exactly as described in CLAUDE.md (packages/shared, apps/server, apps/worker, apps/client).
- TypeScript strict, ESLint + Prettier, Vitest, and a GitHub Actions workflow that runs lint + tests.
- In packages/shared, add the config tables for resources, buildings and units from the GDD, plus the lazy
  resource function `currentAmount(state, now)` with tests (including the 12-hour cap).
- Write the first SQL migration for: seasons, players, kingdoms, regions, region_adjacency, buildings,
  build_queue, scheduled_events.
- Create docs/decisions.md and log any choices you made.

Before writing code, show me your plan and any questions. Stop after step 1 so I can review.
