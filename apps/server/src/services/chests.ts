/**
 * What a player wins (ECO-03). In a season with `config.activeEconomy` a prize fills the storehouse and the rest waits in
 * a chest; in every other season it goes on top of the stock, as it always did.
 */
import {
  ACTIVE_ECONOMY,
  STOCK_RESOURCES,
  addStock,
  fitStock,
  fixedHoursMs,
  stockAt,
  sumStock,
  type ChestView,
  type StockCost,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { kingdomClock, kingdomIsActive } from './clock.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { scheduleDesertion, scheduleStarvation } from './upkeep.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/**
 * Pays a prize. `source` names what it is for: the same one is paid once. `chest`: all of it waits in a chest, to be
 * opened by hand. The caller recomputes nothing: rates do not change.
 */
export async function payPrize(
  tx: Queryable,
  kingdomId: string,
  prize: StockCost,
  source: string,
  at: UtcMillis,
  { chest = false }: { chest?: boolean } = {},
): Promise<void> {
  if (sumStock(prize) <= 0) return;
  const stock = await lockStock(tx, kingdomId);
  if (!(await kingdomIsActive(tx, kingdomId))) {
    await writeStock(tx, kingdomId, addStock(stock, prize, at));
    return;
  }
  const { in: put, over } = chest ? { in: {}, over: prize } : fitStock(stock, prize, at);
  const until = at + fixedHoursMs(await kingdomClock(tx, kingdomId), ACTIVE_ECONOMY.chestHours);
  // A prize that fits leaves an empty chest behind, so that it cannot be paid again.
  const [row] = await tx.query(
    `insert into chests (kingdom_id, source, holds, created_at, expires_at, opened_at)
     values ($1, $2, $3::jsonb, $4, $5, $6) on conflict (kingdom_id, source) do nothing returning id`,
    [kingdomId, source, JSON.stringify(over), iso(at), iso(until), sumStock(over) > 0 ? null : iso(at)],
  );
  if (!row || sumStock(put) <= 0) return;
  const next = addStock(stock, put, at);
  await writeStock(tx, kingdomId, next);
  await scheduleStarvation(tx, kingdomId, next, at);
  await scheduleDesertion(tx, kingdomId, next, at);
}

export async function readChests(q: Queryable, kingdomId: string, now: UtcMillis): Promise<ChestView[]> {
  const rows = await q.query<{ id: string; holds: StockCost; expires_at: Date }>(
    `select id, holds, expires_at from chests
     where kingdom_id = $1 and opened_at is null and expires_at > $2 order by expires_at, id`,
    [kingdomId, iso(now)],
  );
  return rows.map((r) => ({ id: r.id, holds: r.holds, expiresAt: r.expires_at.getTime() }));
}

/** Opens a chest: the storehouse takes what fits, and the rest goes on waiting. */
export async function openChest(db: Db, kingdomId: string, chestId: string, now: UtcMillis): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const stock = await lockStock(tx, kingdomId);
    const [chest] = await tx.query<{ holds: StockCost }>(
      `select holds from chests
       where id = $1 and kingdom_id = $2 and opened_at is null and expires_at > $3 for update`,
      [chestId, kingdomId, iso(now)],
    );
    if (!chest) throw new ApiError(404, 'chest_gone');
    const { in: put, over } = fitStock(stock, chest.holds, now);
    if (sumStock(put) <= 0) {
      const have = stockAt(stock, now);
      const full = STOCK_RESOURCES.filter((r) => (over[r] ?? 0) > 0);
      throw new ApiError(409, 'chest_no_room', {
        have: Object.fromEntries(full.map((r) => [r, Math.floor(have[r])])),
      });
    }
    await tx.query('update chests set holds = $2::jsonb, opened_at = $3 where id = $1', [
      chestId,
      JSON.stringify(over),
      sumStock(over) > 0 ? null : iso(now),
    ]);
    const next = addStock(stock, put, now);
    await writeStock(tx, kingdomId, next);
    await scheduleStarvation(tx, kingdomId, next, now);
    await scheduleDesertion(tx, kingdomId, next, now);
  });
}
