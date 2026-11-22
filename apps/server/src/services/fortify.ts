import {
  FORTS,
  FORT_MIN_CASTLE_LEVEL,
  planFortEdit,
  rectCells,
  RESOURCE_IDS,
  settle,
  type FortCommand,
  type FortKind,
  type FortPiece,
  type ResourceCost,
  type ResourceId,
  type ResourceState,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { loadLayout, recomputeExposure } from './city.ts';
import { refreshEconomy } from './army.ts';
import { settlePeople } from './popularity.ts';
import { processDueEvents } from './events.ts';
import { resourcesFromRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export interface FortView {
  pieces: { kind: FortKind; col: number; row: number; hp: number; repairUntil: number | null }[];
  /** The batch being built now (at most one). */
  order: { id: string; place: FortPiece[]; startedAt: number; completesAt: number } | null;
}

export async function getFortView(db: Queryable, kingdomId: string): Promise<FortView> {
  const pieces = await db.query<{
    kind: FortKind;
    col: number;
    row: number;
    hp: number;
    repair_until: Date | null;
  }>('select kind, col, row, hp, repair_until from fortifications where kingdom_id = $1 order by row, col', [
    kingdomId,
  ]);
  const [order] = await db.query<{ id: string; place: FortPiece[]; started_at: Date; completes_at: Date }>(
    `select id, place, started_at, completes_at from fort_orders where kingdom_id = $1 and status = 'in_progress'`,
    [kingdomId],
  );
  return {
    pieces: pieces.map(({ repair_until, ...piece }) => ({
      ...piece,
      repairUntil: repair_until?.getTime() ?? null,
    })),
    order: order
      ? {
          id: order.id,
          place: order.place,
          startedAt: order.started_at.getTime(),
          completesAt: order.completes_at.getTime(),
        }
      : null,
  };
}

export interface FortInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly edit: FortCommand;
  readonly now: UtcMillis;
}

/** Validates the edit (shared pure fn), demolishes at once, charges and schedules the new pieces. */
export async function startFortify(db: Db, input: FortInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
      throw new ApiError(409, 'season_closed');
    }
    if (kingdom.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');

    const [running] = await tx.query(
      `select 1 from fort_orders where kingdom_id = $1 and status = 'in_progress'`,
      [kingdom.id],
    );
    if (running) throw new ApiError(409, 'fort_busy');

    const [castle] = await tx.query<{ level: number }>(
      `select level from buildings where kingdom_id = $1 and region_id = $2 and type = 'castle'`,
      [kingdom.id, kingdom.capital_region_id],
    );
    const current = await tx.query<FortPiece>(
      'select kind, col, row from fortifications where kingdom_id = $1',
      [kingdom.id],
    );
    const { layout } = await loadLayout(tx, kingdom);
    const blocked = new Set<string>([...layout.roads]);
    for (const r of layout.rects.values()) for (const k of rectCells(r)) blocked.add(k);
    const plan = planFortEdit({
      current,
      edit: { remove: input.edit.remove, place: input.edit.place as FortPiece[] },
      castleLevel: castle?.level ?? 0,
      blocked,
    });
    if (!plan.ok)
      throw new ApiError(
        409,
        plan.error,
        plan.error === 'fort_castle_level'
          ? { need: { castle: FORT_MIN_CASTLE_LEVEL }, have: { castle: castle?.level ?? 0 } }
          : undefined,
      );

    const settled = {} as Record<ResourceId, ResourceState>;
    const have = {} as Record<ResourceId, number>;
    for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
      settled[r] = settle(state, input.now);
      have[r] = settled[r].amount;
    }
    const missing = resourceRefusal(have, plan.cost);
    if (missing) throw missing;
    for (const r of RESOURCE_IDS) {
      settled[r] = { ...settled[r], amount: have[r] - ((plan.cost as ResourceCost)[r] ?? 0) };
    }
    await writeResources(
      tx,
      kingdom.id,
      settled,
      Math.max(kingdom.resources_updated_at.getTime(), input.now),
    );

    for (const c of input.edit.remove) {
      await tx.query('delete from fortifications where kingdom_id = $1 and col = $2 and row = $3', [
        kingdom.id,
        c.col,
        c.row,
      ]);
    }
    if (input.edit.remove.length > 0) {
      // Pulling a wall down can open the yard: who is inside, and so the output, changes at once.
      await settlePeople(tx, kingdom, input.now);
      await recomputeExposure(tx, kingdom);
      const fresh = await lockKingdom(tx, kingdom.id);
      if (fresh) await refreshEconomy(tx, fresh, input.now);
    }
    if (input.edit.place.length === 0) return;

    const completesAt = input.now + plan.seconds * 1000;
    const [order] = await tx.query<{ id: string }>(
      `insert into fort_orders (kingdom_id, place, cost_paid, started_at, completes_at)
       values ($1, $2::jsonb, $3::jsonb, $4, $5) returning id`,
      [
        kingdom.id,
        JSON.stringify(input.edit.place),
        JSON.stringify(plan.cost),
        iso(input.now),
        iso(completesAt),
      ],
    );
    if (!order) throw new Error('fort order insert returned nothing');
    const [event] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'fort_complete', $2::jsonb, $3, $4) returning id`,
      [
        kingdom.season_id,
        JSON.stringify({ kingdomId: kingdom.id, orderId: order.id }),
        iso(completesAt),
        `fort_complete:${order.id}`,
      ],
    );
    await tx.query('update fort_orders set scheduled_event_id = $2 where id = $1', [order.id, event?.id]);
  });
}

/** Cancels the running batch and refunds what was paid. Demolitions already done stay done. */
export async function cancelFortOrder(
  db: Db,
  input: { userId: string; kingdomId: string; now: UtcMillis },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    const [order] = await tx.query<{
      id: string;
      cost_paid: ResourceCost;
      scheduled_event_id: string | null;
    }>(
      `select id, cost_paid, scheduled_event_id from fort_orders where kingdom_id = $1 and status = 'in_progress'`,
      [kingdom.id],
    );
    if (!order) throw new ApiError(404, 'not_found');

    const settled = {} as Record<ResourceId, ResourceState>;
    for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
      const s = settle(state, input.now);
      settled[r] = { ...s, amount: s.amount + (order.cost_paid[r] ?? 0) };
    }
    await writeResources(
      tx,
      kingdom.id,
      settled,
      Math.max(kingdom.resources_updated_at.getTime(), input.now),
    );
    await tx.query(`update fort_orders set status = 'cancelled' where id = $1`, [order.id]);
    if (order.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [order.scheduled_event_id],
      );
    }
  });
}

/** Event handler: the batch finished, so its pieces appear. Idempotent (only acts on a running order). */
export async function fortComplete(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = String(payload['kingdomId']);
  const orderId = String(payload['orderId']);
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!kingdom) return;
  const [order] = await tx.query<{ place: FortPiece[] }>(
    `select place from fort_orders where id = $1 and kingdom_id = $2 and status = 'in_progress'`,
    [orderId, kingdomId],
  );
  if (!order) return;
  for (const p of order.place) {
    await tx.query(
      `insert into fortifications (kingdom_id, col, row, kind, hp, built_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (kingdom_id, col, row) do update set kind = excluded.kind, hp = excluded.hp, built_at = excluded.built_at`,
      [kingdomId, p.col, p.row, p.kind, FORTS[p.kind].hp, iso(firesAt)],
    );
  }
  await tx.query(`update fort_orders set status = 'done' where id = $1`, [orderId]);
  // A closed wall changes who is inside (and what a raid can reach), so it changes the output too.
  await settlePeople(tx, kingdom, firesAt);
  await recomputeExposure(tx, kingdom);
  await refreshEconomy(tx, kingdom, firesAt);
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `خلصت التحصينات في ${kingdom.name} (${order.place.length} قطعة)`,
    url: '/',
  });
}
