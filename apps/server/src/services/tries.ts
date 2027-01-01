/** The one pool of tries that every side quest spends (ECO-03): the camps, and the paths of the powers. */
import { CAMPS, STOCK_RESOURCES, fixedHoursMs, triesNow, triesView } from '@mamalik/shared';
import type { SeasonClock, Tries, TriesView, UtcMillis } from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { payPrize } from './chests.ts';
import { kingdomClock, kingdomIsActive } from './clock.ts';

const everyMs = (clock: SeasonClock) => fixedHoursMs(clock, CAMPS.tries.everyHours);

interface TriesRow {
  amount: number;
  counted_at: Date;
  won: number;
}
/** Nobody has spent any yet: what every kingdom began the season with, and what came back since. */
async function readTriesRow(
  q: Queryable,
  kingdomId: string,
  lock = false,
): Promise<{ tries: Tries; won: number }> {
  const [row] = await q.query<TriesRow>(
    `select amount, counted_at, won from kingdom_tries where kingdom_id = $1${lock ? ' for update' : ''}`,
    [kingdomId],
  );
  if (row) return { tries: { amount: row.amount, at: row.counted_at.getTime() }, won: row.won };
  const [season] = await q.query<{ starts_at: Date | null }>(
    'select s.starts_at from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return { tries: { amount: CAMPS.tries.first, at: season?.starts_at?.getTime() ?? 0 }, won: 0 };
}

export async function readTries(
  q: Queryable,
  kingdomId: string,
  clock: SeasonClock,
  now: UtcMillis,
): Promise<TriesView & { untilChest: number }> {
  const { tries, won } = await readTriesRow(q, kingdomId);
  return {
    ...triesView(tries, now, everyMs(clock)),
    untilChest: CAMPS.chestEvery - (won % CAMPS.chestEvery),
  };
}

/** Takes `n` tries, or refuses with `no_tries`. The caller holds the season (`lockCommandSeason`). */
export async function spendTries(tx: Queryable, kingdomId: string, n: number, now: UtcMillis): Promise<void> {
  if (!(await kingdomIsActive(tx, kingdomId))) throw new ApiError(409, 'not_active_economy');
  // The kingdom is the lock: its row of tries may not be there yet.
  await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
  const { tries } = await readTriesRow(tx, kingdomId, true);
  const have = triesNow(tries, now, everyMs(await kingdomClock(tx, kingdomId)));
  if (have.amount < n) throw new ApiError(409, 'no_tries', { need: n, have: have.amount });
  await tx.query(
    `insert into kingdom_tries (kingdom_id, amount, counted_at) values ($1, $2, $3)
     on conflict (kingdom_id) do update set amount = excluded.amount, counted_at = excluded.counted_at`,
    [kingdomId, have.amount - n, new Date(have.at).toISOString()],
  );
}

/** Tries that come back from a fight that was lost: never more than a kingdom can keep. */
export async function returnTries(
  tx: Queryable,
  kingdomId: string,
  n: number,
  now: UtcMillis,
): Promise<void> {
  if (n <= 0) return;
  await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
  const { tries } = await readTriesRow(tx, kingdomId, true);
  const have = triesNow(tries, now, everyMs(await kingdomClock(tx, kingdomId)));
  const amount = Math.min(CAMPS.tries.most, have.amount + n);
  await tx.query('update kingdom_tries set amount = $2, counted_at = $3 where kingdom_id = $1', [
    kingdomId,
    amount,
    new Date(amount >= CAMPS.tries.most ? now : have.at).toISOString(),
  ]);
}

/** `n` tries were won with: every few of them fill a chest of one prize in every resource. Call it once for each fight. */
export async function winTries(
  tx: Queryable,
  kingdomId: string,
  n: number,
  prize: number,
  at: UtcMillis,
): Promise<number> {
  const [row] = await tx.query<{ won: number }>(
    'update kingdom_tries set won = won + $2 where kingdom_id = $1 returning won',
    [kingdomId, n],
  );
  if (!row) return 0;
  const every = CAMPS.chestEvery;
  const before = Math.floor((row.won - n) / every);
  const now = Math.floor(row.won / every);
  const each = Math.round(prize / STOCK_RESOURCES.length);
  for (let i = before + 1; i <= now; i++)
    await payPrize(
      tx,
      kingdomId,
      Object.fromEntries(STOCK_RESOURCES.map((r) => [r, each])),
      `tries:${i * every}`,
      at,
      { chest: true },
    );
  return now - before;
}
