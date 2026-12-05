/**
 * Training and garrisons (GDD §7, step 7): batches in a region's barracks, soldiers joining the region's
 * garrison, troops walking between own regions, starvation. Rules live in `@mamalik/shared`
 * (training/training.ts); this file persists. Every order spends from the one lazy stockpile.
 */
import {
  GARRISON_MOVE_MINUTES,
  TRAIN_UNITS,
  addStock,
  currentAmount,
  planGarrisonMove,
  planTrain,
  spendStock,
  desertionLoss,
  runsOutAt,
  GOLD_WARNING_HOURS,
  starvationLoss,
  stockAt,
  stockShortfall,
  trainMs,
  realHoursMs,
  realMs,
  trainRefund,
  type SimCounts,
  type SimUnit,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { kingdomClock, seasonIsCombatV2 } from './clock.ts';
import { enqueuePush } from './push.ts';
import { lockStock, recomputeEconomy, writeStock } from './build.ts';
import { addInbox } from './inbox.ts';
import { DESERTION_EVENT, GOLD_WARNING_EVENT, STARVATION_EVENT } from './upkeep.ts';

export const TRAIN_COMPLETE_EVENT = 'train_complete';
export const GARRISON_ARRIVE_EVENT = 'garrison_arrive';
export { DESERTION_EVENT, GOLD_WARNING_EVENT, STARVATION_EVENT };

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface TrainRow {
  id: string;
  kingdom_id: string;
  region_id: string;
  unit_type: SimUnit;
  count: number;
  status: 'queued' | 'in_progress' | 'done' | 'cancelled';
  position: number | null;
  cost_paid: Record<string, number>;
  scheduled_event_id: string | null;
}

async function kingdomCombatV2(tx: Queryable, kingdomId: string): Promise<boolean> {
  const [k] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  return k ? seasonIsCombatV2(tx, k.season_id) : false;
}

const REFUSAL_STATUS: Record<string, number> = { not_your_region: 403 };

async function barracksLevel(tx: Queryable, regionId: string): Promise<number> {
  const [s] = await tx.query<{ level: number }>(
    `select level from region_slots where region_id = $1 and building = 'barracks'`,
    [regionId],
  );
  return s?.level ?? 0;
}

async function addToGarrison(tx: Queryable, regionId: string, units: SimCounts, at: UtcMillis) {
  for (const [unit, n] of Object.entries(units)) {
    if (!n) continue;
    await tx.query(
      `insert into garrisons (region_id, unit_type, count, updated_at) values ($1, $2, $3, $4)
       on conflict (region_id, unit_type) do update set count = garrisons.count + excluded.count,
         updated_at = excluded.updated_at`,
      [regionId, unit, n, iso(at)],
    );
  }
}

/** Starts the region's next waiting batch if its barracks is idle, then renumbers what still waits. */
async function advanceBarracks(tx: Queryable, kingdomId: string, regionId: string, at: UtcMillis) {
  const [running] = await tx.query('select 1 from training_queue where region_id = $1 and status = $2', [
    regionId,
    'in_progress',
  ]);
  if (!running) {
    const [next] = await tx.query<TrainRow>(
      `select * from training_queue where region_id = $1 and status = 'queued'
       order by position, created_at limit 1`,
      [regionId],
    );
    if (next) {
      const level = (await barracksLevel(tx, regionId)) || 1;
      const completes =
        at + realMs(await kingdomClock(tx, kingdomId), trainMs(next.unit_type, next.count, level));
      const [k] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
        kingdomId,
      ]);
      const [ev] = await tx.query<{ id: string }>(
        `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
         values ($1, $2, $3, $4, $5) returning id`,
        [
          k?.season_id,
          TRAIN_COMPLETE_EVENT,
          JSON.stringify({ kingdomId, entryId: next.id }),
          iso(completes),
          `train:${next.id}`,
        ],
      );
      await tx.query(
        `update training_queue set status = 'in_progress', position = null, started_at = $2,
           completes_at = $3, scheduled_event_id = $4 where id = $1`,
        [next.id, iso(at), iso(completes), ev?.id],
      );
    }
  }
  await tx.query(
    `update training_queue q set position = r.n from (
       select id, row_number() over (order by position, created_at) as n from training_queue
       where region_id = $1 and status = 'queued') r where q.id = r.id`,
    [regionId],
  );
}

export interface TrainOrder {
  regionId: string;
  unit: string;
  count: number;
}

/** Validates, pays and queues (or starts) a batch at the region's barracks. */
export async function orderTrain(
  db: Db,
  kingdomId: string,
  order: TrainOrder,
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const stock = await lockStock(tx, kingdomId);
    const [region] = await tx.query<{ id: string; owner_kingdom_id: string | null }>(
      `select r.id, r.owner_kingdom_id from regions r join kingdoms k on k.season_id = r.season_id
       where r.id = $1 and k.id = $2`,
      [order.regionId, kingdomId],
    );
    if (!region) throw new ApiError(404, 'region_not_found');
    const [load] = await tx.query<{ running: number; waiting: number }>(
      `select count(*) filter (where status = 'in_progress')::int as running,
              count(*) filter (where status = 'queued')::int as waiting
       from training_queue where region_id = $1`,
      [region.id],
    );
    const plan = planTrain({
      regionOwned: region.owner_kingdom_id === kingdomId,
      barracksLevel: await barracksLevel(tx, region.id),
      unit: order.unit,
      // The catapult is trainable only in Combat V2 seasons.
      combatV2: await kingdomCombatV2(tx, kingdomId),
      count: order.count,
      running: (load?.running ?? 0) > 0,
      waiting: load?.waiting ?? 0,
    });
    if (!plan.ok) throw new ApiError(REFUSAL_STATUS[plan.error] ?? 409, plan.error);
    const missing = stockShortfall(stock, plan.cost, now);
    if (missing.length) {
      const have = stockAt(stock, now);
      throw new ApiError(409, 'not_enough_resources', {
        need: plan.cost as Record<string, number>,
        have: Object.fromEntries(missing.map((r) => [r, Math.floor(have[r])])),
      });
    }
    await writeStock(tx, kingdomId, spendStock(stock, plan.cost, now));
    await tx.query(
      `insert into training_queue (kingdom_id, region_id, unit_type, count, status, position, cost_paid)
       values ($1, $2, $3, $4, 'queued', $5, $6)`,
      [kingdomId, region.id, plan.unit, plan.count, (load?.waiting ?? 0) + 1, JSON.stringify(plan.cost)],
    );
    await advanceBarracks(tx, kingdomId, region.id, now);
  });
}

/** Cancels a batch: full refund while waiting, half once running. */
export async function cancelTrain(db: Db, kingdomId: string, entryId: string, now: UtcMillis): Promise<void> {
  await db.transaction(async (tx) => {
    const stock = await lockStock(tx, kingdomId);
    const [e] = await tx.query<TrainRow>(
      'select * from training_queue where id = $1 and kingdom_id = $2 for update',
      [entryId, kingdomId],
    );
    if (!e) throw new ApiError(404, 'not_found');
    if (e.status !== 'queued' && e.status !== 'in_progress') throw new ApiError(409, 'order_finished');
    await writeStock(tx, kingdomId, addStock(stock, trainRefund(e.cost_paid, e.status), now));
    if (e.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [e.scheduled_event_id],
      );
    }
    await tx.query(`update training_queue set status = 'cancelled', position = null where id = $1`, [e.id]);
    await advanceBarracks(tx, kingdomId, e.region_id, now);
  });
}

async function regionName(tx: Queryable, id: string): Promise<string> {
  const [r] = await tx.query<{ name: string }>('select name from regions where id = $1', [id]);
  return r?.name ?? '';
}

async function playerOf(tx: Queryable, kingdomId: string): Promise<string | null> {
  const [k] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  return k?.player_id ?? null;
}

/** Worker handler: a batch finished. Idempotent (only an in-progress row is processed). */
export async function completeTrain(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const entryId = typeof payload.entryId === 'string' ? payload.entryId : null;
  if (!entryId) throw new Error('train_complete: payload has no entryId');
  const [e] = await tx.query<TrainRow>(
    `select * from training_queue where id = $1 and status = 'in_progress' for update`,
    [entryId],
  );
  if (!e) return;
  const [region] = await tx.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id = $1',
    [e.region_id],
  );
  const kept = region?.owner_kingdom_id === e.kingdom_id;
  if (kept) await addToGarrison(tx, e.region_id, { [e.unit_type]: e.count }, firesAt);
  await tx.query(`update training_queue set status = $2, position = null where id = $1`, [
    e.id,
    kept ? 'done' : 'cancelled',
  ]);
  await advanceBarracks(tx, e.kingdom_id, e.region_id, firesAt);
  await recomputeEconomy(tx, e.kingdom_id, firesAt);
  const player = await playerOf(tx, e.kingdom_id);
  if (player && kept) {
    await enqueuePush(tx, player, {
      title: 'التدريب خلص',
      body: `${e.count} ${TRAIN_UNITS[e.unit_type].pluralAr} وصلوا حامية ${await regionName(tx, e.region_id)}`,
      url: '/',
    });
  }
}

// ----------------------------------------------------------------------------------------------
// Moving troops between own regions
// ----------------------------------------------------------------------------------------------

export interface MoveOrder {
  fromRegionId: string;
  toRegionId: string;
  units: SimCounts;
}

export async function moveGarrison(
  db: Db,
  kingdomId: string,
  order: MoveOrder,
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [k] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
      kingdomId,
    ]);
    const regions = await tx.query<{ id: string; owner_kingdom_id: string | null }>(
      'select id, owner_kingdom_id from regions where id = any($1::uuid[]) and season_id = $2',
      [[order.fromRegionId, order.toRegionId], k?.season_id],
    );
    const from = regions.find((r) => r.id === order.fromRegionId);
    const to = regions.find((r) => r.id === order.toRegionId);
    if (order.fromRegionId !== order.toRegionId && (!from || !to))
      throw new ApiError(404, 'region_not_found');
    const [a, b] = [order.fromRegionId, order.toRegionId].sort() as [string, string];
    const [road] = await tx.query('select 1 from region_adjacency where region_a = $1 and region_b = $2', [
      a,
      b,
    ]);
    const have = await tx.query<{ unit_type: SimUnit; count: number }>(
      'select unit_type, count from garrisons where region_id = $1 for update',
      [order.fromRegionId],
    );
    const [flight] = await tx.query<{ n: number }>(
      `select count(*)::int as n from garrison_moves where kingdom_id = $1 and status = 'moving'`,
      [kingdomId],
    );
    const units: SimCounts = Object.fromEntries(Object.entries(order.units).filter(([, n]) => (n ?? 0) > 0));
    const refusal = planGarrisonMove({
      fromOwned: from?.owner_kingdom_id === kingdomId,
      toOwned: to?.owner_kingdom_id === kingdomId,
      sameRegion: order.fromRegionId === order.toRegionId,
      adjacent: Boolean(road),
      units,
      available: Object.fromEntries(have.map((g) => [g.unit_type, g.count])),
      inFlight: flight?.n ?? 0,
    });
    if (refusal) throw new ApiError(refusal === 'not_your_region' ? 403 : 409, refusal);
    for (const [u, n] of Object.entries(units)) {
      await tx.query(
        'update garrisons set count = count - $3, updated_at = $4 where region_id = $1 and unit_type = $2',
        [order.fromRegionId, u, n, iso(now)],
      );
    }
    const arrives = now + realMs(await kingdomClock(tx, kingdomId), GARRISON_MOVE_MINUTES * 60_000);
    const [mv] = await tx.query<{ id: string }>(
      `insert into garrison_moves (season_id, kingdom_id, from_region_id, to_region_id, units, departs_at, arrives_at)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        k?.season_id,
        kingdomId,
        order.fromRegionId,
        order.toRegionId,
        JSON.stringify(units),
        iso(now),
        iso(arrives),
      ],
    );
    const [ev] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5) returning id`,
      [
        k?.season_id,
        GARRISON_ARRIVE_EVENT,
        JSON.stringify({ kingdomId, moveId: mv?.id }),
        iso(arrives),
        `move:${mv?.id}`,
      ],
    );
    await tx.query('update garrison_moves set scheduled_event_id = $2 where id = $1', [mv?.id, ev?.id]);
  });
}

/** Worker handler: troops reached the road's end. Idempotent. A lost destination sends them home; both lost = gone. */
export async function completeGarrisonMove(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const moveId = typeof payload.moveId === 'string' ? payload.moveId : null;
  if (!moveId) throw new Error('garrison_arrive: payload has no moveId');
  const [m] = await tx.query<{
    kingdom_id: string;
    from_region_id: string;
    to_region_id: string;
    units: SimCounts;
  }>(`select * from garrison_moves where id = $1 and status = 'moving' for update`, [moveId]);
  if (!m) return;
  const owners = await tx.query<{ id: string; owner_kingdom_id: string | null }>(
    'select id, owner_kingdom_id from regions where id = any($1::uuid[])',
    [[m.to_region_id, m.from_region_id]],
  );
  const mine = (id: string) => owners.find((r) => r.id === id)?.owner_kingdom_id === m.kingdom_id;
  const landed = mine(m.to_region_id) ? m.to_region_id : mine(m.from_region_id) ? m.from_region_id : null;
  if (landed) await addToGarrison(tx, landed, m.units, firesAt);
  await tx.query(`update garrison_moves set status = 'done' where id = $1`, [moveId]);
  await recomputeEconomy(tx, m.kingdom_id, firesAt);
  const player = await playerOf(tx, m.kingdom_id);
  if (player && landed) {
    await enqueuePush(tx, player, {
      title: 'العساكر وصلت',
      body: `وصلوا ${await regionName(tx, landed)}`,
      url: '/',
    });
  }
}

// ----------------------------------------------------------------------------------------------
// Starvation
// ----------------------------------------------------------------------------------------------

/** Worker handler: food is at 0, so every garrison stack loses a share (GDD §7). Idempotent via the stock check. */
export async function completeStarvation(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = typeof payload.kingdomId === 'string' ? payload.kingdomId : null;
  if (!kingdomId) throw new Error('starvation: payload has no kingdomId');
  const stock = await lockStock(tx, kingdomId);
  if (currentAmount(stock.food, firesAt) > 0.5) return;
  const rows = await tx.query<{ region_id: string; unit_type: string; count: number }>(
    `select g.region_id, g.unit_type, g.count from garrisons g join regions r on r.id = g.region_id
     where r.owner_kingdom_id = $1 and g.count > 0 for update of g`,
    [kingdomId],
  );
  let lost = 0;
  for (const g of rows) {
    const n = starvationLoss(g.count);
    lost += n;
    await tx.query(
      'update garrisons set count = count - $3, updated_at = $4 where region_id = $1 and unit_type = $2',
      [g.region_id, g.unit_type, n, iso(firesAt)],
    );
  }
  await tx.query('update kingdoms set last_starved_at = $2 where id = $1', [kingdomId, iso(firesAt)]);
  await recomputeEconomy(tx, kingdomId, firesAt);
  const player = await playerOf(tx, kingdomId);
  if (player && lost > 0) {
    await enqueuePush(tx, player, {
      title: 'الأكل خلص',
      body: `${lost} جندي هربوا من الجوع. ابني مزارع أو قلّل الجيش`,
      url: '/',
    });
  }
}

// ----------------------------------------------------------------------------------------------
// Unpaid wages
// ----------------------------------------------------------------------------------------------

/** Worker handler: gold is 0 and wages are unpaid, so garrisons and armies lose a share (GDD §7). Idempotent via the stock check. */
export async function completeDesertion(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = typeof payload.kingdomId === 'string' ? payload.kingdomId : null;
  if (!kingdomId) throw new Error('desertion: payload has no kingdomId');
  const stock = await lockStock(tx, kingdomId);
  if (currentAmount(stock.gold, firesAt) > 0.5 || stock.gold.ratePerHour >= 0) return;
  const garrisons = await tx.query<{ region_id: string; unit_type: string; count: number }>(
    `select g.region_id, g.unit_type, g.count from garrisons g join regions r on r.id = g.region_id
     where r.owner_kingdom_id = $1 and g.count > 0 for update of g`,
    [kingdomId],
  );
  const SIX_HOURS = realHoursMs(await kingdomClock(tx, kingdomId), 6);
  let lost = 0;
  for (const g of garrisons) {
    const n = desertionLoss(g.count);
    lost += n;
    await tx.query(
      'update garrisons set count = count - $3, updated_at = $4 where region_id = $1 and unit_type = $2',
      [g.region_id, g.unit_type, n, iso(firesAt)],
    );
  }
  const army = await tx.query<{ army_id: string; unit_type: string; count: number }>(
    `select u.army_id, u.unit_type, u.count from army_units u join armies a on a.id = u.army_id
     where a.kingdom_id = $1 and a.status in ('marching', 'returning') and u.count > 0 for update of u`,
    [kingdomId],
  );
  for (const u of army) {
    const n = desertionLoss(u.count);
    lost += n;
    await tx.query('update army_units set count = count - $3 where army_id = $1 and unit_type = $2', [
      u.army_id,
      u.unit_type,
      n,
    ]);
  }
  await tx.query('update kingdoms set last_deserted_at = $2 where id = $1', [kingdomId, iso(firesAt)]);
  await recomputeEconomy(tx, kingdomId, firesAt);
  if (lost <= 0) return;
  const [open] = await tx.query<{ n: number }>(
    `select count(*)::int as n from inbox_items where kingdom_id = $1 and kind = 'wages'
     and data->>'stage' = 'desertion' and seen_at is null`,
    [kingdomId],
  );
  const first = !open?.n;
  await addInbox(
    tx,
    kingdomId,
    'wages',
    `desert:${Math.floor(firesAt / SIX_HOURS)}`,
    { stage: 'desertion', lost },
    firesAt,
  );
  const player = await playerOf(tx, kingdomId);
  if (player && first)
    await enqueuePush(tx, player, {
      title: 'الدهب خلص',
      body: `${lost} جندي هربوا عشان المرتبات. اكسب دهب أو قلّل الجيش`,
      url: '/',
    });
}

/** Worker handler: gold is projected to run out soon, so tell the player (once per 6 hours). */
export async function completeGoldWarning(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = typeof payload.kingdomId === 'string' ? payload.kingdomId : null;
  if (!kingdomId) throw new Error('gold_low: payload has no kingdomId');
  const stock = await lockStock(tx, kingdomId);
  const clock = await kingdomClock(tx, kingdomId);
  const SIX_HOURS = realHoursMs(clock, 6);
  const out = runsOutAt(stock.gold, firesAt);
  // Not running out, still far off, or already gone (the desertion card covers that).
  if (out === null || out <= firesAt || out - firesAt > realHoursMs(clock, GOLD_WARNING_HOURS + 0.5)) return;
  const ref = `low:${Math.floor(firesAt / SIX_HOURS)}`;
  const [seen] = await tx.query<{ n: number }>(
    `select count(*)::int as n from inbox_items where kingdom_id = $1 and kind = 'wages' and ref = $2`,
    [kingdomId, ref],
  );
  if (seen?.n) return;
  await addInbox(tx, kingdomId, 'wages', ref, { stage: 'low' }, firesAt);
  const player = await playerOf(tx, kingdomId);
  if (player)
    await enqueuePush(tx, player, {
      title: 'الدهب هيخلص',
      body: 'المرتبات هتقف. اكسب دهب أو قلّل الجيش قبل ما العساكر يهربوا',
      url: '/',
    });
}
