import {
  BUILD_SLOTS,
  BUILDINGS,
  changeCapacity,
  castleLevel,
  checkPlacement,
  defaultSpot,
  generateDeposits,
  isBuildingId,
  isPlacedType,
  locationRule,
  resolveSpots,
  buildSeconds,
  planBuild,
  RESOURCE_IDS,
  settle,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
  type ResourceState,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import { pgErrorInfo, type Db, type Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { processDueEvents } from './events.ts';
import { syncEconomyWatch } from './economyWatch.ts';
import { resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { kingdomBonuses } from './lateGame.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/** Locks the kingdom row (every build command and event handler locks it first, so no deadlocks). */
export async function lockKingdom(tx: Queryable, kingdomId: string): Promise<KingdomRow | undefined> {
  const [row] = await tx.query<KingdomRow>(
    `select k.*, s.name as season_name, s.status as season_status, s.starts_at, s.ends_at
     from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and k.capital_region_id is not null for update of k`,
    [kingdomId],
  );
  return row;
}

/** Writes settled resources back. Pass `extra` to change rates/caps/population in the same statement. */
export async function writeResources(
  tx: Queryable,
  kingdomId: string,
  resources: Readonly<Record<ResourceId, ResourceState>>,
  updatedAt: UtcMillis,
  extra?: { rates: ResourceAmounts; caps: ResourceAmounts; populationCap: number },
): Promise<void> {
  const previous = await lockKingdom(tx, kingdomId);
  const next = {} as Record<ResourceId, ResourceState>;
  const sets: string[] = ['resources_updated_at = $2'];
  const params: unknown[] = [kingdomId, iso(updatedAt)];
  const add = (col: string, value: unknown) => {
    params.push(value);
    sets.push(`${col} = $${params.length}`);
  };
  for (const r of RESOURCE_IDS) {
    const state = extra ? changeCapacity(resources[r], extra.caps[r]) : resources[r];
    next[r] = { ...state, ratePerHour: extra?.rates[r] ?? state.ratePerHour, updatedAt };
    add(`${r}_amount`, state.amount);
    if (extra) {
      add(`${r}_rate_per_hour`, extra.rates[r]);
      add(`${r}_cap`, extra.caps[r]);
    }
  }
  if (extra) add('population_cap', extra.populationCap);
  await tx.query(`update kingdoms set ${sets.join(', ')} where id = $1`, params);
  if (previous) await syncEconomyWatch(tx, previous, next, updatedAt);
}

async function scheduleCompletion(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  queueId: string,
  startedAt: UtcMillis,
  seconds: number,
): Promise<void> {
  const completesAt = startedAt + seconds * 1000;
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'build_complete', $2::jsonb, $3, $4) returning id`,
    [seasonId, JSON.stringify({ kingdomId, queueId }), iso(completesAt), `build_complete:${queueId}`],
  );
  await tx.query(
    `update build_queue set status = 'in_progress', position = null, started_at = $2, completes_at = $3,
       scheduled_event_id = $4 where id = $1`,
    [queueId, iso(startedAt), iso(completesAt), event?.id],
  );
}

/** Starts waiting entries while a slot is free, then renumbers the rest. `at` is when the slot freed. */
export async function promoteQueue(
  tx: Queryable,
  kingdom: { id: string; season_id: string },
  at: UtcMillis,
): Promise<void> {
  const [{ n } = { n: 0 }] = await tx.query<{ n: number }>(
    `select count(*)::int as n from build_queue where kingdom_id = $1 and status = 'in_progress'`,
    [kingdom.id],
  );
  const free = BUILD_SLOTS - n;
  if (free > 0) {
    const factor = (await kingdomBonuses(tx, kingdom.season_id, kingdom.id, at)).buildTimeFactor;
    const next = await tx.query<{ id: string; building_type: string; target_level: number }>(
      `select id, building_type, target_level from build_queue
       where kingdom_id = $1 and status = 'queued' order by position limit $2`,
      [kingdom.id, free],
    );
    for (const q of next) {
      // Bottom-group catch-up: builds take 25% less time (decided when the build starts).
      const seconds = Math.max(
        1,
        Math.round(buildSeconds(q.building_type as never, q.target_level) * factor),
      );
      await scheduleCompletion(tx, kingdom.season_id, kingdom.id, q.id, at, seconds);
    }
  }
  await tx.query(
    `update build_queue b set position = r.rn
     from (select id, row_number() over (order by position) as rn
           from build_queue where kingdom_id = $1 and status = 'queued') r
     where b.id = r.id`,
    [kingdom.id],
  );
}

export interface BuildInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly regionId: string;
  readonly type: string;
  /** Capital production buildings: the chosen top-left cell. Omitted: the default layout. */
  readonly col?: number;
  readonly row?: number;
  readonly now: UtcMillis;
}

/** Validates, charges and starts (or queues) a build or upgrade. */
export async function startBuild(db: Db, input: BuildInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  try {
    await db.transaction(async (tx) => {
      const kingdom = await lockKingdom(tx, input.kingdomId);
      if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
      if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
        throw new ApiError(409, 'season_closed');
      }
      if (kingdom.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');

      const [region] = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
        'select id, terrain, has_iron from regions where id = $1 and owner_kingdom_id = $2',
        [input.regionId, input.kingdomId],
      );
      if (!region) throw new ApiError(404, 'not_found');

      const buildings = await tx.query<{
        region_id: string;
        type: string;
        level: number;
        col: number | null;
        row: number | null;
      }>('select region_id, type, level, col, row from buildings where kingdom_id = $1', [input.kingdomId]);
      const queue = await tx.query<{
        region_id: string;
        building_type: string;
        status: 'queued' | 'in_progress';
        position: number | null;
        col: number | null;
        row: number | null;
      }>(
        `select region_id, building_type, status, position, col, row from build_queue
         where kingdom_id = $1 and status in ('queued', 'in_progress')`,
        [input.kingdomId],
      );

      const state = {
        type: input.type,
        region: {
          id: region.id,
          terrain: region.terrain,
          hasIron: region.has_iron,
          isCapital: region.id === kingdom.capital_region_id,
        },
        buildings: buildings.map((b) => ({ regionId: b.region_id, type: b.type, level: b.level })),
        queue: queue.map((q) => ({ regionId: q.region_id, type: q.building_type, status: q.status })),
      };
      const plan = planBuild(state);
      if (!plan.ok) {
        const def = isBuildingId(input.type) ? BUILDINGS[input.type] : undefined;
        if (plan.error === 'castle_level_too_low') {
          const level = buildings.find((b) => b.region_id === region.id && b.type === input.type)?.level ?? 0;
          throw new ApiError(409, plan.error, {
            need: { castle: level + 1 },
            have: { castle: castleLevel(state.buildings) },
          });
        }
        if (plan.error === 'wrong_location' || plan.error === 'no_production_here') {
          throw new ApiError(409, plan.error, {
            ...(isBuildingId(input.type)
              ? {
                  hint: `${locationRule(input.type)} This region is ${state.region.isCapital ? 'the capital' : 'an outer region'} on ${region.terrain}${region.has_iron ? ' with iron' : ''}.`,
                }
              : {}),
            need: [
              def?.location ?? 'any',
              ...(def?.production?.map((p) => (p.requiresIron ? p.terrain + '+iron' : p.terrain)) ?? []),
            ],
            have: [
              state.region.isCapital ? 'capital' : 'region',
              region.has_iron ? region.terrain + '+iron' : region.terrain,
            ],
          });
        }
        throw new ApiError(409, plan.error);
      }

      // Capital production buildings: the spot decides the output, so the server checks it here.
      let spot: { col: number; row: number } | null = null;
      if (state.region.isCapital && isPlacedType(plan.type)) {
        const deposits = generateDeposits(kingdom.id);
        const capital = buildings.filter((b) => b.region_id === region.id);
        const queued = queue.filter((q) => q.region_id === region.id);
        const spots = resolveSpots(
          kingdom.id,
          capital.map((b) => ({ type: b.type, level: b.level, col: b.col, row: b.row })),
          queued.map((q) => ({ type: q.building_type, col: q.col, row: q.row })),
        );
        const existing = spots.get(plan.type);
        const ctx = {
          deposits,
          others: [...spots].filter(([t]) => t !== plan.type).map(([type, s]) => ({ type, ...s })),
          builtTypes: new Set(capital.map((b) => b.type)),
        };
        if (existing && capital.some((b) => b.type === plan.type)) {
          spot = existing; // upgrades stay where they stand
        } else {
          spot =
            input.col !== undefined && input.row !== undefined
              ? { col: input.col, row: input.row }
              : defaultSpot(plan.type, ctx);
          if (!spot) throw new ApiError(409, 'no_deposit_near');
          const check = checkPlacement(plan.type, spot, ctx);
          if (!check.ok) throw new ApiError(409, check.error);
        }
      }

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

      const waiting = queue.filter((q) => q.status === 'queued').length;
      const [entry] = await tx.query<{ id: string }>(
        `insert into build_queue (kingdom_id, region_id, building_type, target_level, status, position, cost_paid, col, row)
         values ($1, $2, $3, $4, 'queued', $5, $6::jsonb, $7, $8) returning id`,
        [
          kingdom.id,
          region.id,
          plan.type,
          plan.targetLevel,
          waiting + 1,
          JSON.stringify(plan.cost),
          spot?.col ?? null,
          spot?.row ?? null,
        ],
      );
      if (!entry) throw new Error('queue insert returned nothing');
      // Starts it at once if a slot is free (it is the only waiting entry then), else it just waits.
      await promoteQueue(tx, kingdom, input.now);
    });
  } catch (err) {
    const { code, constraint } = pgErrorInfo(err);
    if (code === '23505' && constraint === 'build_queue_one_per_building_uq') {
      throw new ApiError(409, 'already_building');
    }
    throw err;
  }
}

export interface CancelInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly queueId: string;
  readonly now: UtcMillis;
}

/** Cancels a running or waiting build and refunds everything that was paid. */
export async function cancelBuild(db: Db, input: CancelInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');

    const [entry] = await tx.query<{ cost_paid: ResourceCost; scheduled_event_id: string | null }>(
      `select cost_paid, scheduled_event_id from build_queue
       where id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress')`,
      [input.queueId, input.kingdomId],
    );
    if (!entry) {
      const [past] = await tx.query<{ status: string }>(
        'select status from build_queue where id = $1 and kingdom_id = $2',
        [input.queueId, input.kingdomId],
      );
      if (past) throw new ApiError(409, 'order_finished', { have: past.status });
      throw new ApiError(404, 'not_found');
    }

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

    await tx.query(`update build_queue set status = 'cancelled', position = null where id = $1`, [
      input.queueId,
    ]);
    if (entry.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [entry.scheduled_event_id],
      );
    }
    await promoteQueue(tx, kingdom, input.now);
  });
}
