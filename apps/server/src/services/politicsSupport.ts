import {
  RESOURCE_IDS,
  settle,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
  type ResourceState,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';

export interface PoliticalInput {
  userId: string;
  kingdomId: string;
  now: number;
}

export const iso = (at: number) => new Date(at).toISOString();

export async function politicsMember(db: Queryable, input: PoliticalInput): Promise<string> {
  const [kingdom] = await db.query<{ season_id: string }>(
    'select season_id from kingdoms where id = $1 and player_id = $2 and capital_region_id is not null',
    [input.kingdomId, input.userId],
  );
  if (!kingdom) throw new ApiError(404, 'not_found');
  return kingdom.season_id;
}

export async function politicalRival(db: Queryable, seasonId: string, kingdomId: string, rivalId: string) {
  if (kingdomId === rivalId) throw new ApiError(409, 'same_kingdom');
  const [rival] = await db.query(
    'select 1 from kingdoms where season_id = $1 and id = $2 and capital_region_id is not null',
    [seasonId, rivalId],
  );
  if (!rival) throw new ApiError(404, 'not_found');
}

export async function politicalCommand<T>(
  db: Db,
  input: PoliticalInput,
  rivalId: string | null,
  run: (tx: Queryable, mine: KingdomRow, rival: KingdomRow | undefined) => Promise<T>,
): Promise<T> {
  const seasonId = await politicsMember(db, input);
  if (rivalId) await politicalRival(db, seasonId, input.kingdomId, rivalId);
  const ids = rivalId ? [input.kingdomId, rivalId].sort() : [input.kingdomId];
  for (const id of ids) await processDueEvents(db, input.now, { kingdomId: id });
  return db.transaction(async (tx) => {
    const locked = new Map<string, KingdomRow>();
    for (const id of ids) {
      const kingdom = await lockKingdom(tx, id);
      if (!kingdom || kingdom.season_id !== seasonId) throw new ApiError(404, 'not_found');
      locked.set(id, kingdom);
    }
    const mine = locked.get(input.kingdomId);
    if (!mine || mine.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (mine.season_status === 'ended' || mine.ends_at.getTime() <= input.now)
      throw new ApiError(409, 'season_closed');
    if (mine.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');
    return run(tx, mine, rivalId ? locked.get(rivalId) : undefined);
  });
}

export function settledStock(kingdom: KingdomRow, at: number) {
  const updatedAt = Math.max(kingdom.resources_updated_at.getTime(), at);
  const resources = { ...resourcesFromRow(kingdom) };
  const amounts = {} as Record<ResourceId, number>;
  for (const resource of RESOURCE_IDS) {
    resources[resource] = settle(resources[resource], updatedAt);
    amounts[resource] = resources[resource].amount;
  }
  return { resources, amounts, updatedAt };
}

export function requireStock(have: ResourceAmounts, cost: ResourceCost) {
  const missing = resourceRefusal(have, cost);
  if (missing) throw missing;
}

export async function changeStock(
  tx: Queryable,
  kingdom: KingdomRow,
  stock: ReturnType<typeof settledStock>,
  delta: ResourceCost,
) {
  const resources: Record<ResourceId, ResourceState> = { ...stock.resources };
  for (const resource of RESOURCE_IDS) {
    resources[resource] = {
      ...resources[resource],
      amount: stock.amounts[resource] + (delta[resource] ?? 0),
    };
  }
  await writeResources(tx, kingdom.id, resources, stock.updatedAt);
}

export async function politicsLine(tx: Queryable, seasonId: string, at: number, body: string) {
  await tx.query('insert into politics_journal_lines (season_id, happened_at, body) values ($1, $2, $3)', [
    seasonId,
    iso(at),
    body,
  ]);
}

export async function politicalNotice(tx: Queryable, playerId: string, title: string, body: string) {
  await enqueuePush(tx, playerId, { title, body, url: '/' });
}

export async function schedulePoliticalEvent(
  tx: Queryable,
  seasonId: string,
  type: string,
  payload: Record<string, string>,
  at: number,
  key: string,
) {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
    [seasonId, type, JSON.stringify(payload), iso(at), key],
  );
}
