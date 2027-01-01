/** Combat V6 kingdom-wide unit levels: read them, order an upgrade, finish it (scheduled event). */
import {
  eraPlanFrom,
  levelsFromRows,
  planUpgrade,
  realMs,
  seasonIsActiveEconomy,
  spendStock,
  stockAt,
  stockShortfall,
  upgradeOpensAt,
  type UnitLevels,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { kingdomClock, seasonIsCombatV6 } from './clock.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { scheduleDesertion, scheduleStarvation } from './upkeep.ts';

export const UNIT_UPGRADE_EVENT = 'unit_upgrade';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/** Current level of every V6 type for a kingdom (start level where no row exists). */
export async function readUnitLevels(q: Queryable, kingdomId: string): Promise<UnitLevels> {
  const rows = await q.query<{ unit_type: string; level: number }>(
    'select unit_type, level from kingdom_unit_levels where kingdom_id = $1',
    [kingdomId],
  );
  return levelsFromRows(rows);
}

/** Validates, pays and starts the upgrade of one unit type by one level. */
export async function orderUpgrade(db: Db, kingdomId: string, unit: string, now: UtcMillis): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now, unit);
    const stock = await lockStock(tx, kingdomId);
    const levels = await readUnitLevels(tx, kingdomId);
    const [running] = await tx.query('select 1 from unit_upgrades where kingdom_id = $1 and status = $2', [
      kingdomId,
      'in_progress',
    ]);
    const [season] = await tx.query<{ config: unknown }>('select config from seasons where id = $1', [
      seasonId,
    ]);
    const level = (levels as Record<string, number>)[unit] ?? 1;
    const plan = planUpgrade({
      combatV6: await seasonIsCombatV6(tx, seasonId),
      unit,
      level,
      running: Boolean(running),
      active: seasonIsActiveEconomy(season?.config),
      opensAt: upgradeOpensAt(level + 1, eraPlanFrom(season?.config), now),
    });
    if (!plan.ok) throw new ApiError(409, plan.error);
    const missing = stockShortfall(stock, plan.cost, now);
    if (missing.length) {
      const have = stockAt(stock, now);
      throw new ApiError(409, 'not_enough_resources', {
        need: plan.cost as Record<string, number>,
        have: Object.fromEntries(missing.map((r) => [r, Math.floor(have[r])])),
      });
    }
    const spent = spendStock(stock, plan.cost, now);
    await writeStock(tx, kingdomId, spent);
    await scheduleStarvation(tx, kingdomId, spent, now);
    await scheduleDesertion(tx, kingdomId, spent, now);
    const completes = now + realMs(await kingdomClock(tx, kingdomId), plan.durationMs);
    const [row] = await tx.query<{ id: string }>(
      `insert into unit_upgrades (kingdom_id, unit_type, from_level, to_level, cost_paid, started_at, completes_at)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        kingdomId,
        plan.unit,
        plan.fromLevel,
        plan.toLevel,
        JSON.stringify(plan.cost),
        iso(now),
        iso(completes),
      ],
    );
    const [ev] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5) returning id`,
      [
        seasonId,
        UNIT_UPGRADE_EVENT,
        JSON.stringify({ kingdomId, upgradeId: row?.id }),
        iso(completes),
        `unit_upgrade:${row?.id}`,
      ],
    );
    await tx.query('update unit_upgrades set scheduled_event_id = $2 where id = $1', [row?.id, ev?.id]);
  });
}

/** Worker handler: an upgrade finished. Idempotent (only an in-progress row is processed). */
export async function completeUnitUpgrade(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const id = typeof payload.upgradeId === 'string' ? payload.upgradeId : null;
  if (!id) throw new Error('unit_upgrade: payload has no upgradeId');
  const [u] = await tx.query<{ kingdom_id: string; unit_type: string; to_level: number }>(
    `select kingdom_id, unit_type, to_level from unit_upgrades where id = $1 and status = 'in_progress' for update`,
    [id],
  );
  if (!u) return;
  await tx.query(
    `insert into kingdom_unit_levels (kingdom_id, unit_type, level, updated_at) values ($1, $2, $3, $4)
     on conflict (kingdom_id, unit_type) do update set level = greatest(kingdom_unit_levels.level, excluded.level),
       updated_at = excluded.updated_at`,
    [u.kingdom_id, u.unit_type, u.to_level, iso(firesAt)],
  );
  await tx.query(`update unit_upgrades set status = 'done' where id = $1`, [id]);
}

/** The running upgrade of a kingdom, if any (for the capital screen). */
export async function readRunningUpgrade(
  q: Queryable,
  kingdomId: string,
): Promise<{ unit: string; toLevel: number; completesAt: string } | null> {
  const [u] = await q.query<{ unit_type: string; to_level: number; completes_at: Date }>(
    `select unit_type, to_level, completes_at from unit_upgrades where kingdom_id = $1 and status = 'in_progress'`,
    [kingdomId],
  );
  return u ? { unit: u.unit_type, toLevel: u.to_level, completesAt: u.completes_at.toISOString() } : null;
}
