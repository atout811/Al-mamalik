/**
 * Building on map regions (GDD §6, step 4): order, cancel and finish builds; keep the kingdom's one lazy
 * stockpile in step with production. Rules live in `@mamalik/shared` (economy.ts); this file persists.
 *
 * Every change to production (a finished build, day one) goes through `recomputeEconomy`, which settles the
 * stockpile at the old rate and cap before writing the new ones (CLAUDE.md rule 2).
 */
import {
  BUILD_LANES,
  ECONOMY_START,
  SITE_BUILDINGS,
  SLOT_BUILDING_DEFS,
  STOCK_RESOURCES,
  addStock,
  buildRefund,
  decreeMultiplier,
  demolishRefusal,
  isSlotBuilding,
  kingdomEconomy,
  netRate,
  realMs,
  realRate,
  type SeasonClock,
  trainMs,
  planRegionBuild,
  retuneStock,
  siteBuildMs,
  slotBuildMs,
  spendStock,
  stockAt,
  stockShortfall,
  type BuildLane,
  type BuildQueueEntryView,
  type EconomyRegionInput,
  type KingdomEconomy,
  type GarrisonMoveView,
  type KingdomEconomyView,
  type TrainingEntryView,
  type V2Unit,
  type MapSiteKind,
  type StockCost,
  type StockResource,
  type Stockpile,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { trainFactors } from './warRules.ts';
import { kingdomIsActive, kingdomClock } from './clock.ts';
import { decreeForKingdom } from './decree.ts';
import { enqueueIdle, enqueuePush } from './push.ts';
import { kingdomUpkeep, scheduleDesertion, scheduleStarvation } from './upkeep.ts';

export const BUILD_COMPLETE_EVENT = 'build_complete';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const ms = (d: Date | string | null): number | null => (d === null ? null : new Date(d).getTime());

// ----------------------------------------------------------------------------------------------
// Stockpile persistence
// ----------------------------------------------------------------------------------------------

export type StockRow = Record<string, number | Date | string | null>;

export const STOCK_COLUMNS = STOCK_RESOURCES.flatMap((r) => [
  `${r}_amount`,
  `${r}_rate_per_hour`,
  `${r}_cap`,
]).join(', ');

const stockSql = (lock: string) =>
  `select ${STOCK_COLUMNS}, resources_updated_at from kingdoms where id = $1${lock}`;
/** To look at only: whoever changes it takes `lockStock`. */
export async function stockOf(q: Queryable, kingdomId: string): Promise<Stockpile> {
  const [row] = await q.query<StockRow>(stockSql(''), [kingdomId]);
  if (!row) throw new ApiError(404, 'not_found');
  return stockFromRow(row);
}
export async function lockStock(tx: Queryable, kingdomId: string): Promise<Stockpile> {
  const [row] = await tx.query<StockRow>(stockSql(' for update'), [kingdomId]);
  if (!row) throw new ApiError(404, 'not_found');
  return stockFromRow(row);
}

export function stockFromRow(row: StockRow): Stockpile {
  const updatedAt = ms(row.resources_updated_at as Date) ?? 0;
  const out = {} as Record<StockResource, Stockpile[StockResource]>;
  for (const r of STOCK_RESOURCES) {
    out[r] = {
      amount: Number(row[`${r}_amount`]),
      ratePerHour: Number(row[`${r}_rate_per_hour`]),
      cap: Number(row[`${r}_cap`]),
      updatedAt,
    };
  }
  return out;
}

export async function writeStock(tx: Queryable, kingdomId: string, stock: Stockpile): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [kingdomId];
  for (const r of STOCK_RESOURCES) {
    params.push(stock[r].amount, stock[r].ratePerHour, stock[r].cap);
    const n = params.length;
    sets.push(`${r}_amount = $${n - 2}, ${r}_rate_per_hour = $${n - 1}, ${r}_cap = $${n}`);
  }
  params.push(iso(Math.max(...STOCK_RESOURCES.map((r) => stock[r].updatedAt))));
  await tx.query(
    `update kingdoms set ${sets.join(', ')}, resources_updated_at = $${params.length} where id = $1`,
    params,
  );
}

// ----------------------------------------------------------------------------------------------
// Production
// ----------------------------------------------------------------------------------------------

/** The kingdom's regions with their sites and slots, plus the season's roads, for `kingdomEconomy`. */
export async function economyInput(
  db: Queryable,
  kingdomId: string,
  now?: UtcMillis,
): Promise<{
  kingdomId: string;
  capitalId: string | null;
  regions: EconomyRegionInput[];
  roads: [string, string][];
  now?: UtcMillis;
}> {
  const [k] = await db.query<{ season_id: string; capital_region_id: string | null }>(
    'select season_id, capital_region_id from kingdoms where id = $1',
    [kingdomId],
  );
  if (!k) throw new ApiError(404, 'not_found');
  const regions = await db.query<{ id: string; stabilizing_until: Date | null }>(
    'select id, stabilizing_until from regions where owner_kingdom_id = $1',
    [kingdomId],
  );
  const ids = regions.map((r) => r.id);
  const sites = await db.query<{ region_id: string; kind: MapSiteKind; stars: number; level: number }>(
    'select region_id, kind, stars, level from region_sites where region_id = any($1::uuid[])',
    [ids],
  );
  const slots = await db.query<{ region_id: string; building: string | null; level: number }>(
    'select region_id, building, level from region_slots where region_id = any($1::uuid[])',
    [ids],
  );
  const roads = await db.query<{ region_a: string; region_b: string }>(
    'select region_a, region_b from region_adjacency where season_id = $1',
    [k.season_id],
  );
  return {
    kingdomId,
    capitalId: k.capital_region_id,
    ...(now === undefined ? {} : { now }),
    regions: regions.map(({ id, stabilizing_until }) => ({
      id,
      ownerId: kingdomId,
      stabilizingUntil: stabilizing_until ? stabilizing_until.getTime() : null,
      sites: sites.filter((s) => s.region_id === id),
      slots: slots.filter((s) => s.region_id === id),
    })),
    roads: roads.map((r) => [r.region_a, r.region_b]),
  };
}

/** Settles the stockpile, then writes the production rate and cap the kingdom's land gives now. */
export async function recomputeEconomy(
  tx: Queryable,
  kingdomId: string,
  now: UtcMillis,
): Promise<KingdomEconomy> {
  const stock = await lockStock(tx, kingdomId);
  const decree = await decreeForKingdom(tx, kingdomId, now);
  const clock = await kingdomClock(tx, kingdomId);
  const eco = kingdomEconomy({
    ...(await economyInput(tx, kingdomId, now)),
    decree,
    capPace: clock.paced ? clock.speed : 1,
    active: await kingdomIsActive(tx, kingdomId),
  });
  // The stored rate is production − soldiers' upkeep; the cap still follows production (GDD §5, §7).
  // A fast test season runs its rates faster in real time while its cap stays in units; a paced season's cap
  // follows the real rate, so it always holds 12 real hours (time/clock.ts).
  const perGameHour = netRate(eco.ratePerHour, await kingdomUpkeep(tx, kingdomId, decree));
  const perRealHour = Object.fromEntries(
    Object.entries(perGameHour).map(([r, v]) => [r, realRate(clock, v as number)]),
  ) as typeof perGameHour;
  const next = retuneStock(stock, perRealHour, eco.cap, now);
  await writeStock(tx, kingdomId, next);
  await scheduleStarvation(tx, kingdomId, next, now);
  await scheduleDesertion(tx, kingdomId, next, now);
  return eco;
}

/**
 * Day one (GDD §4): the capital's sites start built, the capital has its free wall (fort level 1 in its first
 * slot), and the stockpile starts full enough for the first orders. Call once per kingdom at season start.
 */
export async function startKingdomEconomy(
  tx: Queryable,
  kingdomId: string,
  capitalId: string,
  now: UtcMillis,
): Promise<void> {
  await tx.query('update region_sites set level = $2 where region_id = $1', [
    capitalId,
    ECONOMY_START.capitalSiteLevel,
  ]);
  await tx.query(
    `update region_slots set building = 'fort', level = $2
     where id = (select id from region_slots where region_id = $1 order by position limit 1)`,
    [capitalId, ECONOMY_START.capitalFortLevel],
  );
  const s = ECONOMY_START.stockpile;
  await tx.query(
    `update kingdoms set food_amount = $2, wood_amount = $3, stone_amount = $4, iron_amount = $5,
       gold_amount = $6, resources_updated_at = $7 where id = $1`,
    [kingdomId, s.food, s.wood, s.stone, s.iron, s.gold, iso(now)],
  );
  await recomputeEconomy(tx, kingdomId, now);
}

// ----------------------------------------------------------------------------------------------
// Queue
// ----------------------------------------------------------------------------------------------

interface QueueRow {
  id: string;
  kingdom_id: string;
  site_id: string | null;
  slot_id: string | null;
  building: string | null;
  target_level: number;
  lane: BuildLane;
  status: 'queued' | 'in_progress';
  position: number | null;
  cost_paid: StockCost;
  started_at: Date | null;
  completes_at: Date | null;
  scheduled_event_id: string | null;
  decree_multiplier: number;
}

function entryDuration(
  row: Pick<QueueRow, 'building' | 'target_level' | 'decree_multiplier'>,
  clock: SeasonClock,
): number {
  return realMs(
    clock,
    row.decree_multiplier *
      (row.building && isSlotBuilding(row.building)
        ? slotBuildMs(row.building, row.target_level)
        : siteBuildMs(row.target_level)),
  );
}

/** Starts a queue entry at `at`: in progress, with its completion scheduled. */
async function startEntry(tx: Queryable, entry: QueueRow, at: UtcMillis): Promise<void> {
  const completes = at + entryDuration(entry, await kingdomClock(tx, entry.kingdom_id));
  const [k] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    entry.kingdom_id,
  ]);
  const [ev] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      k?.season_id,
      BUILD_COMPLETE_EVENT,
      JSON.stringify({ kingdomId: entry.kingdom_id, entryId: entry.id }),
      iso(completes),
      `build:${entry.id}`,
    ],
  );
  await tx.query(
    `update build_queue set status = 'in_progress', position = null, started_at = $2, completes_at = $3,
       scheduled_event_id = $4 where id = $1`,
    [entry.id, iso(at), iso(completes), ev?.id],
  );
}

/** Fills free running places in a lane from its waiting entries, then renumbers what still waits. */
export async function advanceLane(
  tx: Queryable,
  kingdomId: string,
  lane: BuildLane,
  at: UtcMillis,
): Promise<void> {
  const [load] = await tx.query<{ n: number }>(
    `select count(*)::int as n from build_queue where kingdom_id = $1 and lane = $2 and status = 'in_progress'`,
    [kingdomId, lane],
  );
  const free = BUILD_LANES[lane].active - (load?.n ?? 0);
  if (free > 0) {
    const next = await tx.query<QueueRow>(
      `select * from build_queue where kingdom_id = $1 and lane = $2 and status = 'queued'
       order by position, created_at limit $3`,
      [kingdomId, lane, free],
    );
    for (const e of next) await startEntry(tx, e, at);
  }
  await tx.query(
    `update build_queue q set position = r.n from (
       select id, row_number() over (order by position, created_at) as n from build_queue
       where kingdom_id = $1 and lane = $2 and status = 'queued') r
     where q.id = r.id`,
    [kingdomId, lane],
  );
}

async function laneLoads(tx: Queryable, kingdomId: string) {
  const rows = await tx.query<{ lane: BuildLane; status: string; n: number }>(
    `select lane, status, count(*)::int as n from build_queue
     where kingdom_id = $1 and status in ('queued', 'in_progress') group by lane, status`,
    [kingdomId],
  );
  const get = (lane: BuildLane, status: string) =>
    rows.find((r) => r.lane === lane && r.status === status)?.n ?? 0;
  return {
    main: { active: get('main', 'in_progress'), queued: get('main', 'queued') },
    capital: { active: get('capital', 'in_progress'), queued: get('capital', 'queued') },
  };
}

// ----------------------------------------------------------------------------------------------
// Commands
// ----------------------------------------------------------------------------------------------

export type BuildOrder =
  | { command: 'build_site'; regionId: string; position: number }
  | { command: 'build_slot'; regionId: string; position: number; building: string }
  | { command: 'upgrade'; regionId: string; target: 'site' | 'slot'; position: number };

const REFUSAL_STATUS: Record<string, number> = { site_not_found: 404, site_not_yours: 403 };

/** Validates against the shared rules, pays, and queues or starts the build. */
export async function orderBuild(
  db: Db,
  kingdomId: string,
  order: BuildOrder,
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const stock = await lockStock(tx, kingdomId);
    const [k] = await tx.query<{ season_id: string; capital_region_id: string | null }>(
      'select season_id, capital_region_id from kingdoms where id = $1',
      [kingdomId],
    );
    const [region] = await tx.query<{ id: string; owner_kingdom_id: string | null }>(
      'select id, owner_kingdom_id from regions where id = $1 and season_id = $2',
      [order.regionId, k?.season_id],
    );
    if (!region) throw new ApiError(404, 'site_not_found');
    const onSite = order.command === 'build_site' || (order.command === 'upgrade' && order.target === 'site');
    const [site] = onSite
      ? await tx.query<{ id: string; kind: MapSiteKind; level: number }>(
          'select id, kind, level from region_sites where region_id = $1 and position = $2',
          [region.id, order.position],
        )
      : [];
    const [slot] = onSite
      ? []
      : await tx.query<{ id: string; building: string | null; level: number }>(
          'select id, building, level from region_slots where region_id = $1 and position = $2',
          [region.id, order.position],
        );
    const targetId = site?.id ?? slot?.id ?? null;
    const busy = targetId
      ? await tx.query(
          `select 1 from build_queue where (site_id = $1 or slot_id = $1) and status in ('queued', 'in_progress')`,
          [targetId],
        )
      : [];
    const others = await tx.query<{ building: string }>(
      `select building from region_slots where region_id = $1 and position <> $2 and building is not null
       union all
       select q.building from build_queue q join region_slots s on s.id = q.slot_id
       where s.region_id = $1 and s.position <> $2 and q.status in ('queued', 'in_progress')`,
      [region.id, onSite ? -1 : order.position],
    );
    const plan = planRegionBuild({
      command: order.command,
      regionOwned: region.owner_kingdom_id === kingdomId,
      isCapital: region.id === k?.capital_region_id,
      target: site
        ? { kind: 'site', siteKind: site.kind, level: site.level }
        : slot
          ? { kind: 'slot', building: slot.building, level: slot.level }
          : null,
      ...(order.command === 'build_slot' ? { building: order.building } : {}),
      otherSlotBuildings: others.map((o) => o.building),
      targetBusy: busy.length > 0,
      lanes: await laneLoads(tx, kingdomId),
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
    const spent = spendStock(stock, plan.cost, now);
    await writeStock(tx, kingdomId, spent);
    await scheduleStarvation(tx, kingdomId, spent, now);
    await scheduleDesertion(tx, kingdomId, spent, now);

    const loads = await laneLoads(tx, kingdomId);
    const [entry] = await tx.query<{ id: string }>(
      `insert into build_queue (kingdom_id, site_id, slot_id, building, target_level, lane, status, position, cost_paid, decree_multiplier)
       values ($1, $2, $3, $4, $5, $6, 'queued', $7, $8, $9) returning id`,
      [
        kingdomId,
        site?.id ?? null,
        slot?.id ?? null,
        plan.building,
        plan.targetLevel,
        plan.lane,
        loads[plan.lane].queued + 1,
        JSON.stringify(plan.cost),
        decreeMultiplier(await decreeForKingdom(tx, kingdomId, now), 'build'),
      ],
    );
    if (!entry) throw new Error('build_queue insert returned no row');
    if (plan.startsNow) await advanceLane(tx, kingdomId, plan.lane, now);
  });
}

/** Cancels a waiting or running order: full refund while waiting, half once started (GDD §6, decisions.md). */
export async function cancelBuild(db: Db, kingdomId: string, entryId: string, now: UtcMillis): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const stock = await lockStock(tx, kingdomId);
    const [entry] = await tx.query<QueueRow & { status: string }>(
      'select * from build_queue where id = $1 and kingdom_id = $2 for update',
      [entryId, kingdomId],
    );
    if (!entry) throw new ApiError(404, 'not_found');
    if (entry.status !== 'queued' && entry.status !== 'in_progress')
      throw new ApiError(409, 'order_finished');
    await writeStock(tx, kingdomId, addStock(stock, buildRefund(entry.cost_paid, entry.status), now));
    if (entry.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [entry.scheduled_event_id],
      );
    }
    await tx.query(`update build_queue set status = 'cancelled', position = null where id = $1`, [entryId]);
    await advanceLane(tx, kingdomId, entry.lane, now);
  });
}

/** Pulls a slot building down at once, with no refund (owner decision 2026-12-16). Rules: `demolishRefusal`. */
export async function demolishSlot(
  db: Db,
  kingdomId: string,
  target: { regionId: string; position: number },
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    await lockStock(tx, kingdomId);
    const [region] = await tx.query<{ id: string; owner_kingdom_id: string | null }>(
      `select r.id, r.owner_kingdom_id from regions r join kingdoms k on k.season_id = r.season_id
       where r.id = $1 and k.id = $2`,
      [target.regionId, kingdomId],
    );
    if (!region) throw new ApiError(404, 'site_not_found');
    const [slot] = await tx.query<{ id: string; building: string | null }>(
      'select id, building from region_slots where region_id = $1 and position = $2 for update',
      [region.id, target.position],
    );
    const orders = await tx.query(
      `select 1 from build_queue where slot_id = $1 and status in ('queued', 'in_progress')
       union all
       select 1 from training_queue where region_id = $2 and $3 and status in ('queued', 'in_progress')`,
      [slot?.id ?? null, region.id, slot?.building === 'barracks'],
    );
    const attackers = await tx.query(
      `select 1 from armies where target_region_id = $1 and status = 'marching' and kingdom_id <> $2
         and warned_at is not null limit 1`,
      [region.id, kingdomId],
    );
    const refusal = demolishRefusal({
      regionOwned: region.owner_kingdom_id === kingdomId,
      slot: slot ?? null,
      busy: orders.length > 0,
      underAttack: attackers.length > 0,
    });
    if (refusal) throw new ApiError(REFUSAL_STATUS[refusal] ?? 409, refusal);
    await tx.query('update region_slots set building = null, level = 0, burned_at = null where id = $1', [
      slot?.id,
    ]);
    await recomputeEconomy(tx, kingdomId, now);
  });
}

/** Cancels waiting/running build_queue entries for one site or slot, refunding and advancing each lane. */
export async function cancelBuildsForTarget(
  tx: Queryable,
  target: { siteId: string } | { slotId: string },
  at: UtcMillis,
): Promise<void> {
  const rows = await tx.query<QueueRow>(
    'siteId' in target
      ? `select * from build_queue where site_id = $1 and status in ('queued', 'in_progress') for update`
      : `select * from build_queue where slot_id = $1 and status in ('queued', 'in_progress') for update`,
    ['siteId' in target ? target.siteId : target.slotId],
  );
  for (const e of rows) {
    if (e.scheduled_event_id) {
      await tx.query(
        `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending'`,
        [e.scheduled_event_id],
      );
    }
    await tx.query(`update build_queue set status = 'cancelled', position = null where id = $1`, [e.id]);
    const stock = await lockStock(tx, e.kingdom_id);
    await writeStock(tx, e.kingdom_id, addStock(stock, buildRefund(e.cost_paid, e.status), at));
    await advanceLane(tx, e.kingdom_id, e.lane, at);
  }
}

/** Worker handler: the build finished at `firesAt`. Idempotent: a done or cancelled entry is left alone. */
export async function completeBuild(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const entryId = typeof payload.entryId === 'string' ? payload.entryId : null;
  if (!entryId) throw new Error('build_complete: payload has no entryId');
  const [entry] = await tx.query<QueueRow>(
    `select * from build_queue where id = $1 and status = 'in_progress' for update`,
    [entryId],
  );
  if (!entry) return;
  let region: { id: string; name: string; owner_kingdom_id: string | null } | undefined;
  let name: string;
  if (entry.site_id) {
    const [s] = await tx.query<{ region_id: string; kind: MapSiteKind }>(
      'update region_sites set level = $2 where id = $1 returning region_id, kind',
      [entry.site_id, entry.target_level],
    );
    name = s ? SITE_BUILDINGS[s.kind].nameAr : '';
    [region] = await tx.query('select id, name, owner_kingdom_id from regions where id = $1', [s?.region_id]);
  } else {
    const [s] = await tx.query<{ region_id: string }>(
      'update region_slots set building = $2, level = $3 where id = $1 returning region_id',
      [entry.slot_id, entry.building, entry.target_level],
    );
    name = entry.building && isSlotBuilding(entry.building) ? SLOT_BUILDING_DEFS[entry.building].nameAr : '';
    [region] = await tx.query('select id, name, owner_kingdom_id from regions where id = $1', [s?.region_id]);
  }
  await tx.query(`update build_queue set status = 'done', position = null where id = $1`, [entryId]);
  await advanceLane(tx, entry.kingdom_id, entry.lane, firesAt);
  await recomputeEconomy(tx, entry.kingdom_id, firesAt);

  const [k] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    entry.kingdom_id,
  ]);
  if (k) {
    await enqueuePush(tx, k.player_id, {
      kind: 'build',
      title: 'البنا خلص',
      body: `${name} مستوى ${entry.target_level} في ${region?.name ?? ''}`.trim(),
      url: '/',
    });
    await enqueueIdle(tx, k.player_id, entry.kingdom_id);
  }
}

// ----------------------------------------------------------------------------------------------
// Owner-only view
// ----------------------------------------------------------------------------------------------

export async function readEconomy(db: Queryable, kingdomId: string): Promise<KingdomEconomyView> {
  const [row] = await db.query<StockRow & { ends_at: Date | null }>(
    `select ${STOCK_COLUMNS}, resources_updated_at,
       (select ends_at from seasons where id = kingdoms.season_id) as ends_at
     from kingdoms where id = $1`,
    [kingdomId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  const stock = stockFromRow(row);
  const clock = await kingdomClock(db, kingdomId);
  const rows = await db.query<
    QueueRow & { region_id: string; position_in_region: number; site_kind: MapSiteKind | null }
  >(
    `select q.*, coalesce(si.region_id, sl.region_id) as region_id,
       coalesce(si.position, sl.position) as position_in_region, si.kind as site_kind
     from build_queue q
     left join region_sites si on si.id = q.site_id
     left join region_slots sl on sl.id = q.slot_id
     where q.kingdom_id = $1 and q.status in ('queued', 'in_progress')
     order by q.lane, (q.status = 'in_progress') desc, q.completes_at, q.position`,
    [kingdomId],
  );
  const queue: BuildQueueEntryView[] = rows.map((q) => ({
    id: q.id,
    regionId: q.region_id,
    target: q.site_id ? 'site' : 'slot',
    position: q.position_in_region,
    building: (q.site_kind ?? q.building) as BuildQueueEntryView['building'],
    targetLevel: q.target_level,
    lane: q.lane,
    status: q.status,
    queuePosition: q.status === 'queued' ? q.position : null,
    startedAt: ms(q.started_at),
    completesAt: ms(q.completes_at),
    durationMs:
      q.started_at && q.completes_at
        ? q.completes_at.getTime() - q.started_at.getTime()
        : entryDuration(q, clock),
    costPaid: q.cost_paid,
  }));
  const lanes = {} as KingdomEconomyView['lanes'];
  for (const lane of ['main', 'capital'] as const) {
    lanes[lane] = {
      active: queue.filter((q) => q.lane === lane && q.status === 'in_progress').length,
      queued: queue.filter((q) => q.lane === lane && q.status === 'queued').length,
      maxActive: BUILD_LANES[lane].active,
      maxQueued: BUILD_LANES[lane].queued,
    };
  }
  const out = {} as KingdomEconomyView['stock'];
  for (const r of STOCK_RESOURCES)
    out[r] = { amount: stock[r].amount, ratePerHour: stock[r].ratePerHour, cap: stock[r].cap };
  const trainRows = await db.query<{
    id: string;
    region_id: string;
    unit_type: V2Unit;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    started_at: Date | null;
    completes_at: Date | null;
    cost_paid: StockCost;
    level: number | null;
    decree_multiplier: number;
  }>(
    `select t.id, t.region_id, t.unit_type, t.count, t.status, t.position, t.started_at, t.completes_at,
       t.cost_paid, t.decree_multiplier,
       (select s.level from region_slots s where s.region_id = t.region_id and s.building = 'barracks') as level
     from training_queue t where t.kingdom_id = $1 and t.status in ('queued', 'in_progress')
     order by t.region_id, (t.status = 'in_progress') desc, t.position, t.created_at`,
    [kingdomId],
  );
  const factors = await trainFactors(
    db,
    kingdomId,
    trainRows.map((t) => t.region_id),
  );
  const training: TrainingEntryView[] = trainRows.map((t) => ({
    id: t.id,
    regionId: t.region_id,
    unit: t.unit_type,
    count: t.count,
    status: t.status,
    queuePosition: t.status === 'queued' ? t.position : null,
    startedAt: ms(t.started_at),
    completesAt: ms(t.completes_at),
    durationMs:
      t.started_at && t.completes_at
        ? t.completes_at.getTime() - t.started_at.getTime()
        : realMs(
            clock,
            trainMs(t.unit_type, t.count, t.level ?? 1) *
              (factors.get(t.region_id) ?? 1) *
              t.decree_multiplier,
          ),
    costPaid: t.cost_paid,
  }));
  const moveRows = await db.query<{
    id: string;
    from_region_id: string;
    to_region_id: string;
    units: GarrisonMoveView['units'];
    departs_at: Date;
    arrives_at: Date;
  }>(
    // The same walking troops `regionLoadV6` counts, so the client's free room is the server's.
    `select a.id, a.origin_region_id as from_region_id, a.target_region_id as to_region_id,
       jsonb_object_agg(u.unit_type, u.count) as units, a.departs_at, a.arrives_at
     from armies a
     join army_units u on u.army_id = a.id and u.count > 0
     join regions r on r.id = a.target_region_id and r.owner_kingdom_id = a.kingdom_id
     where a.kingdom_id = $1 and a.status = 'moving'
     group by a.id order by a.arrives_at`,
    [kingdomId],
  );
  const moves: GarrisonMoveView[] = moveRows.map((m) => ({
    id: m.id,
    fromRegionId: m.from_region_id,
    toRegionId: m.to_region_id,
    units: m.units,
    departsAt: m.departs_at.getTime(),
    arrivesAt: m.arrives_at.getTime(),
  }));
  const away = await db.query<{ region_id: string; units: Record<string, number> }>(
    "select region_id, units from expeditions where kingdom_id = $1 and status = 'away'",
    [kingdomId],
  );
  return {
    updatedAt: stock.food.updatedAt,
    productionEndsAt: ms(row.ends_at),
    stock: out,
    queue,
    lanes,
    upkeep: await kingdomUpkeep(db, kingdomId, await decreeForKingdom(db, kingdomId, stock.food.updatedAt)),
    training,
    moves,
    ...(away.length
      ? {
          reserved: Object.fromEntries(
            away.map((e) => [e.region_id, Object.values(e.units).reduce((n, x) => n + x, 0)]),
          ),
        }
      : {}),
  };
}
