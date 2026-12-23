import { buildApp } from './app.ts';
import { supabaseVerifier } from './auth.ts';
import { createPgDb } from './db.ts';
import { readEnv } from './env.ts';
import { LIVE_SEASON } from './services/seasonMap.ts';

const env = readEnv();
const app = buildApp({
  ...LIVE_SEASON,
  db: createPgDb(env.DATABASE_URL),
  verifyToken: supabaseVerifier({ supabaseUrl: env.SUPABASE_URL, jwtSecret: env.SUPABASE_JWT_SECRET }),
  vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null,
  appUrl: env.APP_URL ?? '',
  corsOrigins: (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  logger: true,
});

app.listen({ port: env.PORT, host: '0.0.0.0' }).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
