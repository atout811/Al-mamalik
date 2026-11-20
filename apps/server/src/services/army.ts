import {
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  BUILDINGS,
  deriveEconomy,
  findRoute,
  isUnitId,
  marchArrival,
  planTraining,
  populationUsed,
  RESOURCE_IDS,
  settle,
  shortfall,
  TRAINING_QUEUE_LENGTH,
  UNITS,
  armyUpkeep,
  unitTotal,
  type BuildingId,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
  type ResourceState,
  type TerrainId,
  type UnitCounts,
  type UnitId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { resolveBattle } from './battle.ts';
import { enqueuePush } from './push.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

function assertSeasonOpen(kingdom: KingdomRow, now: UtcMillis): void {
  if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= now) {
    throw new ApiError(409, 'season_closed');
  }
  if (kingdom.starts_at.getTime() > now) throw new ApiError(409, 'season_not_started');
}

/**
 * Settles resources up to `at`, then recomputes production, caps and population from what the kingdom
 * owns and from its army upkeep (doubled for armies marching or standing outside its own regions).
 * Call after anything that changes buildings, owned regions or where units are.
 */
export async function refreshEconomy(tx: Queryable, kingdom: KingdomRow, at: UtcMillis): Promise<void> {
  const regions = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
    'select id, terrain, has_iron from regions where owner_kingdom_id = $1',
    [kingdom.id],
  );
  const buildings = await tx.query<{ region_id: string; type: string; level: number }>(
    'select region_id, type, level from buildings where kingdom_id = $1',
    [kingdom.id],
  );
  const armies = await tx.query<{ units: Record<string, number>; home: boolean }>(
    `select a.units, coalesce(r.owner_kingdom_id = a.kingdom_id, false) as home
     from armies a left join regions r on r.id = a.region_id and a.status = 'stationed'
     where a.kingdom_id = $1`,
    [kingdom.id],
  );

  const upkeep = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 } as Record<ResourceId, number>;
  for (const a of armies) {
    const bill = armyUpkeep(cleanUnits(a.units), !a.home, ARMY_ABROAD_UPKEEP_MULTIPLIER);
    for (const r of RESOURCE_IDS) upkeep[r] += bill[r];
  }
  const economy = deriveEconomy(
    regions.map((r) => ({ id: r.id, terrain: r.terrain, hasIron: r.has_iron })),
    buildings.map((b) => ({ regionId: b.region_id, type: b.type, level: b.level })),
    upkeep,
  );

  const settled = {} as Record<ResourceId, ResourceState>;
  for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
    settled[r] = settle(state, at);
  }
  await writeResources(
    tx,
    kingdom.id,
    settled,
    Math.max(kingdom.resources_updated_at.getTime(), at),
    economy,
  );
}

/** Adds units to the kingdom's stationed army in a region (creating it if needed). */
export async function addUnits(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  regionId: string,
  add: UnitCounts,
): Promise<void> {
  const [row] = await tx.query<{ id: string; units: Record<string, number> }>(
    `select id, units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed' for update`,
    [kingdomId, regionId],
  );
  if (!row) {
    await tx.query(
      `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
      [seasonId, kingdomId, regionId, JSON.stringify(add)],
    );
    return;
  }
  const merged: Record<string, number> = { ...row.units };
  for (const [id, n] of Object.entries(add)) merged[id] = (merged[id] ?? 0) + (n ?? 0);
  await tx.query('update armies set units = $2::jsonb where id = $1', [row.id, JSON.stringify(merged)]);
}

/** Soldiers trained, marching, stationed or waiting in a training order, as population. */
async function militaryPopulation(tx: Queryable, kingdomId: string): Promise<number> {
  const armies = await tx.query<{ units: Record<string, number> }>(
    'select units from armies where kingdom_id = $1',
    [kingdomId],
  );
  const queued = await tx.query<{ unit_type: string; count: number }>(
    `select unit_type, count from training_queue where kingdom_id = $1 and status in ('queued', 'in_progress')`,
    [kingdomId],
  );
  let total = 0;
  for (const a of armies) total += populationUsed(cleanUnits(a.units));
  for (const q of queued) {
    if (isUnitId(q.unit_type)) total += q.count * UNITS[q.unit_type].populationCost;
  }
  return total;
}

// ----- training -----------------------------------------------------------------------------------

/** Starts the next waiting order of a training building if none is running, then renumbers the rest. */
async function promoteTraining(
  tx: Queryable,
  kingdom: { id: string; season_id: string },
  buildingType: string,
  at: UtcMillis,
): Promise<void> {
  const [running] = await tx.query(
    "select 1 from training_queue where kingdom_id = $1 and building_type = $2 and status = 'in_progress'",
    [kingdom.id, buildingType],
  );
  if (!running) {
    const [next] = await tx.query<{ id: string; duration_seconds: number }>(
      `select id, duration_seconds from training_queue
       where kingdom_id = $1 and building_type = $2 and status = 'queued' order by position limit 1`,
      [kingdom.id, buildingType],
    );
    if (next) {
      const completesAt = at + next.duration_seconds * 1000;
      const [event] = await tx.query<{ id: string }>(
        `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
         values ($1, 'train_complete', $2::jsonb, $3, $4) returning id`,
        [
          kingdom.season_id,
          JSON.stringify({ kingdomId: kingdom.id, queueId: next.id }),
          iso(completesAt),
          `train_complete:${next.id}`,
        ],
      );
      await tx.query(
        `update training_queue set status = 'in_progress', position = null, started_at = $2, completes_at = $3,
           scheduled_event_id = $4 where id = $1`,
        [next.id, iso(at), iso(completesAt), event?.id],
      );
    }
  }
  await tx.query(
    `update training_queue t set position = r.rn
     from (select id, row_number() over (order by position) as rn
           from training_queue where kingdom_id = $1 and building_type = $2 and status = 'queued') r
     where t.id = r.id`,
    [kingdom.id, buildingType],
  );
}

export interface TrainInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly unit: string;
  readonly count: number;
  readonly now: UtcMillis;
}

/** Validates, charges and starts (or queues) a training order. */
export async function startTraining(db: Db, input: TrainInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    assertSeasonOpen(kingdom, input.now);

    const buildingType = isUnitId(input.unit) ? UNITS[input.unit].trainedAt : undefined;
    const [building] = buildingType
      ? await tx.query<{ level: number }>(
          'select level from buildings where kingdom_id = $1 and region_id = $2 and type = $3',
          [kingdom.id, kingdom.capital_region_id, buildingType],
        )
      : [];
    const headroom = kingdom.population_cap - kingdom.population - (await militaryPopulation(tx, kingdom.id));

    const plan = planTraining({
      unit: input.unit,
      count: input.count,
      buildingLevel: building?.level ?? 0,
      populationHeadroom: headroom,
    });
    if (!plan.ok) throw new ApiError(409, plan.error);

    const [{ n } = { n: 0 }] = await tx.query<{ n: number }>(
      `select count(*)::int as n from training_queue
       where kingdom_id = $1 and building_type = $2 and status = 'queued'`,
      [kingdom.id, plan.building],
    );
    if (n >= TRAINING_QUEUE_LENGTH) throw new ApiError(409, 'training_queue_full');

    const settled = {} as Record<ResourceId, ResourceState>;
    const have = {} as Record<ResourceId, number>;
    for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
      settled[r] = settle(state, input.now);
      have[r] = settled[r].amount;
    }
    if (shortfall(have as ResourceAmounts, plan.cost).length > 0)
      throw new ApiError(409, 'not_enough_resources');
    for (const r of RESOURCE_IDS) {
      settled[r] = { ...settled[r], amount: have[r] - ((plan.cost as ResourceCost)[r] ?? 0) };
    }
    await writeResources(
      tx,
      kingdom.id,
      settled,
      Math.max(kingdom.resources_updated_at.getTime(), input.now),
    );

    await tx.query(
      `insert into training_queue (kingdom_id, building_type, unit_type, count, status, position, cost_paid, duration_seconds)
       values ($1, $2, $3, $4, 'queued', $5, $6::jsonb, $7)`,
      [kingdom.id, plan.building, plan.unit, plan.count, n + 1, JSON.stringify(plan.cost), plan.seconds],
    );
    await promoteTraining(tx, kingdom, plan.building, input.now);
  });
}

/** Cancels a running or waiting training order and refunds everything paid. */
export async function cancelTraining(
  db: Db,
  input: { userId: string; kingdomId: string; queueId: string; now: UtcMillis },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    const [entry] = await tx.query<{
      cost_paid: ResourceCost;
      scheduled_event_id: string | null;
      building_type: string;
    }>(
      `select cost_paid, scheduled_event_id, building_type from training_queue
       where id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress')`,
      [input.queueId, input.kingdomId],
    );
    if (!entry) throw new ApiError(404, 'not_found');

    const settled = {} as Record<ResourceId, ResourceState>;
    for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
      const s = settle(state, input.now);
      settled[r] = { ...s, amount: s.amount + (entry.cost_paid[r] ?? 0) };
    }
    await writeResources(
      tx,
      kingdom.id,
      settled,
      Math.max(kingdom.resources_updated_at.getTime(), input.now),
    );
    await tx.query(`update training_queue set status = 'cancelled', position = null where id = $1`, [
      input.queueId,
    ]);
    if (entry.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [entry.scheduled_event_id],
      );
    }
    await promoteTraining(tx, kingdom, entry.building_type, input.now);
  });
}

/** Event handler: a training order finished. Units join the capital garrison; the next order starts. */
export async function trainComplete(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = String(payload['kingdomId']);
  const queueId = String(payload['queueId']);
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!kingdom || !kingdom.capital_region_id) return;
  const [entry] = await tx.query<{ unit_type: string; count: number; building_type: string }>(
    `select unit_type, count, building_type from training_queue
     where id = $1 and kingdom_id = $2 and status = 'in_progress'`,
    [queueId, kingdomId],
  );
  if (!entry) return;

  await tx.query(`update training_queue set status = 'done' where id = $1`, [queueId]);
  await addUnits(tx, kingdom.season_id, kingdomId, kingdom.capital_region_id, {
    [entry.unit_type]: entry.count,
  });
  await refreshEconomy(tx, kingdom, firesAt);
  await promoteTraining(tx, kingdom, entry.building_type, firesAt);

  const unit = isUnitId(entry.unit_type) ? UNITS[entry.unit_type].nameAr : entry.unit_type;
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `خلص تدريب ${entry.count} ${unit} في ${kingdom.name}`,
    url: '/',
  });
}

// ----- marching -----------------------------------------------------------------------------------

export interface MarchInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly fromRegionId: string;
  readonly targetRegionId: string;
  readonly units: Record<string, number>;
  readonly now: UtcMillis;
}

/**
 * Sends part (or all) of the army stationed in `fromRegionId` to another region by the cheapest route.
 * The arrival time is fixed now (3 h minimum, slowest unit, terrain, truce hours). If the target belongs
 * to another kingdom, its owner is warned at once, which is at least 3 hours ahead.
 */
export async function marchArmy(db: Db, input: MarchInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    assertSeasonOpen(kingdom, input.now);

    for (const id of Object.keys(input.units)) {
      if (!isUnitId(id)) throw new ApiError(400, 'bad_request');
    }
    const units = cleanUnits(input.units);
    if (unitTotal(units) === 0) throw new ApiError(409, 'no_army');
    if (input.fromRegionId === input.targetRegionId) throw new ApiError(409, 'same_region');

    const [target] = await tx.query<{ id: string; name: string; owner_kingdom_id: string | null }>(
      'select id, name, owner_kingdom_id from regions where id = $1 and season_id = $2',
      [input.targetRegionId, kingdom.season_id],
    );
    if (!target) throw new ApiError(404, 'not_found');

    const [stationed] = await tx.query<{ id: string; units: Record<string, number> }>(
      `select id, units from armies
       where kingdom_id = $1 and region_id = $2 and status = 'stationed' for update`,
      [kingdom.id, input.fromRegionId],
    );
    if (!stationed) throw new ApiError(409, 'no_army');
    const remaining: Record<string, number> = { ...stationed.units };
    for (const [id, n] of Object.entries(units)) {
      if ((remaining[id] ?? 0) < (n ?? 0)) throw new ApiError(409, 'not_enough_units');
      remaining[id] = (remaining[id] ?? 0) - (n ?? 0);
    }

    const regions = await tx.query<{ id: string; terrain: TerrainId }>(
      'select id, terrain from regions where season_id = $1',
      [kingdom.season_id],
    );
    const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
      'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
      [kingdom.season_id],
    );
    const route = findRoute(
      regions,
      edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
      input.fromRegionId,
      input.targetRegionId,
    );
    if (!route) throw new ApiError(409, 'no_route');
    const arrivesAt = marchArrival(input.now, route.hours, units);

    const left = cleanUnits(remaining);
    if (unitTotal(left) === 0) await tx.query('delete from armies where id = $1', [stationed.id]);
    else
      await tx.query('update armies set units = $2::jsonb where id = $1', [
        stationed.id,
        JSON.stringify(left),
      ]);

    const [army] = await tx.query<{ id: string }>(
      `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at)
       values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8) returning id`,
      [
        kingdom.season_id,
        kingdom.id,
        JSON.stringify(units),
        input.fromRegionId,
        input.targetRegionId,
        JSON.stringify(route.path),
        iso(input.now),
        iso(arrivesAt),
      ],
    );
    if (!army) throw new Error('army insert returned nothing');
    const [event] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
      [
        kingdom.season_id,
        JSON.stringify({ kingdomId: kingdom.id, armyId: army.id }),
        iso(arrivesAt),
        `army_arrive:${army.id}`,
      ],
    );
    await tx.query('update armies set scheduled_event_id = $2 where id = $1', [army.id, event?.id]);
    await refreshEconomy(tx, kingdom, input.now);

    if (target.owner_kingdom_id && target.owner_kingdom_id !== kingdom.id) {
      const [defender] = await tx.query<{ player_id: string }>(
        'select player_id from kingdoms where id = $1',
        [target.owner_kingdom_id],
      );
      if (defender) {
        const hours = Math.max(1, Math.ceil((arrivesAt - input.now) / 3_600_000));
        await enqueuePush(tx, defender.player_id, {
          title: 'إنذار! جيش جاي',
          body: `جيش من ${kingdom.name} متجه إلى ${target.name} وهيوصل بعد حوالي ${hours} ساعة`,
          url: '/',
        });
      }
    }
  });
}

/** Event handler: a marching army reached its target. Own land: it stands there. Otherwise: a battle. */
export async function armyArrive(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = String(payload['kingdomId']);
  const armyId = String(payload['armyId']);
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!kingdom) return;
  const [army] = await tx.query<{
    units: Record<string, number>;
    origin_region_id: string | null;
    target_region_id: string;
    target_name: string;
    owner_kingdom_id: string | null;
  }>(
    `select a.units, a.origin_region_id, a.target_region_id, r.name as target_name, r.owner_kingdom_id
     from armies a join regions r on r.id = a.target_region_id
     where a.id = $1 and a.kingdom_id = $2 and a.status = 'marching'`,
    [armyId, kingdomId],
  );
  if (!army) return;

  if (army.owner_kingdom_id !== kingdomId) {
    await resolveBattle(tx, kingdom, { id: armyId, ...army }, firesAt);
    return;
  }
  await tx.query('delete from armies where id = $1', [armyId]);
  await addUnits(tx, kingdom.season_id, kingdomId, army.target_region_id, cleanUnits(army.units));
  await refreshEconomy(tx, kingdom, firesAt);
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `وصل جيشك إلى ${army.target_name}`,
    url: '/',
  });
}

export const trainingBuildingName = (unit: UnitId): string =>
  BUILDINGS[UNITS[unit].trainedAt as BuildingId].nameAr;
