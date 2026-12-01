# Demo — M1 step 2: magic-link login, join a season, capital + 2 regions

## One-time setup

1. Copy `.env.example` to `.env` and fill it in:
   - `VITE_SUPABASE_ANON_KEY`: from Supabase → Project Settings → API (anon or publishable key).
   - `DATABASE_URL`: from Supabase → Project Settings → Database → connection string (session pooler).
2. Apply the migrations in `supabase/migrations/` to the project, in filename order. Use the Supabase MCP
   server, the SQL editor, or `npx supabase db push`. (Already done for project `veqnaetalbqvvdzthuew` on
   2026-11-20. The file names match the versions Supabase recorded, so `db push` won't apply them twice.)
3. In Supabase → Authentication → URL Configuration, add `http://localhost:5173` to the redirect URLs.

## Run it

```
pnpm --filter @mamalik/server season:create --name "موسم تجريبي" --players 5 --starts 2026-11-23T07:00:00Z --days 7
pnpm --filter @mamalik/server dev
pnpm --filter @mamalik/client dev
```

Open http://localhost:5173 (phone width works best), then:

1. Enter your email and open the magic link.
2. Choose a display name.
3. Name your kingdom and found it.

You should see 3 regions (the capital on plains, plus one plains and one forest region), a level-1 castle, and
stock that starts ticking up once the season begins.
