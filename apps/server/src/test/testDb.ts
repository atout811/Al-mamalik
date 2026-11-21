/**
 * Local Postgres (PGlite) with every migration applied and Supabase's `auth.users` stubbed.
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

export async function createTestDb(dataDir?: string): Promise<TestDb> {
  const pg = new PGlite(dataDir);
  try {
    await pg.exec(`create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key);
      create schema if not exists local_db;
      create table if not exists local_db.migrations (name text primary key);`);
    const applied = new Set(
      (await pg.query<{ name: string }>('select name from local_db.migrations')).rows.map((r) => r.name),
    );
    for (const file of readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      if (applied.has(file)) continue;
      await pg.transaction(async (tx) => {
        await tx.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
        await tx.query('insert into local_db.migrations (name) values ($1)', [file]);
      });
    }
  } catch (err) {
    await pg.close();
    throw err;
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
