import type { Queryable } from '../db.ts';

/**
 * Battles take game time now: an army arriving only starts the fight. This lets the arrival happen (`poll` reads
 * the kingdom, which processes due events), then returns a clock one second after the last running battle ends.
 * The caller sets its clock to that and polls again, which applies the result.
 */
export async function settleBattles(
  db: Queryable,
  now: number,
  poll: () => Promise<unknown>,
): Promise<number> {
  await poll();
  const [row] = await db.query<{ t: Date | null }>(
    "select max(ends_at) as t from battles where status = 'running'",
  );
  return row?.t ? Math.max(now, row.t.getTime() + 1000) : now;
}
