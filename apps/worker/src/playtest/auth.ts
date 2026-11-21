import { createHash } from 'node:crypto';
import type { TokenVerifier } from '../../../server/src/auth.ts';
import type { Db } from '@mamalik/server/db';
import { DISPLAY_NAME_MAX } from '@mamalik/shared';

export function playtestVerifier(db: Db, verifySupabase: TokenVerifier): TokenVerifier {
  return async (token) => {
    if (!token.startsWith('playtest:')) return verifySupabase(token);
    const name = token.slice('playtest:'.length);
    if (!/^[A-Za-z0-9_-]+$/.test(name) || name.length > DISPLAY_NAME_MAX) throw new Error('Invalid name');

    const hex = createHash('sha256').update(`al-mamalik:playtest:${name}`).digest('hex');
    // UUIDv8 with RFC variant bits, derived deterministically from the bot name.
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    const [player] = await db.query('select 1 from players where id = $1', [id]);
    if (!player) {
      await db.transaction(async (tx) => {
        await tx.query('insert into auth.users (id) values ($1) on conflict do nothing', [id]);
        await tx.query('insert into players (id, display_name) values ($1, $2) on conflict do nothing', [
          id,
          name,
        ]);
      });
    }
    return { id };
  };
}
