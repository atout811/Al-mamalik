/**
 * In-memory Postgres (PGlite) with every migration in supabase/migrations applied, so server tests
 * exercise the real schema without a database server. Supabase's `auth.users` is stubbed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { Db, Queryable } from '../db.ts';

const MIGRATIONS = fileURLToPath(new URL('../../../../supabase/migrations', import.meta.url));

export interface TestDb extends Db {
  /** Adds an auth.users row, as Supabase does when someone first signs in. */
  addAuthUser(id: string): Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();
  await pg.exec('create schema auth; create table auth.users (id uuid primary key);');
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await pg.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }

  const wrap = (q: { query: PGlite['query'] }): Queryable => ({
    query: async <T>(sql: string, params: readonly unknown[] = []) =>
      (await q.query<T>(sql, [...params])).rows,
  });

  return {
    ...wrap(pg),
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx))),
    close: () => pg.close(),
    addAuthUser: async (id) => {
      await pg.query('insert into auth.users (id) values ($1)', [id]);
    },
  };
}
