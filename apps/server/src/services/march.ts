/**
 * Marches and battles (GDD §3, §7, §8, step 9). The rules live in `@mamalik/shared` (march/march.ts); this file
 * persists. Legacy seasons use travel-based warnings; staged clash seasons warn immediately and settle
 * at 21:00 in the journal transaction. The server runs the sim with a fresh secret seed at settlement.
 *
 * Scheduled events (all idempotent, payload `{ armyId, kingdomId, otherKingdomId? }`):
 *  - `army_warning`   push to the defender and make the army visible to them.
 *  - `army_arrives`   fight, apply the outcome, send survivors home (or garrison the conquered region).
 *  - `army_returns`   survivors rejoin the home garrison, loot joins the stockpile.
 *  - `region_stabilized`  the half-output period after an occupation ends: re-price the kingdom's economy.
 */
import {
  ARENA_TERRAIN,
  MARCH_RULES,
  STOCK_RESOURCES,
  addStock,
  afterFight,
  armyPositionAt,
  armyTotal,
  buildRefund,
  carryCapacity,
  droppedLevel,
  dominantArmyUnit,
  expandTemplate,
  findRoute,
  lootPlan,
  legEndsAt,
  pathHours,
  planMarchGoal,
  planDailyClash,
  planMarchTimes,
  recallPlan,
  returnArrival,
  roundArmySize,
  sizeBucket,
  simulateBattle,
  spendStock,
  stabilizingUntil,
  stockAt,
  survivorsOf,
  validateFormation,
  warningMessage,
  type FormationCell,
  type MapArmyView,
  type MapWarningView,
  type SimCounts,
  type SimUnit,
  type PreviewMarchCommand,
  type StartMarchCommand,
  type TemplateCell,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { newSeed, recordBattle } from './battles.ts';
import { advanceLane, lockStock, recomputeEconomy, writeStock } from './build.ts';
import { resolveArmyAttack, resolveRegionDefence } from './formations.ts';
import { addInbox, resolveWarning } from './inbox.ts';
import { seasonBattleSim, seasonClock, seasonClashClock } from './clock.ts';
import { enqueuePush } from './push.ts';

export const ARMY_WARNING_EVENT = 'army_warning';
export const ARMY_ARRIVES_EVENT = 'army_arrives';
export const ARMY_RETURNS_EVENT = 'army_returns';
export const REGION_STABILIZED_EVENT = 'region_stabilized';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface ArmyRow {
  id: string;
  season_id: string;
  kingdom_id: string;
  status: 'marching' | 'returning' | 'done';
  goal: 'occupy' | 'raid';
  raid_action: 'loot' | 'burn' | null;
  raid_target: { type: 'site' | 'slot'; position: number } | null;
  origin_region_id: string;
  target_region_id: string;
  path: string[];
  departs_at: Date;
  arrives_at: Date;
  warned_at: Date | null;
  start_fraction: number;
  cargo: Record<string, number>;
}

const lockArmy = async (tx: Queryable, id: string): Promise<ArmyRow | undefined> =>
  (await tx.query<ArmyRow>('select * from armies where id = $1 for update', [id]))[0];

async function armyUnits(q: Queryable, armyId: string): Promise<SimCounts> {
  const rows = await q.query<{ unit_type: SimUnit; count: number }>(
    'select unit_type, count from army_units where army_id = $1 and count > 0',
    [armyId],
  );
  return Object.fromEntries(rows.map((r) => [r.unit_type, r.count])) as SimCounts;
}

async function setArmyUnits(tx: Queryable, armyId: string, units: SimCounts): Promise<void> {
  await tx.query('delete from army_units where army_id = $1', [armyId]);
  for (const [u, n] of Object.entries(units))
    if (n)
      await tx.query('insert into army_units (army_id, unit_type, count) values ($1, $2, $3)', [
        armyId,
        u,
        n,
      ]);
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

async function replaceGarrison(tx: Queryable, regionId: string, units: SimCounts, at: UtcMillis) {
  await tx.query('delete from garrisons where region_id = $1', [regionId]);
  await addToGarrison(tx, regionId, units, at);
}

async function garrisonOf(q: Queryable, regionId: string): Promise<SimCounts> {
  const rows = await q.query<{ unit_type: SimUnit; count: number }>(
    'select unit_type, count from garrisons where region_id = $1 and count > 0',
    [regionId],
  );
  return Object.fromEntries(rows.map((r) => [r.unit_type, r.count])) as SimCounts;
}

const playerOf = async (q: Queryable, kingdomId: string | null): Promise<string | null> =>
  kingdomId
    ? ((await q.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [kingdomId]))[0]
        ?.player_id ?? null)
    : null;

const regionNameOf = async (q: Queryable, id: string): Promise<string> =>
  (await q.query<{ name: string }>('select name from regions where id = $1', [id]))[0]?.name ?? '';

async function schedule(
  tx: Queryable,
  seasonId: string,
  type: string,
  payload: Record<string, unknown>,
  at: UtcMillis,
  key: string,
): Promise<string | null> {
  const [ev] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3, $4, $5) on conflict (idempotency_key) do nothing returning id`,
    [seasonId, type, JSON.stringify(payload), iso(at), key],
  );
  return ev?.id ?? null;
}

/** Cumulative route hours (speed 1) at each node of `path`, from the regions' terrain and the roads. */
async function cumulativeHours(q: Queryable, seasonId: string, path: readonly string[]): Promise<number[]> {
  const regions = await q.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where id = any($1::uuid[])',
    [[...path]],
  );
  const edges = await q.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [seasonId],
  );
  return pathHours(
    regions,
    edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
    path,
  );
}

// ----------------------------------------------------------------------------------------------
// march
// ----------------------------------------------------------------------------------------------

export interface MarchStarted {
  armyId: string;
  path: string[];
  departsAt: number;
  arrivesAt: number;
  warnAt: number | null;
}

export interface MarchPreview {
  path: string[];
  arrivesAt: number;
  /** Hours the night truce adds to the walk (0 when it does not get in the way). */
  truceHours: number;
}

/** What the march screen shows before "ابعت الجيش": the road and the arrival, truce included. Writes nothing. */
export async function previewMarch(
  db: Queryable,
  kingdomId: string,
  cmd: PreviewMarchCommand,
  now: UtcMillis,
): Promise<MarchPreview> {
  const [k] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (!k) throw new ApiError(404, 'not_found');
  const regions = await db.query<{ id: string; terrain: TerrainId; owner_kingdom_id: string | null }>(
    `select id, terrain, owner_kingdom_id from regions
     where season_id = $1 and (owner_kingdom_id = $2 or id = $3 or id = $4)`,
    [k.season_id, kingdomId, cmd.targetRegionId, cmd.fromRegionId],
  );
  const from = regions.find((r) => r.id === cmd.fromRegionId);
  if (!from || !regions.some((r) => r.id === cmd.targetRegionId)) throw new ApiError(404, 'region_not_found');
  if (from.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');
  const units = Object.fromEntries(Object.entries(cmd.units).filter(([, n]) => (n ?? 0) > 0)) as SimCounts;
  if (armyTotal(units) <= 0) throw new ApiError(409, 'bad_units');
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [k.season_id],
  );
  const clash = await seasonClashClock(db, k.season_id);
  const route = findRoute(
    regions,
    edges
      .filter(
        (e) =>
          !clash ||
          (e.region_a === from.id && e.region_b === cmd.targetRegionId) ||
          (e.region_b === from.id && e.region_a === cmd.targetRegionId),
      )
      .map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
    from.id,
    cmd.targetRegionId,
  );
  if (!route) throw new ApiError(409, 'no_road');
  if (clash) {
    if (route.path.length !== 2) throw new ApiError(409, 'no_road');
    const times = planDailyClash(now, clash);
    if (clash.endsAt !== null && times.arrivesAt >= clash.endsAt) throw new ApiError(409, 'season_closed');
    return { path: route.path, arrivesAt: times.arrivesAt, truceHours: 0 };
  }
  const clock = await seasonClock(db, k.season_id);
  const times = planMarchTimes(now, route.hours, units, clock);
  const plain = now + (times.travelHours * 3_600_000) / clock.speed;
  return {
    path: route.path,
    arrivesAt: times.arrivesAt,
    truceHours: Math.max(0, Math.round(((times.arrivesAt - plain) / 3_600_000) * 10) / 10),
  };
}

/** The command: units leave the garrison at once and walk to the target. */
export async function startMarch(
  db: Db,
  kingdomId: string,
  cmd: StartMarchCommand,
  now: UtcMillis,
): Promise<MarchStarted> {
  return db.transaction(async (tx) => {
    const [k] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
      kingdomId,
    ]);
    if (!k) throw new ApiError(404, 'not_found');
    const regions = await tx.query<{
      id: string;
      terrain: TerrainId;
      owner_kingdom_id: string | null;
      is_capital: boolean;
    }>(
      `select r.id, r.terrain, r.owner_kingdom_id,
              exists(select 1 from kingdoms c where c.capital_region_id = r.id) as is_capital
       from regions r where r.season_id = $1 and (r.owner_kingdom_id = $2 or r.id = $3 or r.id = $4)`,
      [k.season_id, kingdomId, cmd.targetRegionId, cmd.fromRegionId],
    );
    const from = regions.find((r) => r.id === cmd.fromRegionId);
    const target = regions.find((r) => r.id === cmd.targetRegionId);
    if (!from || !target) throw new ApiError(404, 'region_not_found');
    if (from.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');

    const goalProblem = planMarchGoal({
      goal: cmd.goal,
      raidAction: cmd.raidAction,
      hasBurnTarget: Boolean(cmd.burnTarget),
      targetOwnerId: target.owner_kingdom_id,
      targetIsCapital: target.is_capital,
      myKingdomId: kingdomId,
    });
    if (goalProblem) throw new ApiError(409, goalProblem);

    const units = Object.fromEntries(Object.entries(cmd.units).filter(([, n]) => (n ?? 0) > 0)) as SimCounts;
    if (armyTotal(units) <= 0) throw new ApiError(409, 'bad_units');
    const have = await tx.query<{ unit_type: SimUnit; count: number }>(
      'select unit_type, count from garrisons where region_id = $1 for update',
      [from.id],
    );
    const available = Object.fromEntries(have.map((g) => [g.unit_type, g.count])) as SimCounts;
    for (const [u, n] of Object.entries(units))
      if ((n ?? 0) > (available[u as SimUnit] ?? 0)) throw new ApiError(409, 'not_enough_troops');
    const [busy] = await tx.query<{ n: number }>(
      `select count(*)::int as n from armies where kingdom_id = $1 and status in ('marching', 'returning')`,
      [kingdomId],
    );
    if ((busy?.n ?? 0) >= MARCH_RULES.maxArmies) throw new ApiError(409, 'too_many_armies');

    // The road: adjacent, or a path through own regions (the target is the only foreign stop).
    const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
      'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
      [k.season_id],
    );
    const clash = await seasonClashClock(tx, k.season_id);
    const route = findRoute(
      regions,
      edges
        .filter(
          (e) =>
            !clash ||
            (e.region_a === from.id && e.region_b === target.id) ||
            (e.region_b === from.id && e.region_a === target.id),
        )
        .map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
      from.id,
      target.id,
    );
    if (!route) throw new ApiError(409, 'no_road');
    if (clash && route.path.length !== 2) throw new ApiError(409, 'no_road');

    let burnTarget: { type: 'site' | 'slot'; position: number } | null = null;
    if (cmd.goal === 'raid' && cmd.raidAction === 'burn' && cmd.burnTarget) {
      const table = cmd.burnTarget.type === 'site' ? 'region_sites' : 'region_slots';
      const [exists] = await tx.query(`select 1 from ${table} where region_id = $1 and position = $2`, [
        target.id,
        cmd.burnTarget.position,
      ]);
      if (!exists) throw new ApiError(409, 'burn_target_missing');
      burnTarget = cmd.burnTarget;
    }

    let cells: FormationCell[] | null = null;
    if (cmd.formation && 'templateId' in cmd.formation) {
      const [t] = await tx.query<{ cells: TemplateCell[] }>(
        `select cells from formation_templates where id = $1 and kingdom_id = $2 and kind = 'attack'`,
        [cmd.formation.templateId, kingdomId],
      );
      if (!t) throw new ApiError(409, 'attack_template_not_found');
      cells = expandTemplate(t.cells, units, { kind: 'attack' });
    } else if (cmd.formation) {
      cells = cmd.formation.cells;
    }
    if (cells) {
      const problem = validateFormation({ kind: 'attack', cells, available: units });
      if (problem) throw new ApiError(409, problem);
    }

    const times = clash
      ? planDailyClash(now, clash)
      : planMarchTimes(now, route.hours, units, await seasonClock(tx, k.season_id));
    if (clash && clash.endsAt !== null && times.arrivesAt >= clash.endsAt)
      throw new ApiError(409, 'season_closed');
    const [army] = await tx.query<{ id: string }>(
      `insert into armies (season_id, kingdom_id, status, goal, raid_action, raid_target, origin_region_id,
         target_region_id, path, departs_at, arrives_at)
       values ($1, $2, 'marching', $3, $4, $5::jsonb, $6, $7, $8::jsonb, $9, $10) returning id`,
      [
        k.season_id,
        kingdomId,
        cmd.goal,
        cmd.goal === 'raid' ? (cmd.raidAction ?? null) : null,
        burnTarget ? JSON.stringify(burnTarget) : null,
        from.id,
        target.id,
        JSON.stringify(route.path),
        iso(now),
        iso(times.arrivesAt),
      ],
    );
    if (!army) throw new Error('army insert returned no row');
    await setArmyUnits(tx, army.id, units);
    for (const [u, n] of Object.entries(units))
      await tx.query(
        'update garrisons set count = count - $3, updated_at = $4 where region_id = $1 and unit_type = $2',
        [from.id, u, n, iso(now)],
      );
    if (cells)
      await tx.query(
        `insert into formations (kingdom_id, army_id, cells, updated_at) values ($1, $2, $3::jsonb, $4)`,
        [kingdomId, army.id, JSON.stringify(cells), iso(now)],
      );

    const payload = { armyId: army.id, kingdomId, otherKingdomId: target.owner_kingdom_id };
    const arriveEvent = clash
      ? null
      : await schedule(
          tx,
          k.season_id,
          ARMY_ARRIVES_EVENT,
          payload,
          times.arrivesAt,
          `army_arrives:${army.id}`,
        );
    await tx.query('update armies set scheduled_event_id = $2 where id = $1', [army.id, arriveEvent]);
    let warnAt: number | null = null;
    if (target.owner_kingdom_id) {
      warnAt = times.warnAt;
      if (warnAt <= now) await completeWarningFor(tx, army.id, now);
      else await schedule(tx, k.season_id, ARMY_WARNING_EVENT, payload, warnAt, `army_warning:${army.id}`);
    }
    await recomputeEconomy(tx, kingdomId, now);
    return { armyId: army.id, path: route.path, departsAt: now, arrivesAt: times.arrivesAt, warnAt };
  });
}

// ----------------------------------------------------------------------------------------------
// recall
// ----------------------------------------------------------------------------------------------

const toTimes = (a: ArmyRow) => ({
  path: a.path,
  startFraction: a.start_fraction,
  departsAt: a.departs_at.getTime(),
  arrivesAt: a.arrives_at.getTime(),
});

/** Calls an army still on its outbound road back home. */
export async function recallArmy(
  db: Db,
  kingdomId: string,
  armyId: string,
  now: UtcMillis,
): Promise<{ arrivesAt: number }> {
  return db.transaction(async (tx) => {
    const a = await lockArmy(tx, armyId);
    if (!a || a.kingdom_id !== kingdomId) throw new ApiError(404, 'not_found');
    if (a.status !== 'marching') throw new ApiError(409, 'army_not_recallable');
    const clash = await seasonClashClock(tx, a.season_id);
    if (clash && now >= a.arrives_at.getTime()) throw new ApiError(409, 'army_not_recallable');
    const cum = await cumulativeHours(tx, a.season_id, a.path);
    const clock = await seasonClock(tx, a.season_id);
    const plan = recallPlan(toTimes(a), cum, now, clash ? { ...clock, truce: false } : clock);
    await tx.query(
      `update scheduled_events set status = 'cancelled'
       where status = 'pending' and payload->>'armyId' = $1 and type in ($2, $3)`,
      [a.id, ARMY_ARRIVES_EVENT, ARMY_WARNING_EVENT],
    );
    const ev = await schedule(
      tx,
      a.season_id,
      ARMY_RETURNS_EVENT,
      { armyId: a.id, kingdomId },
      plan.arrivesAt,
      `army_returns:${a.id}`,
    );
    await tx.query(
      `update armies set status = 'returning', path = $2::jsonb, start_fraction = $3, departs_at = $4,
         arrives_at = $5, scheduled_event_id = $6 where id = $1`,
      [a.id, JSON.stringify(plan.path), plan.startFraction, iso(now), iso(plan.arrivesAt), ev],
    );
    return { arrivesAt: plan.arrivesAt };
  });
}

// ----------------------------------------------------------------------------------------------
// warning
// ----------------------------------------------------------------------------------------------

async function completeWarningFor(tx: Queryable, armyId: string, at: UtcMillis): Promise<void> {
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'marching' || a.warned_at) return;
  const [region] = await tx.query<{ name: string; owner_kingdom_id: string | null }>(
    'select name, owner_kingdom_id from regions where id = $1',
    [a.target_region_id],
  );
  await tx.query('update armies set warned_at = $2 where id = $1', [a.id, iso(at)]);
  const defender = region?.owner_kingdom_id;
  if (!defender || defender === a.kingdom_id) return;
  const player = await playerOf(tx, defender);
  if (!player) return;
  const [tower] = await tx.query<{ level: number }>(
    `select level from region_slots where region_id = $1 and building = 'watchtower'`,
    [a.target_region_id],
  );
  const clash = Boolean(await seasonClashClock(tx, a.season_id));
  const msg = warningMessage({
    regionName: region?.name ?? '',
    units: await armyUnits(tx, a.id),
    arrivesAt: a.arrives_at.getTime(),
    now: at,
    watchtowerLevel: tower?.level ?? 0,
    dailyClash: clash,
  });
  await enqueuePush(tx, player, { ...msg, url: '/' });
  const [attacker] = await tx.query<{ name: string }>('select name from kingdoms where id = $1', [
    a.kingdom_id,
  ]);
  await addInbox(
    tx,
    defender,
    'warning',
    a.id,
    {
      armyId: a.id,
      regionName: region?.name ?? '',
      attackerName: attacker?.name ?? '',
      arrivesAt: a.arrives_at.getTime(),
      ...(clash ? { intel: msg.body } : {}),
    },
    at,
  );
}

/** Worker handler: tell the defender. Idempotent (`warned_at`). */
export async function completeWarning(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const armyId = typeof payload.armyId === 'string' ? payload.armyId : null;
  if (!armyId) throw new Error('army_warning: payload has no armyId');
  await completeWarningFor(tx, armyId, firesAt);
}

// ----------------------------------------------------------------------------------------------
// arrival: the battle
// ----------------------------------------------------------------------------------------------

async function cancelBuildsIn(tx: Queryable, regionId: string, at: UtcMillis): Promise<void> {
  const rows = await tx.query<{
    id: string;
    kingdom_id: string;
    lane: 'main' | 'capital';
    status: 'queued' | 'in_progress';
    cost_paid: Record<string, number>;
    scheduled_event_id: string | null;
  }>(
    `update build_queue set status = 'cancelled', position = null
     where status in ('queued', 'in_progress') and (
       site_id in (select id from region_sites where region_id = $1) or
       slot_id in (select id from region_slots where region_id = $1))
     returning id, kingdom_id, lane, status, cost_paid, scheduled_event_id`,
    [regionId],
  );
  // `returning` shows the new status; refund by what the order was doing, which the event tells us.
  for (const e of rows) {
    const [ev] = e.scheduled_event_id
      ? await tx.query<{ status: string }>(
          `update scheduled_events set status = 'cancelled' where id = $1 and status = 'pending' returning status`,
          [e.scheduled_event_id],
        )
      : [];
    const stock = await lockStock(tx, e.kingdom_id);
    await writeStock(
      tx,
      e.kingdom_id,
      addStock(stock, buildRefund(e.cost_paid, ev ? 'in_progress' : 'queued'), at),
    );
    await advanceLane(tx, e.kingdom_id, e.lane, at);
  }
}

/** Occupation (GDD §8): the region changes hands, every building drops a level, 12 h at half output. */
async function occupy(
  tx: Queryable,
  seasonId: string,
  regionId: string,
  by: string,
  survivors: SimCounts,
  at: UtcMillis,
): Promise<void> {
  const until = stabilizingUntil(at, await seasonClock(tx, seasonId));
  await cancelBuildsIn(tx, regionId, at);
  await tx.query('update regions set owner_kingdom_id = $2, stabilizing_until = $3 where id = $1', [
    regionId,
    by,
    iso(until),
  ]);
  await tx.query(
    `update region_slots set building = case when level <= 1 then null else building end,
       level = greatest(level - 1, 0) where region_id = $1 and level > 0`,
    [regionId],
  );
  await tx.query(
    'update region_sites set level = greatest(level - 1, 0) where region_id = $1 and level > 0',
    [regionId],
  );
  await tx.query('delete from formations where region_id = $1', [regionId]);
  await replaceGarrison(tx, regionId, survivors, at);
  await schedule(
    tx,
    seasonId,
    REGION_STABILIZED_EVENT,
    { regionId, kingdomId: by },
    until,
    `region_stabilized:${regionId}:${until}`,
  );
}

/** Burn (GDD §8): one chosen building goes down a level. Returns its id for the replay, or null if nothing stood. */
async function burn(
  tx: Queryable,
  regionId: string,
  target: { type: 'site' | 'slot'; position: number },
  at: UtcMillis,
): Promise<string | null> {
  if (target.type === 'site') {
    const [s] = await tx.query<{ kind: string; level: number }>(
      'select kind, level from region_sites where region_id = $1 and position = $2 for update',
      [regionId, target.position],
    );
    if (!s || s.level <= 0) return null;
    await tx.query(
      'update region_sites set level = $3, burned_at = $4 where region_id = $1 and position = $2',
      [regionId, target.position, droppedLevel(s.level), iso(at)],
    );
    return s.kind;
  }
  const [s] = await tx.query<{ building: string | null; level: number }>(
    'select building, level from region_slots where region_id = $1 and position = $2 for update',
    [regionId, target.position],
  );
  if (!s || s.level <= 0 || !s.building) return null;
  const level = droppedLevel(s.level);
  await tx.query(
    `update region_slots set level = $3, building = $4, burned_at = $5 where region_id = $1 and position = $2`,
    [regionId, target.position, level, level === 0 ? null : s.building, iso(at)],
  );
  return s.building;
}

/** Worker handler: the army reached its target. Idempotent (only a `marching` army fights, once). */
export async function completeArrival(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
  guardRemaining?: Map<string, number>,
): Promise<void> {
  const armyId = typeof payload.armyId === 'string' ? payload.armyId : null;
  if (!armyId) throw new Error('army_arrives: payload has no armyId');
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'marching') return;
  const units = await armyUnits(tx, a.id);
  if (Object.values(units).every((n) => !n)) {
    // Everyone deserted on the road (unpaid wages): nobody arrives, nothing is fought.
    await tx.query(`update armies set status = 'done', finished_at = $2 where id = $1`, [a.id, iso(firesAt)]);
    await recomputeEconomy(tx, a.kingdom_id, firesAt);
    return;
  }
  const [region] = await tx.query<{
    id: string;
    name: string;
    terrain: TerrainId;
    owner_kingdom_id: string | null;
  }>('select id, name, terrain, owner_kingdom_id from regions where id = $1 for update', [
    a.target_region_id,
  ]);
  if (!region) throw new Error('army_arrives: target region vanished');

  // The region became ours meanwhile: no fight, the army just stays there.
  if (region.owner_kingdom_id === a.kingdom_id) {
    await addToGarrison(tx, region.id, units, firesAt);
    await tx.query(`update armies set status = 'done', finished_at = $2 where id = $1`, [a.id, iso(firesAt)]);
    await recomputeEconomy(tx, a.kingdom_id, firesAt);
    return;
  }

  const defenderId = region.owner_kingdom_id;
  const attack = await resolveArmyAttack(tx, a.id);
  const defence = await resolveRegionDefence(tx, region.id, guardRemaining?.get(region.id));
  const seed = newSeed();
  const fought = simulateBattle(
    attack,
    defence.side,
    { terrain: ARENA_TERRAIN[region.terrain], fortLevel: defence.fortLevel, fordKey: region.id },
    seed,
    // Every battle of the season (march, raid, bandits, daily clash) uses the season's ruleset.
    await seasonBattleSim(tx, a.season_id),
  );
  const won = fought.result.winner === 'attacker';
  // Soldiers who never stepped onto the board (left out of the formation) are not lost: they march on.
  const attackerLeft = afterFight(units, fought.result.attacker.start, survivorsOf(fought.result.attacker));
  let defenderLeft = survivorsOf(fought.result.defender);
  if (guardRemaining) {
    // The guard is appended after regular garrison squads (or is the whole defence if empty).
    // Track its actual logged deaths/heals, not a proportional approximation of real levy.
    let guardStart = defence.militia;
    const guardIds = new Set<number>();
    for (const s of [...fought.log.squads].reverse()) {
      if (s.side !== 'defender' || guardStart <= 0) continue;
      guardIds.add(s.id);
      guardStart -= s.size;
    }
    if (guardStart !== 0) throw new Error('daily_clash: guard allocation mismatch');
    let guardAlive = defence.militia;
    for (const round of fought.log.rounds)
      for (const e of round) {
        if (e.t === 'hit' && guardIds.has(e.to)) guardAlive -= e.kill;
        if (e.t === 'heal' && guardIds.has(e.to)) guardAlive += e.back;
      }
    if (guardAlive < 0 || guardAlive > defence.militia)
      throw new Error('daily_clash: invalid guard survivors');
    guardRemaining.set(region.id, guardAlive);
    defenderLeft = { ...defenderLeft, levy: Math.max(0, (defenderLeft.levy ?? 0) - guardAlive) };
  } else if (defence.militia > 0) {
    // The home guard is not a real garrison: only the real levy among the survivors stays (GDD §8).
    const realLevy = (await garrisonOf(tx, region.id)).levy ?? 0;
    const share = realLevy / (realLevy + defence.militia);
    defenderLeft = { ...defenderLeft, levy: Math.floor((defenderLeft.levy ?? 0) * share) };
  }

  // The defender's garrison: whoever did not fight stays, the ones who did are the survivors.
  const garrison = await garrisonOf(tx, region.id);
  const occupied = won && a.goal === 'occupy';
  if (occupied) guardRemaining?.set(region.id, 0);
  const regularFought = guardRemaining
    ? { ...fought.result.defender.start, levy: (fought.result.defender.start.levy ?? 0) - defence.militia }
    : fought.result.defender.start;
  if (!occupied)
    await replaceGarrison(tx, region.id, afterFight(garrison, regularFought, defenderLeft), firesAt);

  const effect: Record<string, unknown> = {};
  let loot: Record<string, number> = {};
  if (won && a.goal === 'raid' && a.raid_action === 'loot' && defenderId) {
    const stock = await lockStock(tx, defenderId);
    loot = { ...lootPlan(stockAt(stock, firesAt), carryCapacity(attackerLeft)) };
    if (Object.keys(loot).length) {
      await writeStock(tx, defenderId, spendStock(stock, loot, firesAt));
      effect.loot = loot;
    }
  }
  if (won && a.goal === 'raid' && a.raid_action === 'burn' && a.raid_target) {
    const burned = await burn(tx, region.id, a.raid_target, firesAt);
    if (burned) effect.burned = burned;
  }
  if (occupied) {
    await occupy(tx, a.season_id, region.id, a.kingdom_id, attackerLeft, firesAt);
    effect.occupied = true;
  }

  const battleId = await recordBattle(tx, {
    seasonId: a.season_id,
    kind: 'march',
    regionId: region.id,
    armyId: a.id,
    attackerKingdomId: a.kingdom_id,
    defenderKingdomId: defenderId,
    goal: a.goal,
    winner: fought.result.winner,
    effect,
    seed,
    log: fought.log,
    foughtAt: firesAt,
  });

  // The army: it stays as the new garrison, goes home with its loot, or is gone.
  await setArmyUnits(tx, a.id, attackerLeft);
  if (occupied || armyTotal(attackerLeft) === 0) {
    await tx.query(`update armies set status = 'done', finished_at = $2, cargo = '{}'::jsonb where id = $1`, [
      a.id,
      iso(firesAt),
    ]);
  } else {
    const clash = await seasonClashClock(tx, a.season_id);
    const back = clash
      ? planDailyClash(a.departs_at.getTime(), clash).returnsAt
      : returnArrival(
          a.departs_at.getTime(),
          a.arrives_at.getTime(),
          firesAt,
          await seasonClock(tx, a.season_id),
        );
    const ev = await schedule(
      tx,
      a.season_id,
      ARMY_RETURNS_EVENT,
      { armyId: a.id, kingdomId: a.kingdom_id },
      back,
      `army_returns:${a.id}`,
    );
    await tx.query(
      `update armies set status = 'returning', path = $2::jsonb, start_fraction = 0, departs_at = $3,
         arrives_at = $4, cargo = $5::jsonb, scheduled_event_id = $6 where id = $1`,
      [a.id, JSON.stringify([...a.path].reverse()), iso(firesAt), iso(back), JSON.stringify(loot), ev],
    );
  }
  await recomputeEconomy(tx, a.kingdom_id, firesAt);
  if (defenderId) await recomputeEconomy(tx, defenderId, firesAt);

  await resolveWarning(tx, a.id, firesAt);
  const names = await tx.query<{ id: string; name: string }>(
    'select id, name from kingdoms where id = any($1::uuid[])',
    [[a.kingdom_id, ...(defenderId ? [defenderId] : [])]],
  );
  const nameOf = (id: string | null) => names.find((n) => n.id === id)?.name ?? null;
  const link = `/?battle=${battleId}`;
  const sides: [string | null, 'attacker' | 'defender'][] = [
    [a.kingdom_id, 'attacker'],
    [defenderId, 'defender'],
  ];
  for (const [kingdom, role] of sides) {
    const player = await playerOf(tx, kingdom);
    if (!player) continue;
    const mine = fought.result.winner === role;
    await addInbox(
      tx,
      kingdom,
      'battle',
      battleId,
      {
        battleId,
        regionId: region.id,
        regionName: region.name,
        role,
        opponentName: role === 'attacker' ? nameOf(defenderId) : nameOf(a.kingdom_id),
        won: mine,
        regionChange: occupied ? (role === 'attacker' ? 'gained' : 'lost') : null,
        ...(effect.loot ? { loot: effect.loot } : {}),
        ...(effect.burned ? { burned: effect.burned } : {}),
      },
      firesAt,
    );
    await enqueuePush(tx, player, {
      title: 'معركة خلصت',
      body: `${mine ? 'كسبت' : 'خسرت'} معركة ${region.name}. اتفرج على الإعادة`,
      url: link,
    });
  }
}

// ----------------------------------------------------------------------------------------------
// return
// ----------------------------------------------------------------------------------------------

/** Worker handler: the survivors are home. Idempotent (only a `returning` army is processed). */
export async function completeReturn(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const armyId = typeof payload.armyId === 'string' ? payload.armyId : null;
  if (!armyId) throw new Error('army_returns: payload has no armyId');
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'returning') return;
  const units = await armyUnits(tx, a.id);
  // Home is where it left from; if that was lost, the capital (never lost in this loop).
  const [home] = await tx.query<{ id: string }>(
    `select r.id from regions r where r.id = $2 and r.owner_kingdom_id = $1
     union all select capital_region_id from kingdoms where id = $1 and capital_region_id is not null limit 1`,
    [a.kingdom_id, a.origin_region_id],
  );
  if (home) await addToGarrison(tx, home.id, units, firesAt);
  const cargo = a.cargo ?? {};
  const gain = Object.fromEntries(
    STOCK_RESOURCES.filter((r) => (cargo[r] ?? 0) > 0).map((r) => [r, cargo[r]]),
  );
  if (Object.keys(gain).length) {
    const stock = await lockStock(tx, a.kingdom_id);
    await writeStock(tx, a.kingdom_id, addStock(stock, gain, firesAt));
  }
  await tx.query(`update armies set status = 'done', finished_at = $2, cargo = '{}'::jsonb where id = $1`, [
    a.id,
    iso(firesAt),
  ]);
  await recomputeEconomy(tx, a.kingdom_id, firesAt);
  const player = await playerOf(tx, a.kingdom_id);
  if (home && armyTotal(units) > 0)
    await addInbox(
      tx,
      a.kingdom_id,
      'returned',
      a.id,
      { regionName: await regionNameOf(tx, home.id), loot: gain },
      firesAt,
    );
  if (player && home && armyTotal(units) > 0) {
    await enqueuePush(tx, player, {
      title: 'الجيش رجع',
      body: Object.keys(gain).length
        ? `رجع ${await regionNameOf(tx, home.id)} ومعاه غنيمة`
        : `رجع ${await regionNameOf(tx, home.id)}`,
      url: '/',
    });
  }
}

/** Worker handler: the 12 h after an occupation are over, so the region's output goes back to full. */
export async function completeStabilized(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdomId = typeof payload.kingdomId === 'string' ? payload.kingdomId : null;
  if (!kingdomId) throw new Error('region_stabilized: payload has no kingdomId');
  await recomputeEconomy(tx, kingdomId, firesAt);
}

// ----------------------------------------------------------------------------------------------
// The map's view of armies
// ----------------------------------------------------------------------------------------------

/**
 * Armies the viewer may see (GDD §3, §4): their own always; enemy armies heading for their regions once the
 * warning has gone out; any other army only while it is on a road touching land they can see.
 */
export async function readArmies(
  db: Queryable,
  seasonId: string,
  kingdomId: string,
  visible: ReadonlySet<string>,
  own: ReadonlySet<string>,
  now: UtcMillis,
): Promise<{ armies: MapArmyView[]; warnings: MapWarningView[] }> {
  const rows = await db.query<ArmyRow & { color: number }>(
    `select a.*, k.color from armies a join kingdoms k on k.id = a.kingdom_id
     where a.season_id = $1 and a.status in ('marching', 'returning') order by a.created_at`,
    [seasonId],
  );
  if (!rows.length) return { armies: [], warnings: [] };
  const baseClock = await seasonClock(db, seasonId);
  const clash = await seasonClashClock(db, seasonId);
  const clock = clash ? { ...baseClock, truce: false } : baseClock;
  const all = rows.flatMap((a) => a.path);
  const unitRows = await db.query<{ army_id: string; unit_type: SimUnit; count: number }>(
    'select army_id, unit_type, count from army_units where army_id = any($1::uuid[]) and count > 0',
    [rows.map((r) => r.id)],
  );
  const terrain = await db.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where id = any($1::uuid[])',
    [all],
  );
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [seasonId],
  );
  const roads = edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river }));
  const towers = await db.query<{ region_id: string; level: number }>(
    `select region_id, level from region_slots where building = 'watchtower' and region_id = any($1::uuid[])`,
    [[...own]],
  );
  const towerLevel = new Map(towers.map((t) => [t.region_id, t.level]));

  const armies: MapArmyView[] = [];
  const warnings: MapWarningView[] = [];
  for (const a of rows) {
    const units: SimCounts = {};
    for (const u of unitRows) if (u.army_id === a.id) units[u.unit_type] = u.count;
    const mine = a.kingdom_id === kingdomId;
    const incoming = !mine && a.status === 'marching' && a.warned_at !== null && own.has(a.target_region_id);
    const cum = pathHours(terrain, roads, a.path);
    const pos = armyPositionAt(toTimes(a), cum, now, clock);
    if (!mine && !incoming && !visible.has(pos.from) && !visible.has(pos.to)) continue;
    const total = armyTotal(units);
    const view: MapArmyView = {
      id: a.id,
      kingdomId: a.kingdom_id,
      color: a.color,
      mine,
      status: a.status === 'returning' ? 'returning' : 'marching',
      from: pos.from,
      to: pos.to,
      progress: pos.progress,
      legEndsAt: legEndsAt(toTimes(a), cum, pos, clock),
      size: sizeBucket(total),
      targetRegionId: mine || incoming ? a.target_region_id : null,
      arrivesAt: mine || incoming ? a.arrives_at.getTime() : null,
    };
    if (mine) {
      view.goal = a.goal;
      view.raidAction = a.raid_action;
      view.units = units;
      if (a.status === 'returning' && Object.keys(a.cargo ?? {}).length) view.cargo = a.cargo;
    }
    armies.push(view);
    if (incoming) {
      const detailed = (towerLevel.get(a.target_region_id) ?? 0) >= MARCH_RULES.watchtowerDetailLevel;
      warnings.push({
        armyId: a.id,
        regionId: a.target_region_id,
        attackerKingdomId: a.kingdom_id,
        warnedAt: (a.warned_at as Date).getTime(),
        arrivesAt: a.arrives_at.getTime(),
        size: view.size,
        approxSize: roundArmySize(total),
        ...(clash ? { dominantUnit: dominantArmyUnit(units) } : {}),
        units: detailed ? units : null,
      });
    }
  }
  return { armies, warnings };
}
