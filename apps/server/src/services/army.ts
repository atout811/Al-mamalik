import { randomUUID } from 'node:crypto';
import {
  BUILDINGS,
  administration,
  changeCapacity,
  capitalProductionRates,
  deriveEconomy,
  isPlacedType,
  satisfaction,
  firstEnemyFort,
  routeToFirstFight,
  isUnitId,
  type AttackGoal,
  marchArrival,
  marchTimeline,
  capitalWarningAt,
  marchLegHours,
  pathHours,
  splitMarch,
  recallRoute,
  planTraining,
  recruitHeadroom,
  RESOURCE_IDS,
  settle,
  TRAINING_QUEUE_LENGTH,
  UNITS,
  kingdomUpkeep,
  CAPITAL_SIEGE,
  isBuildingId,
  productionPerHour,
  sanitizeAttackPlan,
  unitTotal,
  VASSALAGE,
  type BuildingId,
  type KingdomResources,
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
import { ApiError, resourceRefusal } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { deferForRunningBattle, resolveBattle, retreat } from './battle.ts';
import { endSiege, relieveSiege, startSiege } from './siege.ts';
import { warnExposure } from './exposure.ts';
import { enqueuePush } from './push.ts';
import { checkRaidTarget, loadStaffing } from './sites.ts';
import { checkGoal } from './raids.ts';
import { militaryPopulation, peopleEconomy, schedulePopularityWatch, settlePeople } from './popularity.ts';
import { fortRegions } from './regionField.ts';
import { kingdomBonuses } from './lateGame.ts';
import { activePact, betrayPact, isOathbreaker } from './treaties.ts';
import { checkReserveAttack } from './seasons.ts';
import { interceptSettlements } from './settlements.ts';
import { loadCity } from './city.ts';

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
export async function refreshEconomy(
  tx: Queryable,
  kingdom: KingdomRow,
  at: UtcMillis,
  cascade = true,
): Promise<KingdomResources> {
  const regions = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
    'select id, terrain, has_iron from regions where owner_kingdom_id = $1',
    [kingdom.id],
  );
  const buildings = await tx.query<{
    region_id: string;
    type: string;
    level: number;
    col: number | null;
    row: number | null;
    damage: number;
  }>('select region_id, type, level, col, row, damage from buildings where kingdom_id = $1', [kingdom.id]);
  const armies = await tx.query<{
    units: Record<string, number>;
    region_id: string | null;
    target_region_id: string | null;
    status: string;
  }>('select units, region_id, target_region_id, status from armies where kingdom_id = $1', [kingdom.id]);

  const staffing = await loadStaffing(tx, kingdom.id);
  const city = await loadCity(tx, kingdom.id);
  const { state: people, inputs: peopleInputs } = await settlePeople(tx, kingdom, at);
  const folk = peopleEconomy(people, peopleInputs, at);
  const armyUpkeep = kingdomUpkeep(
    regions,
    armies.map((a) => ({
      status: a.status,
      regionId: a.region_id,
      targetRegionId: a.target_region_id,
      units: cleanUnits(a.units),
    })),
  );
  const upkeep = {
    ...armyUpkeep,
    food: armyUpkeep.food + folk.expenses.food,
    gold: armyUpkeep.gold + folk.expenses.gold + administration(regions.length).gold,
  };
  const economy = deriveEconomy(
    regions.map((r) => ({ id: r.id, terrain: r.terrain, hasIron: r.has_iron })),
    buildings.map((b) => ({
      regionId: b.region_id,
      type: b.type,
      level: b.level,
      col: b.col,
      row: b.row,
      damage: b.damage,
    })),
    upkeep,
    kingdom.capital_region_id
      ? { capitalRegionId: kingdom.capital_region_id, seed: kingdom.id, city }
      : undefined,
    { staffing, at },
  );

  const rates = { ...economy.rates } as Record<ResourceId, number>;
  rates.gold += folk.taxGold; // taxes are production: morale and tribute apply
  // A siege cuts the besieged region's food.
  const sieged = await tx.query<{ region_id: string }>(
    `select region_id from sieges where defender_kingdom_id = $1 and status = 'active'`,
    [kingdom.id],
  );
  for (const s of sieged) {
    const region = regions.find((r) => r.id === s.region_id);
    if (!region) continue;
    for (const b of buildings) {
      if (b.region_id !== region.id || !isBuildingId(b.type)) continue;
      const made =
        region.id === kingdom.capital_region_id && isPlacedType(b.type)
          ? capitalProductionRates(
              kingdom.id,
              buildings.filter((x) => x.region_id === region.id).map((x) => ({ ...x })),
              city,
            ).find((p) => p.type === b.type)
          : productionPerHour(b.type, b.level, { terrain: region.terrain, hasIron: region.has_iron });
      if (made?.resource === 'food') rates.food -= made.ratePerHour;
    }
  }
  // Rebels' fury, tribute to an overlord, tribute from vassals.
  const [meta] = await tx.query<{
    overlord_kingdom_id: string | null;
    fury_until: Date | null;
    oathbreaker_until: Date | null;
  }>('select overlord_kingdom_id, fury_until, oathbreaker_until from kingdoms where id = $1', [kingdom.id]);
  const morale = satisfaction(isOathbreaker(meta?.oathbreaker_until ?? null, at)) / 100;
  const fury = (meta?.fury_until?.getTime() ?? 0) > at ? 1 + VASSALAGE.furyBonusPct / 100 : 1;
  const tribute: Partial<Record<ResourceId, number>> = {};
  for (const r of RESOURCE_IDS) {
    const expenses = upkeep[r] ?? 0;
    const production = Math.max(0, rates[r] + expenses) * morale * fury;
    const tax = meta?.overlord_kingdom_id ? (production * VASSALAGE.tributePct) / 100 : 0;
    if (tax) tribute[r] = tax;
    rates[r] = production - expenses - tax;
  }
  const vassals = await tx.query<{ tribute_rates: Record<string, number> }>(
    'select tribute_rates from kingdoms where overlord_kingdom_id = $1',
    [kingdom.id],
  );
  for (const v of vassals) for (const r of RESOURCE_IDS) rates[r] += Number(v.tribute_rates[r] ?? 0);

  const settled = {} as Record<ResourceId, ResourceState>;
  for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
    settled[r] = settle(state, at);
  }
  await writeResources(tx, kingdom.id, settled, Math.max(kingdom.resources_updated_at.getTime(), at), {
    ...economy,
    rates: rates as ResourceAmounts,
  });
  await tx.query('update kingdoms set tribute_rates = $2::jsonb where id = $1', [
    kingdom.id,
    JSON.stringify(tribute),
  ]);
  await schedulePopularityWatch(
    tx,
    kingdom,
    people,
    { ...peopleInputs, populationCap: economy.populationCap },
    at,
  );
  if (cascade && meta?.overlord_kingdom_id) {
    const overlord = await lockKingdom(tx, meta.overlord_kingdom_id);
    if (overlord) await refreshEconomy(tx, overlord, at, false);
  }
  return Object.fromEntries(
    RESOURCE_IDS.map((r) => [
      r,
      {
        ...changeCapacity(settled[r], economy.caps[r]),
        ratePerHour: rates[r],
      },
    ]),
  ) as KingdomResources;
}

/** Adds units to the kingdom's stationed army in a region (creating it if needed). */
export async function addUnits(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  regionId: string,
  add: UnitCounts,
): Promise<void> {
  if (!unitTotal(add)) return;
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

/** Keeps the moving army ID unless it joins a garrison which already has its own ID. */
export async function stationArmy(
  tx: Queryable,
  kingdom: KingdomRow,
  armyId: string,
  regionId: string,
  units: UnitCounts,
) {
  const [garrison] = await tx.query<{ id: string }>(
    "select id from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed' for update",
    [kingdom.id, regionId],
  );
  if (!unitTotal(units) || (garrison && garrison.id !== armyId)) {
    await tx.query('delete from armies where id = $1', [armyId]);
    if (garrison) await addUnits(tx, kingdom.season_id, kingdom.id, regionId, units);
    return;
  }
  await tx.query(
    `update armies set status = 'stationed', units = $2::jsonb, region_id = $3, origin_region_id = null,
     target_region_id = null, path = null, departs_at = null, arrives_at = null, scheduled_event_id = null,
     is_returning = false, return_start_fraction = 0 where id = $1`,
    [armyId, JSON.stringify(units), regionId],
  );
}

async function checkCapitalGarrison(tx: Queryable, kingdom: KingdomRow, regionId: string, left: UnitCounts) {
  if (unitTotal(left) < CAPITAL_SIEGE.garrisonMin) {
    const [occupied] = await tx.query(
      'select id from kingdoms where capital_region_id = $1 and overlord_kingdom_id = $2',
      [regionId, kingdom.id],
    );
    if (occupied)
      throw new ApiError(409, 'vassal_garrison_required', {
        need: CAPITAL_SIEGE.garrisonMin,
        have: unitTotal(left),
      });
  }
  if (kingdom.rebellion_at && kingdom.capital_region_id === regionId) {
    const [event] = await tx.query<{ units: UnitCounts | null }>(
      `select payload->'units' as units from scheduled_events where status = 'pending'
       and type = 'rebellion_fight' and payload->>'kingdomId' = $1`,
      [kingdom.id],
    );
    if (
      event &&
      (!event.units || Object.entries(event.units).some(([id, count]) => (left[id as UnitId] ?? 0) < count))
    )
      throw new ApiError(409, 'rebellion_pending');
  }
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
    const headroom = recruitHeadroom(
      (await settlePeople(tx, kingdom, input.now)).state.population,
      await militaryPopulation(tx, kingdom.id),
    );

    const plan = planTraining({
      unit: input.unit,
      count: input.count,
      buildingLevel: building?.level ?? 0,
      populationHeadroom: headroom,
      costFactor: (await kingdomBonuses(tx, kingdom.season_id, kingdom.id, input.now)).trainCostFactor,
    });
    if (!plan.ok)
      throw new ApiError(
        409,
        plan.error,
        plan.error === 'no_training_building'
          ? { need: buildingType ?? 'military building', have: building?.level ?? 0 }
          : plan.error === 'not_enough_population'
            ? {
                need: input.count * (isUnitId(input.unit) ? UNITS[input.unit].populationCost : 0),
                have: headroom,
              }
            : undefined,
      );
    const [fury] = await tx.query<{ fury_until: Date | null }>(
      'select fury_until from kingdoms where id = $1',
      [kingdom.id],
    );
    const seconds =
      fury?.fury_until && fury.fury_until.getTime() > input.now
        ? Math.max(1, Math.ceil((plan.seconds * 100) / (100 + VASSALAGE.furyBonusPct)))
        : plan.seconds;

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

    await tx.query(
      `insert into training_queue (kingdom_id, building_type, unit_type, count, status, position, cost_paid, duration_seconds)
       values ($1, $2, $3, $4, 'queued', $5, $6::jsonb, $7)`,
      [kingdom.id, plan.building, plan.unit, plan.count, n + 1, JSON.stringify(plan.cost), seconds],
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
    if (!entry) {
      const [past] = await tx.query<{ status: string }>(
        'select status from training_queue where id = $1 and kingdom_id = $2',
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

/**
 * Sends troops home for good. They leave the army and free their population place, no refund. Only troops
 * standing in a region can be dismissed (a marching column is not touched).
 */
export async function dismissTroops(
  db: Db,
  input: {
    userId: string;
    kingdomId: string;
    regionId: string;
    units: Record<string, number>;
    now: UtcMillis;
  },
): Promise<{ dismissed: number }> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  return db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    assertSeasonOpen(kingdom, input.now);
    for (const id of Object.keys(input.units)) if (!isUnitId(id)) throw new ApiError(400, 'bad_request');
    const units = cleanUnits(input.units);
    if (unitTotal(units) === 0) throw new ApiError(409, 'bad_count');
    const [stationed] = await tx.query<{ id: string; units: Record<string, number> }>(
      `select id, units from armies
       where kingdom_id = $1 and region_id = $2 and status = 'stationed' for update`,
      [kingdom.id, input.regionId],
    );
    if (!stationed) throw new ApiError(409, 'no_army');
    const remaining: Record<string, number> = { ...stationed.units };
    for (const [id, n] of Object.entries(units)) {
      if ((remaining[id] ?? 0) < (n ?? 0))
        throw new ApiError(409, 'not_enough_units', {
          need: { [id]: n ?? 0 },
          have: { [id]: remaining[id] ?? 0 },
        });
      remaining[id] = (remaining[id] ?? 0) - (n ?? 0);
    }
    const left = cleanUnits(remaining);
    await checkCapitalGarrison(tx, kingdom, input.regionId, left);
    if (unitTotal(left) === 0) {
      const [siege] = await tx.query<{ id: string }>(
        `select id from sieges where region_id = $1 and besieger_kingdom_id = $2 and status = 'active'`,
        [input.regionId, kingdom.id],
      );
      if (siege) await endSiege(tx, siege.id, 'lifted', input.now);
      await tx.query('delete from armies where id = $1', [stationed.id]);
    } else {
      await tx.query('update armies set units = $2::jsonb where id = $1', [
        stationed.id,
        JSON.stringify(left),
      ]);
    }
    await refreshEconomy(tx, kingdom, input.now);
    if (unitTotal(left) === 0) await warnExposure(tx, kingdom, input.regionId);
    return { dismissed: unitTotal(units) };
  });
}

/** Finds a build or training order by id prefix, so a finished one can be explained instead of "unknown". */
export async function findOrder(
  db: Db,
  input: { userId: string; kingdomId: string; prefix: string },
): Promise<{ kind: 'build' | 'training'; id: string; status: string } | null> {
  const [kingdom] = await db.query<{ id: string }>(
    'select id from kingdoms where id = $1 and player_id = $2',
    [input.kingdomId, input.userId],
  );
  if (!kingdom) throw new ApiError(404, 'not_found');
  const like = `${input.prefix.replace(/[^0-9a-f-]/gi, '')}%`;
  const [build] = await db.query<{ id: string; status: string }>(
    'select id, status from build_queue where kingdom_id = $1 and id::text like $2 limit 1',
    [kingdom.id, like],
  );
  if (build) return { kind: 'build', ...build };
  const [training] = await db.query<{ id: string; status: string }>(
    'select id, status from training_queue where kingdom_id = $1 and id::text like $2 limit 1',
    [kingdom.id, like],
  );
  return training ? { kind: 'training', ...training } : null;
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
  readonly mode?: 'assault' | 'siege' | undefined;
  readonly breakPactId?: string | undefined;
  /** Raid this site of the target region (M5 step 5) instead of taking the region. */
  readonly raidSite?: string | undefined;
  /** What a won fight does (M5 step 8): capture (default), plunder, burn (needs burnTarget) or siege. */
  readonly goal?: AttackGoal | undefined;
  /** Burn: a capital building type outside the walls, or a site key of the region. */
  readonly burnTarget?: string | undefined;
  readonly plan?: unknown;
  /** Garrisons to leave in own regions the road passes. What is left of `units` marches on. */
  readonly drops?: readonly { regionId: string; units: Record<string, number> }[] | undefined;
  readonly now: UtcMillis;
}

/** Cleans drops from the request and splits them off `units`; throws the matching refusal. */
export function applyDrops(
  units: UnitCounts,
  rawDrops: MarchInput['drops'],
  path: readonly string[],
  regions: readonly { id: string; ownerKingdomId: string | null }[],
  kingdomId: string,
): { main: UnitCounts; drops: { regionId: string; units: UnitCounts; index: number }[] } {
  const drops = (rawDrops ?? []).map((d) => {
    for (const id of Object.keys(d.units)) if (!isUnitId(id)) throw new ApiError(400, 'bad_request');
    return { regionId: d.regionId, units: cleanUnits(d.units) };
  });
  const owned = new Set(regions.filter((r) => r.ownerKingdomId === kingdomId).map((r) => r.id));
  const split = splitMarch(units, drops, path.slice(1, -1), owned);
  if (!split.ok) {
    throw new ApiError(409, split.error, {
      ...(split.need ? { need: split.need } : {}),
      ...(split.have ? { have: split.have } : {}),
    });
  }
  return {
    main: split.main,
    drops: drops.map((d) => ({ ...d, index: path.indexOf(d.regionId) })),
  };
}

async function warnMarch(
  tx: Queryable,
  kingdom: KingdomRow,
  defenderId: string,
  targetName: string,
  at: UtcMillis,
  arrivesAt: UtcMillis,
) {
  const [defender] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    defenderId,
  ]);
  if (!defender) return;
  const hours = Math.max(1, Math.ceil((arrivesAt - at) / 3_600_000));
  await enqueuePush(tx, defender.player_id, {
    title: 'إنذار! جيش جاي',
    body: `جيش من ${kingdom.name} متجه إلى ${targetName} وهيوصل بعد حوالي ${hours} ساعة`,
    url: '/',
  });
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

    const regions = await fortRegions(tx, kingdom.season_id);
    if (!regions.some((r) => r.id === input.targetRegionId)) throw new ApiError(404, 'not_found');
    const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
      'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
      [kingdom.season_id],
    );
    const route = routeToFirstFight(
      regions,
      edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
      input.fromRegionId,
      input.targetRegionId,
      kingdom.id,
    );
    if (!route) throw new ApiError(409, 'no_route');
    const { main: column, drops } = applyDrops(units, input.drops, route.path, regions, kingdom.id);
    const [target] = await tx.query<{
      id: string;
      name: string;
      owner_kingdom_id: string | null;
      terrain: TerrainId;
      has_iron: boolean;
    }>('select id, name, owner_kingdom_id, terrain, has_iron from regions where id = $1 and season_id = $2', [
      route.blockedAt ?? input.targetRegionId,
      kingdom.season_id,
    ]);
    if (!target) throw new ApiError(404, 'not_found');
    if (!target.owner_kingdom_id)
      await checkReserveAttack(tx, kingdom.season_id, kingdom.starts_at.getTime(), target.id, input.now);
    const goal = input.goal ?? 'capture';
    if (
      (input.burnTarget && goal !== 'burn') ||
      (input.goal && input.mode && (input.mode === 'siege') !== (goal === 'siege')) ||
      (input.goal === 'siege' && input.raidSite)
    )
      throw new ApiError(400, 'bad_request');
    if (input.goal === 'siege' && route.blockedAt) throw new ApiError(409, 'siege_not_foreign');
    const mode = route.blockedAt ? 'assault' : goal === 'siege' ? 'siege' : (input.mode ?? 'assault');
    const foreign = target.owner_kingdom_id !== null && target.owner_kingdom_id !== kingdom.id;
    if (mode === 'siege' && !foreign) throw new ApiError(409, 'siege_not_foreign');
    const myOverlord = (kingdom['overlord_kingdom_id'] as string | null) ?? null;
    if (foreign && target.owner_kingdom_id === myOverlord) {
      throw new ApiError(409, 'vassal_cannot_attack_overlord');
    }
    const [targetOwner] = foreign
      ? await tx.query<{
          capital_region_id: string | null;
          overlord_kingdom_id: string | null;
          protected_until: Date | null;
        }>('select capital_region_id, overlord_kingdom_id, protected_until from kingdoms where id = $1', [
          target.owner_kingdom_id,
        ])
      : [];
    if (targetOwner?.overlord_kingdom_id === kingdom.id && targetOwner.capital_region_id !== target.id)
      throw new ApiError(409, 'vassal_land_protected');
    const targetIsCapital = !!targetOwner && targetOwner.capital_region_id === target.id;
    if (input.goal === 'siege' && !targetIsCapital) throw new ApiError(409, 'siege_not_foreign');
    if (input.raidSite) {
      if (!foreign || targetIsCapital || route.blockedAt || mode === 'siege')
        throw new ApiError(409, 'raid_not_foreign');
      await checkRaidTarget(tx, target, input.raidSite, input.now);
    }
    await checkGoal(tx, {
      goal,
      burnTarget: input.burnTarget,
      target,
      targetIsCapital,
      foreign,
      blocked:
        !!route.blockedAt || !!input.raidSite || (targetIsCapital && !!targetOwner.overlord_kingdom_id),
      now: input.now,
    });
    if (targetIsCapital) {
      if (
        targetOwner.overlord_kingdom_id === kingdom.id ||
        (targetOwner.overlord_kingdom_id && mode === 'siege')
      )
        throw new ApiError(409, 'vassal_capital_locked');
      if (unitTotal(column) < CAPITAL_SIEGE.minAttackers)
        throw new ApiError(409, 'army_too_small', {
          need: CAPITAL_SIEGE.minAttackers,
          have: unitTotal(column),
        });
    }

    const [stationed] = await tx.query<{ id: string; units: Record<string, number> }>(
      `select id, units from armies
       where kingdom_id = $1 and region_id = $2 and status = 'stationed' for update`,
      [kingdom.id, input.fromRegionId],
    );
    if (!stationed) throw new ApiError(409, 'no_army');
    const remaining: Record<string, number> = { ...stationed.units };
    for (const [id, n] of Object.entries(units)) {
      if ((remaining[id] ?? 0) < (n ?? 0))
        throw new ApiError(409, 'not_enough_units', {
          need: { [id]: n ?? 0 },
          have: { [id]: remaining[id] ?? 0 },
        });
      remaining[id] = (remaining[id] ?? 0) - (n ?? 0);
    }

    const arrivesAt = marchTimeline(input.now, route.hours, column, targetIsCapital).arrivesAt;
    if (targetIsCapital && (targetOwner?.protected_until?.getTime() ?? 0) > arrivesAt) {
      throw new ApiError(409, 'capital_protected');
    }

    const occupier = targetIsCapital ? targetOwner.overlord_kingdom_id : null;
    const partnerId = foreign ? (occupier ?? target.owner_kingdom_id) : null;
    const pact = partnerId ? await activePact(tx, kingdom.id, partnerId, input.now) : undefined;
    if (pact && input.breakPactId !== pact.id) throw new ApiError(409, 'pact_confirmation_required');

    const left = cleanUnits(remaining);
    await checkCapitalGarrison(tx, kingdom, input.fromRegionId, left);
    const [leaving] = await tx.query<{ id: string }>(
      `select id from sieges where region_id = $1 and besieger_kingdom_id = $2 and status = 'active'`,
      [input.fromRegionId, kingdom.id],
    );
    if (leaving && unitTotal(left) === 0) await endSiege(tx, leaving.id, 'lifted', input.now);
    const wholeArmy = unitTotal(left) === 0;
    const columnValues = [
      JSON.stringify(column),
      input.fromRegionId,
      target.id,
      JSON.stringify(route.path),
      iso(input.now),
      iso(arrivesAt),
      mode,
    ];
    let armyId = stationed.id;
    if (wholeArmy) {
      await tx.query(
        `update armies set status = 'marching', region_id = null, units = $2::jsonb, origin_region_id = $3,
         target_region_id = $4, path = $5::jsonb, departs_at = $6, arrives_at = $7, mode = $8
         where id = $1`,
        [armyId, ...columnValues],
      );
    } else {
      await tx.query('update armies set units = $2::jsonb where id = $1', [
        stationed.id,
        JSON.stringify(left),
      ]);
      const [columnRow] = await tx.query<{ id: string }>(
        `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at, mode)
         values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8, $9) returning id`,
        [kingdom.season_id, kingdom.id, ...columnValues],
      );
      if (!columnRow) throw new Error('army insert returned nothing');
      armyId = columnRow.id;
    }
    const [event] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
      [
        kingdom.season_id,
        JSON.stringify({
          kingdomId: kingdom.id,
          armyId,
          otherKingdomId: target.owner_kingdom_id,
          occupierAtDispatch: targetIsCapital ? targetOwner.overlord_kingdom_id : null,
          ownerAtDispatch: target.owner_kingdom_id,
          ...(input.raidSite ? { raidSite: input.raidSite, raidRegionId: target.id } : {}),
          ...(goal === 'plunder' || goal === 'burn'
            ? { goal, goalRegionId: target.id, ...(goal === 'burn' ? { burnTarget: input.burnTarget } : {}) }
            : {}),
          ...(input.plan ? { plan: sanitizeAttackPlan(input.plan) } : {}),
        }),
        iso(arrivesAt),
        `army_arrive:${armyId}:${randomUUID()}`,
      ],
    );
    await tx.query('update armies set scheduled_event_id = $2 where id = $1', [armyId, event?.id]);
    // Garrisons dropped on the way: each is its own short march to an own region on the road.
    const hoursAlong = pathHours(
      regions,
      edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
      route.path,
    );
    for (const drop of drops) {
      const dropAt = marchArrival(input.now, hoursAlong[drop.index] ?? route.hours, drop.units);
      const [column2] = await tx.query<{ id: string }>(
        `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at, mode)
         values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8, 'assault') returning id`,
        [
          kingdom.season_id,
          kingdom.id,
          JSON.stringify(drop.units),
          input.fromRegionId,
          drop.regionId,
          JSON.stringify(route.path.slice(0, drop.index + 1)),
          iso(input.now),
          iso(dropAt),
        ],
      );
      if (!column2) throw new Error('garrison column insert returned nothing');
      const [dropEvent] = await tx.query<{ id: string }>(
        `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
         values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
        [
          kingdom.season_id,
          JSON.stringify({ kingdomId: kingdom.id, armyId: column2.id }),
          iso(dropAt),
          `army_arrive:${column2.id}`,
        ],
      );
      await tx.query('update armies set scheduled_event_id = $2 where id = $1', [column2.id, dropEvent?.id]);
    }
    if (pact && partnerId) await betrayPact(tx, kingdom, partnerId, input.now);
    await refreshEconomy(tx, kingdom, input.now);
    if (unitTotal(left) === 0) await warnExposure(tx, kingdom, input.fromRegionId);

    if (target.owner_kingdom_id && target.owner_kingdom_id !== kingdom.id) {
      await warnMarch(tx, kingdom, target.owner_kingdom_id, target.name, input.now, arrivesAt);
      if (occupier) await warnMarch(tx, kingdom, occupier, target.name, input.now, arrivesAt);
    }
  });
}

/** Replaces the outbound arrival in the same transaction that turns the column around. */
export async function recallArmy(
  db: Db,
  input: { userId: string; kingdomId: string; armyId: string; now: UtcMillis },
) {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    assertSeasonOpen(kingdom, input.now);
    const [army] = await tx.query<{
      units: Record<string, number>;
      path: string[];
      departs_at: Date;
      arrives_at: Date;
      origin_region_id: string;
      scheduled_event_id: string;
      is_returning: boolean;
    }>("select * from armies where id = $1 and kingdom_id = $2 and status = 'marching' for update", [
      input.armyId,
      kingdom.id,
    ]);
    if (!army) {
      const [alreadyReturned] = await tx.query(
        `select 1 from scheduled_events where type = 'army_arrive' and status = 'done'
          and payload->>'kingdomId' = $1 and payload->>'armyId' = $2
          and idempotency_key like 'army_recall:%' limit 1`,
        [kingdom.id, input.armyId],
      );
      if (alreadyReturned) return;
    }
    if (army?.is_returning) return;
    if (!army || army.arrives_at.getTime() <= input.now) throw new ApiError(409, 'army_not_marching');
    const regions = await fortRegions(tx, kingdom.season_id);
    const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
      'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
      [kingdom.season_id],
    );
    const legs = army.path.slice(1).map((to, i) => {
      const from = army.path[i];
      const edge = edges.find(
        (e) => (e.region_a === from && e.region_b === to) || (e.region_b === from && e.region_a === to),
      );
      const fromTerrain = regions.find((r) => r.id === from)?.terrain;
      const toTerrain = regions.find((r) => r.id === to)?.terrain;
      if (!edge || !fromTerrain || !toTerrain) throw new ApiError(409, 'no_route');
      return {
        out: marchLegHours(toTerrain, edge.crosses_river),
        back: marchLegHours(fromTerrain, edge.crosses_river),
      };
    });
    const route = recallRoute(
      army.path,
      legs.map((l) => l.out),
      legs.map((l) => l.back),
      cleanUnits(army.units),
      army.departs_at.getTime(),
      army.arrives_at.getTime(),
      input.now,
    );
    await tx.query("update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'", [
      army.scheduled_event_id,
    ]);
    const [event] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
      [
        kingdom.season_id,
        JSON.stringify({ kingdomId: kingdom.id, armyId: input.armyId, returning: true }),
        iso(route.arrivesAt),
        `army_recall:${input.armyId}:${army.scheduled_event_id}`,
      ],
    );
    await tx.query(
      `update armies set is_returning = true, return_start_fraction = $2, path = $3::jsonb, target_region_id = $4,
        departs_at = $5, arrives_at = $6, scheduled_event_id = $7 where id = $1`,
      [
        input.armyId,
        route.startFraction,
        JSON.stringify(route.path),
        army.origin_region_id,
        iso(input.now),
        iso(route.arrivesAt),
        event?.id,
      ],
    );
  });
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
}

/** Event handler: a marching army reached its target. Own land: it stands there. Otherwise: a battle. */
export async function armyArrive(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
  eventId: string,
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
    mode: 'assault' | 'siege';
    is_returning: boolean;
    path: string[] | null;
  }>(
    `select a.units, a.origin_region_id, a.target_region_id, r.name as target_name, r.owner_kingdom_id, a.mode, a.path, a.is_returning
     from armies a join regions r on r.id = a.target_region_id
     where a.id = $1 and a.kingdom_id = $2 and a.status = 'marching' and a.arrives_at = $3 and a.scheduled_event_id = $4`,
    [armyId, kingdomId, iso(firesAt), eventId],
  );
  if (!army || army.is_returning !== (payload['returning'] === true)) return;
  if (army.is_returning) {
    const units = cleanUnits(army.units);
    if (army.owner_kingdom_id === kingdomId) {
      await stationArmy(tx, kingdom, armyId, army.target_region_id, units);
      await enqueuePush(tx, kingdom.player_id, {
        title: 'الجيش رجع',
        body: `رجع جيشك إلى ${army.target_name}`,
        url: '/',
      });
    } else {
      await retreat(tx, kingdom, units, army.target_region_id, kingdom.capital_region_id, firesAt, armyId);
    }
    await refreshEconomy(tx, kingdom, firesAt);
    return;
  }
  const turnBackForPact = async (from: string) => {
    const [home] = await tx.query<{ id: string }>(
      'select id from regions where id = $1 and owner_kingdom_id = $2',
      [army.origin_region_id, kingdomId],
    );
    await retreat(
      tx,
      kingdom,
      cleanUnits(army.units),
      from,
      home?.id ?? kingdom.capital_region_id,
      firesAt,
      armyId,
    );
    await refreshEconomy(tx, kingdom, firesAt);
    await enqueuePush(tx, kingdom.player_id, {
      title: 'الجيش رجع',
      body: 'جيشك رجع لأن أول مواجهة بقت مع مملكة بينكم عهد عدم اعتداء.',
      url: '/',
    });
  };
  const path = army.path ?? [];
  const blockedAt =
    path.length > 2 ? firstEnemyFort(path, await fortRegions(tx, kingdom.season_id), kingdomId) : undefined;
  if (blockedAt) {
    const [blocker] = await tx.query<{ target_name: string; owner_kingdom_id: string | null }>(
      'select name as target_name, owner_kingdom_id from regions where id = $1',
      [blockedAt],
    );
    if (blocker?.owner_kingdom_id && blocker.owner_kingdom_id !== kingdomId) {
      if (await activePact(tx, kingdomId, blocker.owner_kingdom_id, firesAt)) {
        await turnBackForPact(blockedAt);
        return;
      }
      // This fort was not there at dispatch. Announce the diversion and allow the normal warning
      // window before the forced assault, including when a march was queued before this feature.
      const shortened = path.slice(0, path.indexOf(blockedAt) + 1);
      const arrivesAt = marchArrival(firesAt, 0, cleanUnits(army.units));
      const [event] = await tx.query<{ id: number }>(
        `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
         values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
        [
          kingdom.season_id,
          JSON.stringify({
            ...payload,
            ownerAtDispatch: blocker.owner_kingdom_id,
            otherKingdomId: blocker.owner_kingdom_id,
          }),
          iso(arrivesAt),
          `army_intercept:${armyId}:${randomUUID()}`,
        ],
      );
      if (!event) throw new Error('intercept event insert returned nothing');
      await tx.query(
        `update armies set target_region_id = $2, path = $3::jsonb, mode = 'assault',
         arrives_at = $4, scheduled_event_id = $5 where id = $1`,
        [armyId, blockedAt, JSON.stringify(shortened), iso(arrivesAt), event.id],
      );
      await warnMarch(tx, kingdom, blocker.owner_kingdom_id, blocker.target_name, firesAt, arrivesAt);
      return;
    }
  }
  if (!army.owner_kingdom_id) {
    // Order the neutral army arrival against any parties trying to claim this target.
    const [land] = await tx.query<{
      owner_kingdom_id: string | null;
      neutral_garrison: Record<string, number>;
    }>('select owner_kingdom_id, neutral_garrison from regions where id = $1 for update', [
      army.target_region_id,
    ]);
    if (!land) return;
    army.owner_kingdom_id = land.owner_kingdom_id;
    if (!land.owner_kingdom_id) {
      await interceptSettlements(tx, kingdom, army.target_region_id, firesAt);
      if (unitTotal(cleanUnits(land.neutral_garrison)) === 0) {
        await retreat(
          tx,
          kingdom,
          cleanUnits(army.units),
          army.target_region_id,
          army.origin_region_id,
          firesAt,
          armyId,
        );
        await refreshEconomy(tx, kingdom, firesAt);
        await enqueuePush(tx, kingdom.player_id, {
          title: 'الجيش راجع',
          body: `${army.target_name} أرض فاضية. ابعت مستوطنين عشان تاخدها.`,
          url: '/',
        });
        return;
      }
    }
  }
  const arrival = { ...army, id: armyId, previousRegionId: path.at(-2) ?? null };

  if (army.owner_kingdom_id !== kingdomId) {
    const [holder] = army.owner_kingdom_id
      ? await tx.query<{ name: string; capital_region_id: string; overlord_kingdom_id: string | null }>(
          'select name, capital_region_id, overlord_kingdom_id from kingdoms where id = $1',
          [army.owner_kingdom_id],
        )
      : [];
    const capital = holder?.capital_region_id === army.target_region_id;
    const occupier = capital ? holder.overlord_kingdom_id : null;
    const opponent = occupier ?? army.owner_kingdom_id;
    if (opponent && opponent !== kingdomId && (await activePact(tx, kingdomId, opponent, firesAt))) {
      await turnBackForPact(army.target_region_id);
      return;
    }
    // Say so when the owner is not who the player saw at dispatch (bandits became a kingdom, or it changed hands).
    const seen = payload['ownerAtDispatch'];
    const newOpponent =
      (seen !== undefined && seen !== army.owner_kingdom_id) ||
      (capital && (payload['occupierAtDispatch'] ?? null) !== occupier);
    if (army.owner_kingdom_id && newOpponent) {
      const arrivesAt = capital
        ? capitalWarningAt(firesAt)
        : marchArrival(firesAt, 0, cleanUnits(army.units));
      const [event] = await tx.query<{ id: number }>(
        `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
         values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
        [
          kingdom.season_id,
          JSON.stringify({
            ...payload,
            ownerAtDispatch: army.owner_kingdom_id,
            otherKingdomId: army.owner_kingdom_id,
            occupierAtDispatch: occupier,
          }),
          iso(arrivesAt),
          `army_new_target:${armyId}:${randomUUID()}`,
        ],
      );
      await tx.query('update armies set arrives_at = $2, scheduled_event_id = $3 where id = $1', [
        armyId,
        iso(arrivesAt),
        event?.id,
      ]);
      await warnMarch(tx, kingdom, army.owner_kingdom_id, army.target_name, firesAt, arrivesAt);
      if (occupier) await warnMarch(tx, kingdom, occupier, army.target_name, firesAt, arrivesAt);
      await enqueuePush(tx, kingdom.player_id, {
        title: 'الهدف اتغير',
        body: `الحامية في ${army.target_name} اتغيّرت. الهدف دلوقتي عند مملكة ${holder?.name ?? 'تانية'}، فالمواجهة اتأجلت.`,
        url: '/',
      });
      return;
    }
    // The target may have changed hands or become a vassal's capital while the army marched.
    if (army.mode === 'siege' && army.owner_kingdom_id) {
      if (await startSiege(tx, kingdom, arrival, firesAt)) return;
    }
    const raidSite =
      typeof payload['raidSite'] === 'string' && payload['raidRegionId'] === army.target_region_id
        ? (payload['raidSite'] as string)
        : undefined;
    const goalHere =
      (payload['goal'] === 'plunder' || payload['goal'] === 'burn') &&
      payload['goalRegionId'] === army.target_region_id
        ? (payload['goal'] as AttackGoal)
        : undefined;
    const burnTarget = typeof payload['burnTarget'] === 'string' ? payload['burnTarget'] : undefined;
    if (await deferForRunningBattle(tx, kingdom, armyId, army.target_region_id, payload)) return;
    await resolveBattle(
      tx,
      kingdom,
      {
        ...arrival,
        plan: sanitizeAttackPlan(payload['plan']),
        ...(raidSite ? { raidSite } : {}),
        ...(goalHere ? { goal: goalHere, ...(burnTarget ? { burnTarget } : {}) } : {}),
      },
      firesAt,
    );
    return;
  }
  const [siege] = await tx.query<{ id: string }>(
    `select id from sieges where region_id = $1 and defender_kingdom_id = $2 and status = 'active'`,
    [army.target_region_id, kingdomId],
  );
  if (siege) {
    await relieveSiege(tx, kingdom, arrival, siege.id, firesAt);
    return;
  }
  await stationArmy(tx, kingdom, armyId, army.target_region_id, cleanUnits(army.units));
  await refreshEconomy(tx, kingdom, firesAt);
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `وصل جيشك إلى ${army.target_name}`,
    url: '/',
  });
}

export const trainingBuildingName = (unit: UnitId): string =>
  BUILDINGS[UNITS[unit].trainedAt as BuildingId].nameAr;
