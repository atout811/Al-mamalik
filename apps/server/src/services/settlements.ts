import {
  banditLoot,
  recruitHeadroom,
  RESOURCE_IDS,
  SETTLE,
  settle,
  settlementCrews,
  settlementPlan,
  unitTotal,
  type BanditLootEffect,
  type ResourceCost,
  type ResourceAmounts,
  type ResourceId,
  type SettleCommand,
  type SettlementClaim,
  type TerrainId,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { refreshEconomy } from './army.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { settlePeople } from './popularity.ts';
import { enqueuePush } from './push.ts';
import { checkReserveAttack } from './seasons.ts';

const iso = (at: number) => new Date(at).toISOString();

interface SettlementRow {
  id: string;
  kingdom_id: string;
  region_id: string;
  origin_region_id: string;
  status: SettlementClaim['status'];
  departs_at: Date;
  arrives_at: Date;
  done_at: Date;
}

export async function settlementClaims(
  db: Queryable,
  seasonId: string,
  kingdomId?: string,
): Promise<SettlementClaim[]> {
  const rows = await db.query<SettlementRow>(
    `select id, kingdom_id, region_id, origin_region_id, status, departs_at, arrives_at, done_at
     from settlements where season_id = $1 and ($2::uuid is null or kingdom_id = $2)
     and status in ('walking', 'building') order by arrives_at, id`,
    [seasonId, kingdomId ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    kingdomId: r.kingdom_id,
    regionId: r.region_id,
    originRegionId: r.origin_region_id,
    status: r.status,
    departsAt: r.departs_at.getTime(),
    arrivesAt: r.arrives_at.getTime(),
    doneAt: r.done_at.getTime(),
  }));
}

interface TargetRow {
  id: string;
  name: string;
  terrain: TerrainId;
  has_iron: boolean;
  owner_kingdom_id: string | null;
  neutral_garrison: Record<string, number>;
}

async function lockTarget(tx: Queryable, seasonId: string, id: string) {
  const [target] = await tx.query<TargetRow>(
    `select id, name, terrain, has_iron, owner_kingdom_id, neutral_garrison from regions
     where id = $1 and season_id = $2 for update`,
    [id, seasonId],
  );
  return target;
}

async function schedule(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  settlementId: string,
  type: 'settle_arrive' | 'settle_done',
  at: number,
  intercepted = false,
) {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
    [
      seasonId,
      type,
      JSON.stringify({ kingdomId, settlementId }),
      iso(at),
      `${type}:${settlementId}${intercepted ? ':intercepted' : ''}`,
    ],
  );
}

export async function startSettlement(db: Db, input: SettleCommand & { userId: string; now: number }) {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || input.now >= kingdom.ends_at.getTime())
      throw new ApiError(409, 'season_closed');
    if (input.now < kingdom.starts_at.getTime()) throw new ApiError(409, 'season_not_started');
    const target = await lockTarget(tx, kingdom.season_id, input.targetRegionId);
    if (!target) throw new ApiError(404, 'not_found');
    const [sent] = await tx.query(
      `select 1 from settlements where kingdom_id = $1 and region_id = $2
       and status in ('walking', 'building', 'intercepted')`,
      [kingdom.id, target.id],
    );
    if (sent) throw new ApiError(409, 'settle_already_sent');
    const owned = await tx.query<{ id: string }>('select id from regions where owner_kingdom_id = $1', [
      kingdom.id,
    ]);
    const edges = await tx.query<{ a: string; b: string; crossesRiver: boolean }>(
      `select region_a as a, region_b as b, crosses_river as "crossesRiver" from region_adjacency
       where season_id = $1 and (region_a = $2 or region_b = $2)`,
      [kingdom.season_id, target.id],
    );
    const { state, inputs } = await settlePeople(tx, kingdom, input.now);
    const availablePeople = recruitHeadroom(state.population, inputs.military);
    const resources = resourcesFromRow(kingdom);
    const stock = Object.fromEntries(
      RESOURCE_IDS.map((r) => [r, settle(resources[r], input.now).amount]),
    ) as ResourceAmounts;
    const plan = settlementPlan({
      target: {
        ...target,
        ownerKingdomId: target.owner_kingdom_id,
        banditTroops: unitTotal(cleanUnits(target.neutral_garrison)),
      },
      ownedRegionIds: owned.map((r) => r.id),
      edges,
      stock,
      availablePeople,
      now: input.now,
    });
    if (plan.error === 'not_enough_resources')
      throw resourceRefusal(stock, plan.cost) ?? new ApiError(409, plan.error);
    if (plan.error === 'not_enough_population')
      throw new ApiError(409, plan.error, { need: SETTLE.people, have: availablePeople });
    if (plan.error) throw new ApiError(409, plan.error);
    if (!plan.originRegionId || plan.arrivesAt === null || plan.doneAt === null)
      throw new Error('Missing settlement route');
    if (plan.doneAt >= kingdom.ends_at.getTime()) throw new ApiError(409, 'season_closed');
    await checkReserveAttack(tx, kingdom.season_id, kingdom.starts_at.getTime(), target.id, input.now);
    const [order] = await tx.query<{ id: string }>(
      `insert into settlements (season_id, kingdom_id, region_id, origin_region_id, status, departs_at, arrives_at, done_at, cost)
       values ($1, $2, $3, $4, 'walking', $5, $6, $7, $8::jsonb) returning id`,
      [
        kingdom.season_id,
        kingdom.id,
        target.id,
        plan.originRegionId,
        iso(input.now),
        iso(plan.arrivesAt),
        iso(plan.doneAt),
        JSON.stringify(plan.cost),
      ],
    );
    if (!order) throw new Error('Settlement insert returned no id');
    await moveStock(tx, kingdom, input.now, plan.cost, -1);
    await movePeople(tx, kingdom.id, -SETTLE.people, input.now);
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
    await schedule(tx, kingdom.season_id, kingdom.id, order.id, 'settle_arrive', plan.arrivesAt);
    const neighbors = await tx.query<{ player_id: string }>(
      `select distinct k.player_id from region_adjacency e
       join regions r on r.id = case when e.region_a = $2 then e.region_b else e.region_a end
       join kingdoms k on k.id = r.owner_kingdom_id
       where e.season_id = $1 and (e.region_a = $2 or e.region_b = $2) and k.id <> $3`,
      [kingdom.season_id, target.id, kingdom.id],
    );
    for (const neighbor of neighbors)
      await enqueuePush(tx, neighbor.player_id, {
        title: 'مستوطنين على الحدود',
        body: `${kingdom.name} بيستوطن جنب حدودك`,
        url: '/',
      });
  });
}

async function moveStock(
  tx: Queryable,
  kingdom: KingdomRow,
  at: number,
  cost: ResourceCost,
  share: number,
  capped = false,
) {
  const stock = { ...resourcesFromRow(kingdom) };
  const taken: Partial<Record<ResourceId, number>> = {};
  const overflow: Partial<Record<ResourceId, number>> = {};
  for (const r of RESOURCE_IDS) {
    const current = settle(stock[r], at);
    const incoming = (cost[r] ?? 0) * share;
    const moved = capped ? Math.min(incoming, Math.max(0, current.cap - current.amount)) : incoming;
    if (moved) taken[r] = moved;
    if (incoming > moved) overflow[r] = incoming - moved;
    stock[r] = { ...current, amount: current.amount + moved };
  }
  await writeResources(tx, kingdom.id, stock, Math.max(kingdom.resources_updated_at.getTime(), at));
  return { taken, overflow };
}

async function movePeople(tx: Queryable, kingdomId: string, people: number, at: number) {
  await tx.query(
    `update kingdoms set population = population + $2,
       popularity_updated_at = greatest(popularity_updated_at, $3::timestamptz) where id = $1`,
    [kingdomId, people, iso(at)],
  );
}

async function blocked(tx: Queryable, target: TargetRow, at: number) {
  if (target.owner_kingdom_id || unitTotal(cleanUnits(target.neutral_garrison))) return true;
  const [occupied] = await tx.query(
    `select 1 from armies where region_id = $1 and status = 'stationed'
     union all select 1 from battles where region_id = $1 and status = 'running' and started_at <= $2`,
    [target.id, iso(at)],
  );
  return !!occupied;
}

async function resolveSettlement(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: number,
  arriving: boolean,
) {
  const id = String(payload['settlementId']);
  const kingdom = await lockKingdom(tx, String(payload['kingdomId']));
  if (!kingdom) return;
  const [order] = await tx.query<{ region_id: string; status: string; cost: ResourceCost; done_at: Date }>(
    'select region_id, status, cost, done_at from settlements where id = $1 and kingdom_id = $2',
    [id, kingdom.id],
  );
  if (!order || (order.status !== 'intercepted' && order.status !== (arriving ? 'walking' : 'building')))
    return;
  const target = await lockTarget(tx, kingdom.season_id, order.region_id);
  if (!target) return;
  // An army may have marked the party while we waited for the region lock.
  const [current] = await tx.query<{ status: string }>('select status from settlements where id = $1', [id]);
  if (
    !current ||
    (current.status !== 'intercepted' && current.status !== (arriving ? 'walking' : 'building'))
  )
    return;
  const [claimant] = arriving
    ? await tx.query(`select 1 from settlements where region_id = $1 and status = 'building' and id <> $2`, [
        target.id,
        id,
      ])
    : [];
  if (current.status === 'intercepted' || claimant || (await blocked(tx, target, at))) {
    await settlePeople(tx, kingdom, at);
    await tx.query(`update settlements set status = 'failed' where id = $1`, [id]);
    await movePeople(tx, kingdom.id, SETTLE.people, at);
    await moveStock(tx, kingdom, at, order.cost, SETTLE.refundOnFailShare);
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, at);
    await enqueuePush(tx, kingdom.player_id, {
      title: 'المستوطنين رجعوا',
      body: `المستوطنين رجعوا من ${target.name} ورجعلك نص الموارد`,
      url: '/',
    });
    return;
  }
  if (arriving) {
    await tx.query(`update settlements set status = 'building' where id = $1`, [id]);
    await schedule(tx, kingdom.season_id, kingdom.id, id, 'settle_done', order.done_at.getTime());
    return;
  }
  await settlePeople(tx, kingdom, at);
  await tx.query('update regions set owner_kingdom_id = $2 where id = $1', [target.id, kingdom.id]);
  await movePeople(tx, kingdom.id, SETTLE.people, at);
  for (const crew of settlementCrews({ ...target, hasIron: target.has_iron }))
    await tx.query(
      `insert into site_staffing (region_id, site_key, kingdom_id, workers, tools, updated_at)
       values ($1, $2, $3, $4, false, $5)`,
      [target.id, crew.key, kingdom.id, crew.workers, iso(at)],
    );
  await tx.query(`update settlements set status = 'done' where id = $1`, [id]);
  const fresh = await lockKingdom(tx, kingdom.id);
  if (fresh) await refreshEconomy(tx, fresh, at);
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `حدودك كبرت: ${target.name}`,
    url: '/',
  });
}

export const settleArrive = (tx: Queryable, payload: Record<string, unknown>, at: number) =>
  resolveSettlement(tx, payload, at, true);
export const settleDone = (tx: Queryable, payload: Record<string, unknown>, at: number) =>
  resolveSettlement(tx, payload, at, false);

/** Called while holding the neutral region lock. Refunds run as their own events to avoid cross-kingdom locks. */
export async function interceptSettlements(
  tx: Queryable,
  attacker: KingdomRow,
  regionId: string,
  at: number,
) {
  const intercepted = await tx.query<{ id: string; kingdom_id: string }>(
    `update settlements set status = 'intercepted' where region_id = $1 and kingdom_id <> $2
     and status in ('walking', 'building') and departs_at <= $3 and done_at > $3 returning id, kingdom_id`,
    [regionId, attacker.id, iso(at)],
  );
  for (const row of intercepted)
    await schedule(tx, attacker.season_id, row.kingdom_id, row.id, 'settle_done', at, true);
}

export async function awardBanditLoot(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  at: number,
): Promise<BanditLootEffect> {
  const [land] = await tx.query<{ terrain: TerrainId; x: number; y: number; hasIron: boolean }>(
    'select terrain, has_iron as "hasIron", map_x as x, map_y as y from regions where id = $1',
    [regionId],
  );
  const kingdom = await lockKingdom(tx, kingdomId);
  const payment =
    land && kingdom
      ? await moveStock(tx, kingdom, at, banditLoot(land), 1, true)
      : { taken: {}, overflow: {} };
  return { goal: 'bandit_loot', ...payment };
}
