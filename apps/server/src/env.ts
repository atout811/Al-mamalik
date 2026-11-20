import { z } from 'zod';

const Env = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (Supabase → Project Settings → Database)'),
  SUPABASE_URL: z.string().url(),
  /** Only for projects still on the legacy shared JWT secret. Leave unset to use JWKS. */
  SUPABASE_JWT_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  PORT: z.coerce.number().int().positive().default(3000),
});
export type Env = z.infer<typeof Env>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = Env.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Bad environment:\n${problems}\nCopy .env.example to .env and fill it in.`);
  }
  return parsed.data;
}
