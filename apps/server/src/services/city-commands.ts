import {
  applyReward,
  planDemolish,
  planMove,
  planRoadEdit,
  RESOURCE_IDS,
  settle,
  type ResourceCost,
  type ResourceId,
  type ResourceState,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { refreshEconomy } from './army.ts';
import { lockKingdom, writeResources } from './build.ts';
import { loadLayout, recomputeExposure } from './city.ts';
import { processDueEvents } from './events.ts';
import { resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { settlePeople } from './popularity.ts';

/** Locks the kingdom and checks it is the player's and the season is running. */
async function openKingdom(tx: Queryable, userId: string, kingdomId: string, now: UtcMillis) {
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!kingdom || kingdom.player_id !== userId) throw new ApiError(404, 'not_found');
  if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= now) {
    throw new ApiError(409, 'season_closed');
  }
  if (kingdom.starts_at.getTime() > now) throw new ApiError(409, 'season_not_started');
  if (!kingdom.capital_region_id) throw new ApiError(404, 'not_found');
  return kingdom;
}

async function charge(tx: Queryable, kingdom: KingdomRow, cost: ResourceCost, now: UtcMillis) {
  const settled = {} as Record<ResourceId, ResourceState>;
  const have = {} as Record<ResourceId, number>;
  for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
    settled[r] = settle(state, now);
    have[r] = settled[r].amount;
  }
  const missing = resourceRefusal(have, cost);
  if (missing) throw missing;
  for (const r of RESOURCE_IDS) settled[r] = { ...settled[r], amount: have[r] - (cost[r] ?? 0) };
  await writeResources(tx, kingdom.id, settled, Math.max(kingdom.resources_updated_at.getTime(), now));
}

export interface MoveInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly type: string;
  readonly col: number;
  readonly row: number;
  readonly now: UtcMillis;
}

/** Moves a finished capital building. Same ground rules as building; instant; a small cost. */
export async function moveBuilding(db: Db, input: MoveInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await openKingdom(tx, input.userId, input.kingdomId, input.now);
    const { layout, busy } = await loadLayout(tx, kingdom);
    const [hurt] = await tx.query<{ repair_until: Date | null }>(
      'select repair_until from buildings where kingdom_id = $1 and region_id = $2 and type = $3',
      [kingdom.id, kingdom.capital_region_id, input.type],
    );
    const repairing = !!hurt?.repair_until && hurt.repair_until.getTime() > input.now;
    const plan = planMove({
      type: input.type,
      to: { col: input.col, row: input.row },
      layout,
      busyTypes: repairing ? new Set([...busy, input.type]) : busy,
    });
    if (!plan.ok) throw new ApiError(409, plan.error);
    await settlePeople(tx, kingdom, input.now);
    await charge(tx, kingdom, plan.cost, input.now);
    await tx.query(
      'update buildings set col = $4, row = $5, updated_at = $6 where kingdom_id = $1 and region_id = $2 and type = $3',
      [
        kingdom.id,
        kingdom.capital_region_id,
        input.type,
        input.col,
        input.row,
        new Date(input.now).toISOString(),
      ],
    );
    await recomputeExposure(tx, kingdom);
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
  });
}

/** Removes a capital building and returns its salvage in the same transaction. */
export async function demolishBuilding(db: Db, input: Omit<MoveInput, 'col' | 'row'>): Promise<void> {
  const { kingdomId, userId, type, now } = input;
  await processDueEvents(db, now, { kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await openKingdom(tx, userId, kingdomId, now);
    const { buildings, busy } = await loadLayout(tx, kingdom);
    const [work] = await tx.query<{ busy: boolean }>(
      `select exists(select 1 from training_queue where kingdom_id = $1 and building_type = $2
          and status in ('queued', 'in_progress'))
        or exists(select 1 from buildings where kingdom_id = $1 and type = $2 and region_id = $3
          and repair_until > $4) as busy`,
      [kingdomId, type, kingdom.capital_region_id, new Date(now).toISOString()],
    );
    if (work?.busy) busy.add(type);
    const plan = planDemolish({ type, buildings, busyTypes: busy });
    if (!plan.ok) throw new ApiError(409, plan.error);

    await settlePeople(tx, kingdom, now);
    await tx.query('delete from buildings where kingdom_id = $1 and region_id = $2 and type = $3', [
      kingdomId,
      kingdom.capital_region_id,
      type,
    ]);
    await recomputeExposure(tx, kingdom);
    const fresh = await openKingdom(tx, userId, kingdomId, now);
    const economy = await refreshEconomy(tx, fresh, now);
    const refunded = applyReward(economy, plan.refund, now);
    await writeResources(tx, kingdomId, refunded, refunded.food.updatedAt);
  });
}

export interface RoadInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly add: readonly { col: number; row: number }[];
  readonly remove: readonly { col: number; row: number }[];
  readonly now: UtcMillis;
}

/** Draws and clears road tiles. Instant; stone per new tile. */
export async function editRoads(db: Db, input: RoadInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await openKingdom(tx, input.userId, input.kingdomId, input.now);
    const { layout } = await loadLayout(tx, kingdom);
    const current = [...layout.roads].map((k) => {
      const [col, row] = k.split(',').map(Number) as [number, number];
      return { col, row };
    });
    const plan = planRoadEdit({ layout, current, add: input.add, remove: input.remove });
    if (!plan.ok) throw new ApiError(409, plan.error);
    await charge(tx, kingdom, plan.cost, input.now);
    for (const c of input.remove) {
      await tx.query('delete from roads where kingdom_id = $1 and col = $2 and row = $3', [
        kingdom.id,
        c.col,
        c.row,
      ]);
    }
    for (const c of plan.added) {
      await tx.query('insert into roads (kingdom_id, col, row) values ($1, $2, $3) on conflict do nothing', [
        kingdom.id,
        c.col,
        c.row,
      ]);
    }
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
  });
}
