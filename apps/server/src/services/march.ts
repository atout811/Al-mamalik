/** Hostile marches, battle resolution and returns for persistent armies. */
import { randomUUID } from 'node:crypto';
import {
  ARENA_TERRAIN,
  afterNightTruce,
  simulateCombatHex,
  v6BattleTerrain,
  BATTLE_SIM_V4,
  BATTLE_SIM_V5,
  COHESION,
  MARCH_RULES,
  STOCK_RESOURCES,
  addStock,
  addAwakeGameTime,
  armyMarchSpeed,
  afterFight,
  paidDefenceSurvivors,
  armyPositionAt,
  armyTotal,
  arenaForRegion,
  buildRefund,
  carryCapacity,
  droppedLevel,
  dominantArmyUnit,
  expandTemplate,
  expandTemplateV5,
  findRoute,
  isSimV4Log,
  isSimV5Log,
  lootPlan,
  legEndsAt,
  pathHours,
  planMarchGoal,
  planDailyClash,
  planMarchTimes,
  marchDrag,
  marchLegs,
  recallPlan,
  redirectRoute,
  returnArrival,
  roundArmySize,
  sizeBucket,
  simulateBattle,
  simulateBattleV4,
  simulateBattleV5,
  spendStock,
  stabilizingUntil,
  stockAt,
  survivorsOf,
  validateFormation,
  validateFormationV5,
  warningMessage,
  type FormationCell,
  type FormationCellV5,
  type MapArmyView,
  type MarchDrag,
  type MarchLeg,
  type MarchEdge,
  type RoadRedirect,
  type SeasonClock,
  type MapWarningView,
  type SimCounts,
  toStoredFighterV6,
  type SimUnit,
  type PreviewMarchCommand,
  type StartMarchCommand,
  type AttackArmyCommand,
  type TemplateCell,
  type TemplateCellV5,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { defendingAid, recallAidAfterOccupation, settleAid, warnDefensiveAllies } from './aid.ts';
import { campaignForBattle, confirmCampaignMarch, withdrawCampaignMarch } from './campaigns.ts';
import { newSeed, recordBattle } from './battles.ts';
import { advanceLane, cancelBuildsForTarget, lockStock, recomputeEconomy, writeStock } from './build.ts';
import { cancelTrainingIn } from './train.ts';
import { passageOwners } from './passage.ts';
import { refreshSightings } from './seasonMap.ts';
import {
  resolveArmyAttack,
  resolveArmyAttackV5,
  resolveRegionDefence,
  resolveRegionDefenceV5,
  reserveAidV5,
} from './formations.ts';
import {
  assertUnitIdsForSeason,
  marchFormationV6,
  resolveArmyAttackV6,
  resolveRegionDefenceV6,
} from './formationsV6.ts';
import {
  afterSimV6,
  connectedOwnRegions,
  placeUnderCap,
  protectRegion,
  isCoreRegion,
  protectedUntil,
  coreLootShieldUntil,
  startCoreLootShield,
} from './arrivalV6.ts';
import { addInbox, resolveWarning } from './inbox.ts';
import { awardBattleObjectives, rankingV6 } from './scoreV6.ts';
import {
  seasonBattleSim,
  seasonClock,
  seasonClashClock,
  seasonIsCombatV2,
  seasonIsCombatV3,
  seasonIsCombatV4,
  seasonIsCombatV5,
  seasonIsCombatV6,
} from './clock.ts';
import { decreeMultiplier } from '@mamalik/shared';
import { decreeForKingdom } from './decree.ts';
import { assertMarchUnshielded, betrayPact, findActivePact } from './politics.ts';
import { enqueuePush } from './push.ts';

import {
  armyUnits,
  createArmy,
  homeRegion,
  lockArmy,
  regionTroops,
  retireArmy,
  setArmyUnits,
  standArmy,
  standingArmy,
  settleDefenders,
  takeRegionTroops,
  type ArmyRow,
  type ArmyLeg,
  type ActiveArmy,
} from './armyRoster.ts';
import { lockCommandSeason } from './seasonCommand.ts';

export const ARMY_BORDER_EVENT = 'army_border';
export const ARMY_WARNING_EVENT = 'army_warning';
export const ARMY_ARRIVES_EVENT = 'army_arrives';
export const ARMY_RETURNS_EVENT = 'army_returns';
export const REGION_STABILIZED_EVENT = 'region_stabilized';

const iso = (t: UtcMillis) => new Date(t).toISOString();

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
  /** Combat V6: the target is a protected core region, so a win loots but never occupies. */
  targetIsCore?: true;
}

export interface MarchPreview {
  path: string[];
  pactPartner?: string;
  pactId?: string;
  arrivesAt: number;
  /** Hours the night truce adds to the walk (0 when it does not get in the way). */
  truceHours: number;
  /** The slowest unit types and when the army would arrive without them; absent when it makes no difference. */
  slow?: MarchDrag;
  /** Road by road: the regions the army enters, in order, the target last. */
  legs: MarchLeg[];
  /** Combat V6: the target is a protected core region, so a win loots but never occupies. */
  targetIsCore?: true;
}

/** What the march screen shows before "ابعت الجيش": the road and the arrival, truce included. Writes nothing. */
export async function previewMarch(
  db: Queryable,
  kingdomId: string,
  cmd: PreviewMarchCommand,
  now: UtcMillis,
): Promise<MarchPreview> {
  const p = await previewMarchPlain(db, kingdomId, cmd, now);
  const [k] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [kingdomId]);
  const core = !!k && (await seasonIsCombatV6(db, k.season_id)) && (await isCoreRegion(db, cmd.targetRegionId));
  return core ? { ...p, targetIsCore: true } : p;
}

async function previewMarchPlain(
  db: Queryable,
  kingdomId: string,
  cmd: PreviewMarchCommand,
  now: UtcMillis,
): Promise<MarchPreview> {
  const [k] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (!k) throw new ApiError(404, 'not_found');
  const transit = await passageOwners(db, k.season_id, kingdomId, 'offensive', now);
  const regions = await db.query<{ id: string; terrain: TerrainId; owner_kingdom_id: string | null }>(
    `select id, terrain, owner_kingdom_id from regions
     where season_id = $1 and (owner_kingdom_id = $2 or id = $3 or id = $4 or owner_kingdom_id=any($5::uuid[]))`,
    [k.season_id, kingdomId, cmd.targetRegionId, cmd.fromRegionId, transit],
  );
  const from = regions.find((r) => r.id === cmd.fromRegionId);
  const target = regions.find((r) => r.id === cmd.targetRegionId);
  if (!from || !target) throw new ApiError(404, 'region_not_found');
  if (from.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');
  await assertMarchUnshielded(db, kingdomId, target.owner_kingdom_id, now);
  const units = Object.fromEntries(Object.entries(cmd.units).filter(([, n]) => (n ?? 0) > 0)) as SimCounts;
  if (armyTotal(units) <= 0) throw new ApiError(409, 'bad_units');
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [k.season_id],
  );
  const clash = await seasonClashClock(db, k.season_id);
  const route = findRoute(
    regions.filter(
      (r) =>
        r.id === from.id ||
        r.id === target.id ||
        (r.owner_kingdom_id === kingdomId ? !clash : r.owner_kingdom_id !== target.owner_kingdom_id),
    ),
    edges
      .filter(
        (e) =>
          !clash ||
          transit.length > 0 ||
          (e.region_a === from.id && e.region_b === cmd.targetRegionId) ||
          (e.region_b === from.id && e.region_a === cmd.targetRegionId),
      )
      .map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
    from.id,
    cmd.targetRegionId,
  );
  if (!route) throw new ApiError(409, 'no_road');
  const roads: MarchEdge[] = edges.map((e) => ({
    a: e.region_a,
    b: e.region_b,
    crossesRiver: e.crosses_river,
  }));
  const legs = (walkMs: number | null) =>
    marchLegs(route.path, pathHours(regions, roads, route.path), roads, walkMs);
  const pact = target.owner_kingdom_id
    ? await findActivePact(db, k.season_id, kingdomId, target.owner_kingdom_id, now)
    : undefined;
  const partner =
    pact && target.owner_kingdom_id
      ? (
          await db.query<{ name: string }>('select name from kingdoms where id = $1', [
            target.owner_kingdom_id,
          ])
        )[0]?.name
      : undefined;
  const pactInfo = pact && partner ? { pactPartner: partner, pactId: pact.id } : {};
  if (clash) {
    const times = planDailyClash(
      now,
      clash,
      route.path.length > 2
        ? planMarchTimes(now, route.hours, units, await seasonClock(db, k.season_id)).arrivesAt
        : now,
    );
    if (clash.endsAt !== null && times.arrivesAt >= clash.endsAt) throw new ApiError(409, 'season_closed');
    return { ...pactInfo, path: route.path, arrivesAt: times.arrivesAt, truceHours: 0, legs: legs(null) };
  }
  const clock = await seasonClock(db, k.season_id);
  const multiplier = decreeMultiplier(await decreeForKingdom(db, kingdomId, now), 'march');
  const againstPlayer = target.owner_kingdom_id !== null;
  const times = planMarchTimes(now, route.hours, units, clock, multiplier, againstPlayer);
  const slow = marchDrag(now, route.hours, units, clock, multiplier, againstPlayer);
  const plain = now + times.walkMs;
  return {
    ...pactInfo,
    path: route.path,
    arrivesAt: times.arrivesAt,
    truceHours: Math.max(0, Math.round(((times.arrivesAt - plain) / 3_600_000) * 10) / 10),
    ...(slow ? { slow } : {}),
    legs: legs(plain - now),
  };
}

export async function previewArmyAttack(
  db: Queryable,
  kingdomId: string,
  armyId: string,
  targetRegionId: string,
  now: UtcMillis,
  redirect = false,
): Promise<MarchPreview> {
  if (redirect) {
    const army = await returningArmy(db, kingdomId, armyId, now);
    const context = await readRedirectMap(db, army);
    const target = context.regions.find((region) => region.id === targetRegionId);
    if (!target) throw new ApiError(404, 'region_not_found');
    if (target.owner_kingdom_id === kingdomId) throw new ApiError(409, 'own_region_target');
    await assertMarchUnshielded(db, kingdomId, target.owner_kingdom_id, now);
    const route = await returningRoute(db, army, context, targetRegionId, now);
    const units = await armyUnits(db, armyId);
    if (!armyTotal(units)) throw new ApiError(409, 'bad_units');
    const times = await redirectAttackTimes(db, army, route, units, now, target.owner_kingdom_id !== null);
    const pact = target.owner_kingdom_id
      ? await findActivePact(db, army.season_id, kingdomId, target.owner_kingdom_id, now)
      : null;
    const [partner] = pact
      ? await db.query<{ name: string }>('select name from kingdoms where id = $1', [target.owner_kingdom_id])
      : [];
    return {
      path: route.path,
      arrivesAt: times.arrivesAt,
      truceHours: times.truceHours,
      legs: marchLegs(
        route.path,
        pathHours(context.regions, context.roads, route.path),
        context.roads,
        times.walkMs,
        route.startFraction,
      ),
      ...(pact && partner ? { pactId: pact.id, pactPartner: partner.name } : {}),
    };
  }
  const a = await standingArmy(db, kingdomId, armyId);
  return previewMarch(
    db,
    kingdomId,
    { fromRegionId: a.region_id, targetRegionId, units: await armyUnits(db, armyId) },
    now,
  );
}

type RedirectRegion = {
  id: string;
  terrain: TerrainId;
  owner_kingdom_id: string | null;
  is_capital: boolean;
};

async function returningArmy(db: Queryable, kingdomId: string, armyId: string, now: UtcMillis) {
  const a = await lockArmy(db, armyId);
  if (!a || a.kingdom_id !== kingdomId) throw new ApiError(404, 'not_found');
  if (a.status !== 'returning' || a.arrives_at.getTime() <= now)
    throw new ApiError(409, 'army_not_returning');
  return a;
}

async function readRedirectMap(db: Queryable, a: ArmyLeg) {
  const regions = await db.query<RedirectRegion>(
    `select r.id, r.terrain, r.owner_kingdom_id,
            exists(select 1 from kingdoms c where c.capital_region_id = r.id) as is_capital
     from regions r where r.season_id = $1`,
    [a.season_id],
  );
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [a.season_id],
  );
  const roads: MarchEdge[] = edges.map((e) => ({
    a: e.region_a,
    b: e.region_b,
    crossesRiver: e.crosses_river,
  }));
  const owned = new Set(regions.filter((r) => r.owner_kingdom_id === a.kingdom_id).map((r) => r.id));
  return { regions, roads, owned };
}

async function marchClock(db: Queryable, seasonId: string): Promise<SeasonClock> {
  const clock = await seasonClock(db, seasonId);
  return (await seasonClashClock(db, seasonId)) ? { ...clock, truce: false } : clock;
}

async function returningRoute(
  db: Queryable,
  a: ArmyLeg,
  context: Awaited<ReturnType<typeof readRedirectMap>>,
  target: string,
  now: UtcMillis,
): Promise<RoadRedirect> {
  const { regions, roads, owned } = context;
  const cum = pathHours(regions, roads, a.path);
  const pos = armyPositionAt(toTimes(a), cum, now, await marchClock(db, a.season_id));
  const route = redirectRoute(regions, roads, owned, pos, target);
  if (!route) throw new ApiError(409, 'no_road');
  return route;
}

async function redirectAttackTimes(
  db: Queryable,
  army: ArmyLeg,
  route: RoadRedirect,
  units: SimCounts,
  now: UtcMillis,
  againstPlayer: boolean,
) {
  const clock = await marchClock(db, army.season_id);
  const clash = await seasonClashClock(db, army.season_id);
  const multiplier = decreeMultiplier(await decreeForKingdom(db, army.kingdom_id, now), 'march');
  const travel = planMarchTimes(now, route.hours, units, clock, multiplier, againstPlayer);
  const times = clash ? planDailyClash(now, clash, travel.arrivesAt) : { ...travel, warnAt: now };
  if (clash && clash.endsAt !== null && times.arrivesAt >= clash.endsAt)
    throw new ApiError(409, 'season_closed');
  const plain = now + travel.walkMs;
  return {
    ...times,
    /** Null when the army only fights at the next clash, whatever the walk takes. */
    walkMs: clash ? null : plain - now,
    truceHours: Math.max(0, Math.round(((travel.arrivesAt - plain) / 3_600_000) * 10) / 10),
  };
}

async function redirectHomePlan(db: Queryable, a: ArmyLeg, target: string, now: UtcMillis) {
  if (a.path.at(-1) === target) throw new ApiError(409, 'own_region_target');
  const context = await readRedirectMap(db, a);
  if (!context.regions.some((r) => r.id === target)) throw new ApiError(404, 'region_not_found');
  if (!context.owned.has(target)) throw new ApiError(403, 'not_your_region');
  const route = await returningRoute(db, a, context, target, now);
  const times = await returnLegTimes(db, a, route, now);
  if (!times) throw new ApiError(409, 'bad_units');
  if (times.closed) throw new ApiError(409, 'season_closed');
  return { route, context, ...times };
}

async function returnLegTimes(db: Queryable, a: ArmyLeg, route: RoadRedirect, now: UtcMillis) {
  const speed = armyMarchSpeed(await armyUnits(db, a.id));
  if (speed === null) return null;
  const clock = await marchClock(db, a.season_id);
  const travelMs = Math.round((route.hours / speed) * 3_600_000);
  const eta = addAwakeGameTime(clock, now, travelMs);
  const clash = await seasonClashClock(db, a.season_id);
  // Keep the original morning floor even if an earlier diversion lengthened the route.
  const [event] =
    clash && a.scheduled_event_id
      ? await db.query<{ payload: { morningFloor?: number } }>(
          'select payload from scheduled_events where id = $1',
          [a.scheduled_event_id],
        )
      : [];
  const morningFloor = clash ? (event?.payload.morningFloor ?? a.arrives_at.getTime()) : now;
  const arrivesAt = Math.max(now + 1, eta, morningFloor);
  const closed = !!clash && clash.endsAt !== null && arrivesAt >= clash.endsAt;
  return { arrivesAt, morningFloor, closed };
}

/** Puts a returning army on a new road home: one new leg, its return event and its border crossings. */
async function startReturnLeg(
  tx: Queryable,
  a: ArmyLeg,
  route: RoadRedirect,
  context: Awaited<ReturnType<typeof readRedirectMap>>,
  arrivesAt: number,
  morningFloor: number,
  now: UtcMillis,
) {
  await supersedeReturn(tx, a.id);
  const legId = randomUUID();
  const payload = { armyId: a.id, kingdomId: a.kingdom_id, legId };
  const event = await schedule(
    tx,
    a.season_id,
    ARMY_RETURNS_EVENT,
    { ...payload, morningFloor },
    arrivesAt,
    `army_returns:${legId}`,
  );
  await tx.query(
    `update armies set path = $2, start_fraction = $3, departs_at = $4, arrives_at = $5,
       leg_id = $6, scheduled_event_id = $7, abroad = $8 where id = $1`,
    [
      a.id,
      JSON.stringify(route.path),
      route.startFraction,
      iso(now),
      iso(arrivesAt),
      legId,
      event,
      abroadOnRoad(route.path, 0, context.owned),
    ],
  );
  await scheduleRedirectBorders(tx, a.season_id, payload, route, context, now, arrivesAt, 'returning');
}

/**
 * The region a returning army was heading for is no longer its kingdom's (it fell while the army was away).
 * Send the army to the capital now, by the shortest road from where it stands. It may cross any land to get
 * there, as it is already on its way home, so it can never be left with no road and no home.
 */
export async function rerouteOrphanedReturns(tx: Queryable, kingdomId: string, now: UtcMillis) {
  const orphans = await tx.query<{ id: string }>(
    `select a.id from armies a
     left join regions r on r.id = (a.path->>(jsonb_array_length(a.path) - 1))::uuid
     where a.kingdom_id = $1 and a.status = 'returning' and a.arrives_at > $2
       and r.owner_kingdom_id is distinct from a.kingdom_id
     order by a.created_order`,
    [kingdomId, iso(now)],
  );
  if (!orphans.length) return;
  const capital = await homeRegion(tx, kingdomId, []);
  if (!capital) return; // Nowhere left to go: the return event retires the army as before.
  for (const { id } of orphans) {
    const a = await lockArmy(tx, id);
    if (!a || a.status !== 'returning' || a.path.at(-1) === capital) continue;
    const context = await readRedirectMap(tx, a);
    const anyLand = new Set(context.regions.map((r) => r.id));
    const cum = pathHours(context.regions, context.roads, a.path);
    const pos = armyPositionAt(toTimes(a), cum, now, await marchClock(tx, a.season_id));
    const route = redirectRoute(context.regions, context.roads, anyLand, pos, capital);
    const times = route && (await returnLegTimes(tx, a, route, now));
    if (!route || !times) continue; // The return event still falls back to the capital on arrival.
    await startReturnLeg(tx, a, route, context, times.arrivesAt, times.morningFloor, now);
    const player = await playerOf(tx, kingdomId);
    if (player)
      await enqueuePush(tx, player, {
        title: 'الجيش غيّر طريقه',
        body: `الإقليم اللي كان راجع له اتاخد، فراجع على ${await regionNameOf(tx, capital)}`,
        url: '/',
      });
  }
}

export async function previewReturnRedirect(
  db: Queryable,
  kingdomId: string,
  armyId: string,
  target: string,
  now: UtcMillis,
) {
  const a = await returningArmy(db, kingdomId, armyId, now);
  const plan = await redirectHomePlan(db, a, target, now);
  return { path: plan.route.path, arrivesAt: plan.arrivesAt };
}

export async function redirectReturn(
  db: Db,
  kingdomId: string,
  armyId: string,
  target: string,
  now: UtcMillis,
) {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const a = await returningArmy(tx, kingdomId, armyId, now);
    const { route, context, arrivesAt, morningFloor } = await redirectHomePlan(tx, a, target, now);
    await startReturnLeg(tx, a, route, context, arrivesAt, morningFloor, now);
    await recomputeEconomy(tx, kingdomId, now);
    return { path: route.path, arrivesAt };
  });
}

function abroadOnRoad(path: readonly string[], index: number, owned: ReadonlySet<string>) {
  const from = path[index];
  const to = path[index + 1];
  if (!to) return false;
  return !owned.has(from ?? '') || !owned.has(to);
}

async function scheduleRedirectBorders(
  tx: Queryable,
  seasonId: string,
  payload: { armyId: string; kingdomId: string; legId: string },
  route: RoadRedirect,
  context: Awaited<ReturnType<typeof readRedirectMap>>,
  departsAt: number,
  arrivesAt: number,
  status: 'marching' | 'returning',
) {
  const { path, startFraction } = route;
  const { regions, roads, owned } = context;
  const cum = pathHours(regions, roads, path);
  const clock = await marchClock(tx, seasonId);
  const times = { path, startFraction, departsAt, arrivesAt };
  let previous = abroadOnRoad(path, 0, owned);
  for (let i = 1; i < path.length - 1; i++) {
    const from = path[i - 1];
    const to = path[i];
    if (!from || !to) continue;
    const abroad = abroadOnRoad(path, i, owned);
    if (abroad === previous) continue;
    previous = abroad;
    const at = legEndsAt(times, cum, { from, to, progress: 0 }, clock);
    await schedule(
      tx,
      seasonId,
      ARMY_BORDER_EVENT,
      { ...payload, abroad, status },
      at,
      `army_border:redirect:${payload.legId}:${i}`,
    );
  }
}

async function supersedeReturn(tx: Queryable, armyId: string) {
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where status = 'pending' and payload->>'armyId' = $1 and type in ($2, $3)`,
    [armyId, ARMY_RETURNS_EVENT, ARMY_BORDER_EVENT],
  );
}

type AttackOrder = StartMarchCommand | (AttackArmyCommand & { armyId: string });

async function musterFromRegion(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  units: SimCounts,
  at: UtcMillis,
) {
  await takeRegionTroops(tx, kingdomId, regionId, units, at);
  return createArmy(tx, kingdomId, regionId, units);
}

/** Send a standing army along its hostile route. */
export async function startMarch(
  db: Db,
  kingdomId: string,
  cmd: AttackOrder,
  now: UtcMillis,
): Promise<MarchStarted> {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now);
    const returning =
      'armyId' in cmd && cmd.redirect ? await returningArmy(tx, kingdomId, cmd.armyId, now) : null;
    const standing = !returning && 'armyId' in cmd ? await standingArmy(tx, kingdomId, cmd.armyId) : null;
    const origin = 'fromRegionId' in cmd ? cmd.fromRegionId : standing?.region_id;
    const context = returning ? await readRedirectMap(tx, returning) : null;
    const transit = returning ? [] : await passageOwners(tx, seasonId, kingdomId, 'offensive', now);
    const regions =
      context?.regions ??
      (await tx.query<{
        id: string;
        terrain: TerrainId;
        owner_kingdom_id: string | null;
        is_capital: boolean;
      }>(
        `select r.id, r.terrain, r.owner_kingdom_id,
              exists(select 1 from kingdoms c where c.capital_region_id = r.id) as is_capital
       from regions r where r.season_id = $1 and (r.owner_kingdom_id = $2 or r.id = $3 or r.id = $4 or r.owner_kingdom_id=any($5::uuid[]))`,
        [seasonId, kingdomId, cmd.targetRegionId, origin, transit],
      ));
    const from = regions.find((r) => r.id === origin);
    const target = regions.find((r) => r.id === cmd.targetRegionId);
    if (!target || (!returning && !from)) throw new ApiError(404, 'region_not_found');
    if (from && from.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');

    const goalProblem = planMarchGoal({
      goal: cmd.goal,
      raidAction: cmd.raidAction,
      hasBurnTarget: Boolean(cmd.burnTarget),
      targetOwnerId: target.owner_kingdom_id,
      targetIsCapital: target.is_capital,
      myKingdomId: kingdomId,
    });
    if (goalProblem) throw new ApiError(409, goalProblem);
    await assertMarchUnshielded(tx, kingdomId, target.owner_kingdom_id, now);

    const units =
      'units' in cmd
        ? (Object.fromEntries(Object.entries(cmd.units).filter(([, n]) => (n ?? 0) > 0)) as SimCounts)
        : await armyUnits(tx, cmd.armyId);
    if (armyTotal(units) <= 0) throw new ApiError(409, 'bad_units');
    const combatV2 = await seasonIsCombatV2(tx, seasonId);
    const combatV3 = await seasonIsCombatV3(tx, seasonId);
    const combatV4 = await seasonIsCombatV4(tx, seasonId);
    const combatV5 = await seasonIsCombatV5(tx, seasonId);
    const combatV6 = await seasonIsCombatV6(tx, seasonId);
    // Cavalry is one of the seven V6 types (V6 refuses catapults through the unit-id check below).
    if (
      ((units.catapult ?? 0) > 0 && !combatV2 && !combatV3 && !combatV4 && !combatV5) ||
      ((units.cavalry ?? 0) > 0 && !combatV3 && !combatV4 && !combatV5 && !combatV6)
    )
      throw new ApiError(409, 'unit_unavailable');

    // The road: adjacent, or a path through own regions (the target is the only foreign stop).
    const clash = await seasonClashClock(tx, seasonId);
    const redirect =
      returning && context ? await returningRoute(tx, returning, context, target.id, now) : null;
    const edges =
      context?.roads ??
      (
        await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
          'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
          [seasonId],
        )
      ).map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river }));
    const route =
      redirect ??
      (from &&
        findRoute(
          regions.filter(
            (r) =>
              r.id === from.id ||
              r.id === target.id ||
              (r.owner_kingdom_id === kingdomId ? !clash : r.owner_kingdom_id !== target.owner_kingdom_id),
          ),
          clash && !transit.length
            ? edges.filter(
                ({ a, b }) => (a === from.id && b === target.id) || (b === from.id && a === target.id),
              )
            : edges,
          from.id,
          target.id,
        ));
    const home = redirect?.home ?? from?.id;
    if (!route || !home) throw new ApiError(409, 'no_road');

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

    // Combat V6: V6 ids only, an army of at most 12, formation = single fighters (validated by the V6 schema rules).
    await assertUnitIdsForSeason(tx, seasonId, Object.keys(units));
    if (combatV6 && cmd.formation && 'cells' in cmd.formation) throw new ApiError(409, 'formation_bad_cell');
    if (!combatV6 && cmd.formation && 'fighters' in cmd.formation)
      throw new ApiError(409, 'formation_bad_cell');
    let v6Cells: Record<string, unknown>[] | null = null;
    if (combatV6) {
      const f = await marchFormationV6(
        tx,
        kingdomId,
        units,
        cmd.formation && !('cells' in cmd.formation) ? cmd.formation : undefined,
      );
      v6Cells = f ? f.map(toStoredFighterV6) : null;
    }
    let cells: FormationCell[] | FormationCellV5[] | null = null;
    if (!combatV6) {
      // The arena the attack would be fought on (Combat V5 formations are placed on its ground).
      const arena = combatV5 ? arenaForRegion(seasonId, target) : null;
      if (cmd.formation && 'templateId' in cmd.formation) {
        const [t] = await tx.query<{ cells: TemplateCell[] | TemplateCellV5[] }>(
          `select cells from formation_templates where id = $1 and kingdom_id = $2 and kind = 'attack'`,
          [cmd.formation.templateId, kingdomId],
        );
        if (!t) throw new ApiError(409, 'attack_template_not_found');
        cells = arena
          ? expandTemplateV5(arena, 'attacker', t.cells as TemplateCellV5[], units)
          : expandTemplate(t.cells as TemplateCell[], units, { kind: 'attack', fullDeployment: combatV4 });
      } else if (cmd.formation) {
        cells = (cmd.formation as { cells: FormationCell[] | FormationCellV5[] }).cells;
      }
      if (cells && cells.some((c) => 'x' in c !== combatV5)) throw new ApiError(409, 'formation_bad_cell');
      if (cells && arena) {
        const problem = validateFormationV5({
          arena,
          kind: 'attack',
          cells: cells as FormationCellV5[],
          available: units,
        });
        if (problem) throw new ApiError(409, problem);
      } else if (cells) {
        const problem = validateFormation({
          kind: 'attack',
          cells: cells as FormationCell[],
          available: units,
          combatV2,
          combatV3,
          combatV4,
        });
        if (problem) throw new ApiError(409, problem);
      }
    }

    const armyId = 'armyId' in cmd ? cmd.armyId : await musterFromRegion(tx, kingdomId, home, units, now);
    const clock = await seasonClock(tx, seasonId);
    const times =
      returning && redirect
        ? await redirectAttackTimes(tx, returning, redirect, units, now, target.owner_kingdom_id !== null)
        : clash
          ? planDailyClash(
              now,
              clash,
              route.path.length > 2 ? planMarchTimes(now, route.hours, units, clock).arrivesAt : now,
            )
          : planMarchTimes(
              now,
              route.hours,
              units,
              clock,
              decreeMultiplier(await decreeForKingdom(tx, kingdomId, now), 'march'),
              target.owner_kingdom_id !== null,
            );
    if (clash && clash.endsAt !== null && times.arrivesAt >= clash.endsAt)
      throw new ApiError(409, 'season_closed');
    if (target.owner_kingdom_id)
      await betrayPact(tx, seasonId, kingdomId, target.owner_kingdom_id, now, cmd.previewPactId ?? null);
    if (returning) await supersedeReturn(tx, armyId);
    const legId = randomUUID();
    if (cmd.campaignId) {
      if (!clash || !target.owner_kingdom_id) throw new ApiError(409, 'campaign_unavailable');
      await confirmCampaignMarch(
        tx,
        cmd.campaignId,
        kingdomId,
        target.id,
        cmd.goal,
        times.arrivesAt,
        armyId,
        legId,
      );
    }
    const initialAbroad =
      redirect && context
        ? abroadOnRoad(redirect.path, 0, context.owned)
        : route.path.length === 2 ||
          regions.find((r) => r.id === route.path[1])?.owner_kingdom_id !== kingdomId;
    await tx.query(
      `update armies set status = 'marching', region_id = null, goal = $2, raid_action = $3,
         raid_target = $4, origin_region_id = $5, target_region_id = $6, path = $7,
         departs_at = $8, arrives_at = $9, leg_id = $10, abroad = $11,
         start_fraction = $12, warned_at = null, warned_kingdom_id = null where id = $1`,
      [
        armyId,
        cmd.goal,
        cmd.goal === 'raid' ? (cmd.raidAction ?? null) : null,
        burnTarget ? JSON.stringify(burnTarget) : null,
        home,
        target.id,
        JSON.stringify(route.path),
        iso(now),
        iso(times.arrivesAt),
        legId,
        initialAbroad,
        redirect?.startFraction ?? 0,
      ],
    );
    const storedCells = v6Cells ?? cells;
    if (returning && !storedCells) await tx.query('delete from formations where army_id = $1', [armyId]);
    if (storedCells)
      await tx.query(
        `insert into formations (kingdom_id, army_id, cells, updated_at) values ($1, $2, $3::jsonb, $4)
         on conflict (army_id) do update set cells = excluded.cells, updated_at = excluded.updated_at`,
        [kingdomId, armyId, JSON.stringify(storedCells), iso(now)],
      );

    const payload = { armyId, kingdomId, legId, otherKingdomId: target.owner_kingdom_id };
    // A staged clash season settles every march at 21:00 in the journal transaction, not on arrival.
    const arriveEvent = clash
      ? null
      : await schedule(tx, seasonId, ARMY_ARRIVES_EVENT, payload, times.arrivesAt, `army_arrives:${legId}`);
    await tx.query('update armies set scheduled_event_id = $2 where id = $1', [armyId, arriveEvent]);
    if (redirect && context) {
      await scheduleRedirectBorders(
        tx,
        seasonId,
        payload,
        redirect,
        context,
        now,
        times.arrivesAt,
        'marching',
      );
    } else if (route.path.length > 2 && !initialAbroad) {
      const cum = await cumulativeHours(tx, seasonId, route.path);
      // The destination is foreign. Upkeep doubles when the army takes the last road.
      const previous = route.path.at(-3);
      const lastOwned = route.path.at(-2);
      if (!lastOwned || !previous) throw new Error('march route missing border leg');
      const until = legEndsAt(
        { path: route.path, startFraction: 0, departsAt: now, arrivesAt: times.arrivesAt },
        cum,
        { from: previous, to: lastOwned, progress: 0 },
        clock,
      );
      await schedule(
        tx,
        seasonId,
        ARMY_BORDER_EVENT,
        { ...payload, abroad: true },
        until,
        `army_border:out:${legId}`,
      );
    }
    let warnAt: number | null = null;
    if (target.owner_kingdom_id) {
      warnAt = times.warnAt;
      if (warnAt <= now) await completeWarningFor(tx, armyId, now, legId);
      else await schedule(tx, seasonId, ARMY_WARNING_EVENT, payload, warnAt, `army_warning:${legId}`);
    }
    await recomputeEconomy(tx, kingdomId, now);
    const core = combatV6 && (await isCoreRegion(tx, target.id));
    return {
      armyId,
      path: route.path,
      departsAt: now,
      arrivesAt: times.arrivesAt,
      warnAt,
      ...(core ? { targetIsCore: true as const } : {}),
    };
  });
}

// ----------------------------------------------------------------------------------------------
// recall
// ----------------------------------------------------------------------------------------------

const toTimes = (a: ArmyLeg) => ({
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
    await lockCommandSeason(tx, kingdomId, now);
    const a = await lockArmy(tx, armyId);
    if (!a || a.kingdom_id !== kingdomId) throw new ApiError(404, 'not_found');
    if (a.status !== 'marching') throw new ApiError(409, 'army_not_recallable');
    if (now >= a.arrives_at.getTime()) throw new ApiError(409, 'army_not_recallable');
    return turnHome(tx, a, now);
  });
}

/**
 * A pact was just signed (decision 2026-12-14): every army either side has marching on the other's land
 * turns home at once, as if recalled, so pact partners never fight without a betrayal.
 */
export async function recallPactArmies(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  otherId: string,
  now: UtcMillis,
): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `select a.id from armies a join regions r on r.id = a.target_region_id
     where a.season_id = $1 and a.status = 'marching' and a.arrives_at > $4
       and ((a.kingdom_id = $2 and r.owner_kingdom_id = $3) or (a.kingdom_id = $3 and r.owner_kingdom_id = $2))
     order by a.id`,
    [seasonId, kingdomId, otherId, iso(now)],
  );
  for (const { id } of rows) {
    const a = await lockArmy(tx, id);
    if (!a || a.status !== 'marching' || now >= a.arrives_at.getTime()) continue;
    await turnHome(tx, a, now);
    const player = await playerOf(tx, a.kingdom_id);
    if (player)
      await enqueuePush(tx, player, {
        title: 'الجيش راجع',
        body: 'اتمضى عهد عدم اعتداء، فالجيش رجع من غير معركة',
        url: '/',
      });
  }
}

export async function recallCampaignMarch(
  tx: Queryable,
  kingdom: string,
  army: string,
  leg: string,
  at: number,
) {
  const a = await lockArmy(tx, army);
  if (a?.kingdom_id === kingdom && a.status === 'marching' && a.leg_id === leg && a.arrives_at.getTime() > at)
    await turnHome(tx, a, at);
}

/**
 * The most an army needs to walk the road it is on, without a wait for the night truce: the way back never
 * includes that wait. Only paced seasons need it, because in the others the clock itself stops at night.
 */
async function ownWalkMs(tx: Queryable, a: ArmyLeg, clock: SeasonClock): Promise<number | undefined> {
  const units = await armyUnits(tx, a.id);
  if (!clock.paced || armyTotal(units) <= 0) return undefined;
  const cum = await cumulativeHours(tx, a.season_id, a.path);
  const hours = (cum.at(-1) ?? 0) - a.start_fraction * (cum[1] ?? 0);
  return planMarchTimes(0, hours, units, clock, 1, true).walkMs;
}

async function turnHome(tx: Queryable, a: ArmyLeg, now: UtcMillis): Promise<{ arrivesAt: number }> {
  const kingdomId = a.kingdom_id;
  await withdrawCampaignMarch(tx, a.leg_id, kingdomId);
  {
    const clash = await seasonClashClock(tx, a.season_id);
    const clock = await seasonClock(tx, a.season_id);
    const cum = await cumulativeHours(tx, a.season_id, a.path);
    let plan = recallPlan(
      toTimes(a),
      cum,
      now,
      clash ? { ...clock, truce: false } : clock,
      await ownWalkMs(tx, a, clock),
    );
    const wasRerouted = a.start_fraction > 0 || a.path[0] !== a.origin_region_id;
    const context = wasRerouted ? await readRedirectMap(tx, a) : null;
    let safeRoute: RoadRedirect | null = null;
    if (context) {
      const home = await homeRegion(tx, a.kingdom_id, [a.origin_region_id]);
      if (!home) throw new ApiError(409, 'no_road');
      safeRoute = await returningRoute(tx, a, context, home, now).catch(async (e: unknown) => {
        // No friendly road left (land fell behind it): go home across any land rather than stay stuck.
        if (!(e instanceof ApiError) || e.code !== 'no_road') throw e;
        return returningRoute(
          tx,
          a,
          { ...context, owned: new Set(context.regions.map((r) => r.id)) },
          home,
          now,
        );
      });
      const speed = armyMarchSpeed(await armyUnits(tx, a.id));
      if (speed === null) throw new ApiError(409, 'bad_units');
      plan = {
        ...safeRoute,
        arrivesAt: addAwakeGameTime(
          await marchClock(tx, a.season_id),
          now,
          Math.max(1, Math.round((safeRoute.hours / speed) * 3_600_000)),
        ),
      };
    }
    await tx.query(
      `update scheduled_events set status = 'cancelled'
       where status = 'pending' and payload->>'armyId' = $1 and type in ($2, $3, $4)`,
      [a.id, ARMY_ARRIVES_EVENT, ARMY_WARNING_EVENT, ARMY_BORDER_EVENT],
    );
    const ev = await schedule(
      tx,
      a.season_id,
      ARMY_RETURNS_EVENT,
      { armyId: a.id, kingdomId, legId: a.leg_id },
      plan.arrivesAt,
      `army_returns:${tripRef(a)}`,
    );
    await tx.query(
      `update armies set status = 'returning', path = $2::jsonb, start_fraction = $3, departs_at = $4,
         arrives_at = $5, scheduled_event_id = $6 where id = $1`,
      [a.id, JSON.stringify(plan.path), plan.startFraction, iso(now), iso(plan.arrivesAt), ev],
    );
    if (context && safeRoute && a.leg_id) {
      await tx.query('update armies set abroad = $2 where id = $1', [
        a.id,
        abroadOnRoad(plan.path, 0, context.owned),
      ]);
      await scheduleRedirectBorders(
        tx,
        a.season_id,
        { armyId: a.id, kingdomId, legId: a.leg_id },
        safeRoute,
        context,
        now,
        plan.arrivesAt,
        'returning',
      );
      await recomputeEconomy(tx, kingdomId, now);
    } else if (a.abroad) await scheduleHomeBorder(tx, a, plan.path, plan.startFraction, now, plan.arrivesAt);
    await resolveWarning(tx, tripRef(a), now);
    await rerouteOrphanedReturns(tx, kingdomId, now);
    const [after] = await tx.query<{ arrives_at: Date }>('select arrives_at from armies where id = $1', [
      a.id,
    ]);
    return { arrivesAt: after?.arrives_at.getTime() ?? plan.arrivesAt };
  }
}

async function scheduleHomeBorder(
  tx: Queryable,
  a: ArmyRow,
  path: string[],
  startFraction: number,
  departsAt: number,
  arrivesAt: number,
) {
  const [from, to, next] = path;
  if (!from || !to || !next) return;
  const cum = await cumulativeHours(tx, a.season_id, path);
  const at = legEndsAt(
    { path, startFraction, departsAt, arrivesAt },
    cum,
    { from, to, progress: startFraction },
    await seasonClock(tx, a.season_id),
  );
  await schedule(
    tx,
    a.season_id,
    ARMY_BORDER_EVENT,
    { armyId: a.id, kingdomId: a.kingdom_id, legId: a.leg_id, abroad: false },
    at,
    `army_border:back:${tripRef(a)}`,
  );
}

export async function completeArmyBorder(tx: Queryable, payload: Record<string, unknown>, at: UtcMillis) {
  if (typeof payload.armyId !== 'string' || typeof payload.abroad !== 'boolean')
    throw new Error('army_border: invalid payload');
  const a = await lockArmy(tx, payload.armyId);
  if (
    !a ||
    !sameLeg(a, payload) ||
    a.abroad === payload.abroad ||
    a.status !== (payload.status ?? (payload.abroad ? 'marching' : 'returning'))
  )
    return;
  await tx.query('update armies set abroad = $2 where id = $1', [a.id, payload.abroad]);
  await recomputeEconomy(tx, a.kingdom_id, at);
}

// ----------------------------------------------------------------------------------------------
// warning
// ----------------------------------------------------------------------------------------------

const tripRef = (a: ArmyRow) => a.leg_id ?? a.id;
const sameLeg = (a: ArmyRow, payload: Record<string, unknown>) => a.leg_id === (payload.legId ?? null);

async function completeWarningFor(
  tx: Queryable,
  armyId: string,
  at: UtcMillis,
  legId: unknown,
): Promise<void> {
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'marching' || a.warned_at || !sameLeg(a, { legId })) return;
  const [region] = await tx.query<{ name: string; owner_kingdom_id: string | null }>(
    'select name, owner_kingdom_id from regions where id = $1',
    [a.target_region_id],
  );
  const defender = region?.owner_kingdom_id;
  await tx.query('update armies set warned_at = $2, warned_kingdom_id = $3 where id = $1', [
    a.id,
    iso(at),
    defender && defender !== a.kingdom_id ? defender : null,
  ]);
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
  if (clash) await warnDefensiveAllies(tx, a.season_id, defender, a.kingdom_id, at, msg);
  const [attacker] = await tx.query<{ name: string }>('select name from kingdoms where id = $1', [
    a.kingdom_id,
  ]);
  await addInbox(
    tx,
    defender,
    'warning',
    tripRef(a),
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
  await completeWarningFor(tx, armyId, firesAt, payload.legId);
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
  at: UtcMillis,
  previousOwnerId: string | null,
): Promise<void> {
  const until = stabilizingUntil(at, await seasonClock(tx, seasonId));
  await cancelBuildsIn(tx, regionId, at);
  await cancelTrainingIn(tx, regionId, at);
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
  await refreshSightings(tx, seasonId, by, at);
  if (previousOwnerId && previousOwnerId !== by) {
    await refreshSightings(tx, seasonId, previousOwnerId, at);
  }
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
    const [s] = await tx.query<{ id: string; kind: string; level: number }>(
      'select id, kind, level from region_sites where region_id = $1 and position = $2 for update',
      [regionId, target.position],
    );
    if (!s || s.level <= 0) return null;
    await tx.query(
      'update region_sites set level = $3, burned_at = $4 where region_id = $1 and position = $2',
      [regionId, target.position, droppedLevel(s.level), iso(at)],
    );
    await cancelBuildsForTarget(tx, { siteId: s.id }, at);
    return s.kind;
  }
  const [s] = await tx.query<{ id: string; building: string | null; level: number }>(
    'select id, building, level from region_slots where region_id = $1 and position = $2 for update',
    [regionId, target.position],
  );
  if (!s || s.level <= 0 || !s.building) return null;
  const level = droppedLevel(s.level);
  await tx.query(
    `update region_slots set level = $3, building = $4, burned_at = $5 where region_id = $1 and position = $2`,
    [regionId, target.position, level, level === 0 ? null : s.building, iso(at)],
  );
  await cancelBuildsForTarget(tx, { slotId: s.id }, at);
  if (s.building === 'barracks' && level === 0) {
    await cancelTrainingIn(tx, regionId, at);
  }
  return s.building;
}

/** Worker handler: the army reached its target. Idempotent (only a `marching` army fights, once). */
/** After a fight that did not keep the army there (or no fight at all), it walks home with its cargo. */
async function sendHomeFromTarget(
  tx: Queryable,
  a: ArmyLeg,
  firesAt: UtcMillis,
  loot: Record<string, number>,
) {
  const clash = await seasonClashClock(tx, a.season_id);
  const clock = await seasonClock(tx, a.season_id);
  const back = clash
    ? planDailyClash(a.departs_at.getTime(), clash, a.arrives_at.getTime()).returnsAt
    : returnArrival(
        a.departs_at.getTime(),
        a.arrives_at.getTime(),
        firesAt,
        clock,
        await ownWalkMs(tx, a, clock),
      );
  const ev = await schedule(
    tx,
    a.season_id,
    ARMY_RETURNS_EVENT,
    { armyId: a.id, kingdomId: a.kingdom_id, legId: a.leg_id },
    back,
    `army_returns:${tripRef(a)}`,
  );
  const homeIndex = Math.max(0, a.path.lastIndexOf(a.origin_region_id));
  const path = a.path.slice(homeIndex).reverse();
  const cargo = Object.fromEntries(
    STOCK_RESOURCES.map((r) => [r, (a.cargo?.[r] ?? 0) + (loot[r] ?? 0)]).filter(
      ([, count]) => Number(count) > 0,
    ),
  );
  await tx.query(
    `update armies set status = 'returning', abroad = true, path = $2::jsonb, start_fraction = 0, departs_at = $3,
       arrives_at = $4, cargo = $5::jsonb, scheduled_event_id = $6 where id = $1`,
    [a.id, JSON.stringify(path), iso(firesAt), iso(back), JSON.stringify(cargo), ev],
  );
  await scheduleHomeBorder(tx, a, path, 0, firesAt, back);
  await rerouteOrphanedReturns(tx, a.kingdom_id, firesAt);
}

export async function completeArrival(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
  guardRemaining?: Map<string, number>,
): Promise<void> {
  const armyId = typeof payload.armyId === 'string' ? payload.armyId : null;
  if (!armyId) throw new Error('army_arrives: payload has no armyId');
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'marching' || !sameLeg(a, payload)) return;
  const units = await armyUnits(tx, a.id);
  if (Object.values(units).every((n) => !n)) {
    // Everyone deserted on the road (unpaid wages): nobody arrives, nothing is fought.
    await retireArmy(tx, a.id, firesAt);
    await resolveWarning(tx, tripRef(a), firesAt);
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
    await standArmy(tx, a, region.id, firesAt);
    await depositCargo(tx, a, firesAt);
    await resolveWarning(tx, tripRef(a), firesAt);
    await recomputeEconomy(tx, a.kingdom_id, firesAt);
    return;
  }

  const defenderId = region.owner_kingdom_id;
  // Decisions 2026-12-14: no battle against a pact partner, nor against an owner who never got this
  // army's warning (the region changed hands during the march). The army goes home.
  const partner = defenderId && (await findActivePact(tx, a.season_id, a.kingdom_id, defenderId, firesAt));
  const unwarned = defenderId && a.warned_kingdom_id !== defenderId;
  if (partner || unwarned) {
    await sendHomeFromTarget(tx, a, firesAt, {});
    await resolveWarning(tx, tripRef(a), firesAt);
    await recomputeEconomy(tx, a.kingdom_id, firesAt);
    const player = await playerOf(tx, a.kingdom_id);
    if (player)
      await enqueuePush(tx, player, {
        title: 'الجيش راجع',
        body: partner
          ? `${region.name} بقت أرض حليف ليك بعهد عدم اعتداء، فالجيش رجع من غير معركة`
          : `${region.name} اتغيّر صاحبها قبل ما الجيش يوصل، فرجع من غير معركة`,
        url: '/',
      });
    return;
  }
  if (await seasonIsCombatV6(tx, a.season_id)) {
    await completeArrivalV6(tx, a, region, units, payload, firesAt);
    return;
  }
  await tx.query("update armies set status = 'fighting' where id = $1", [a.id]);
  const isV5 = await seasonIsCombatV5(tx, a.season_id);
  const isV4 = !isV5 && (await seasonIsCombatV4(tx, a.season_id));
  const aid = guardRemaining ? await defendingAid(tx, region.id, firesAt) : undefined;
  let aidDeployed = false;
  const seed = newSeed();
  const simCfg = isV4 || isV5 ? undefined : await seasonBattleSim(tx, a.season_id);
  // Every battle of the season (march, raid, bandits, daily clash) uses the season's ruleset.
  let defence: { militia: number; fortLevel: number };
  let fought:
    | ReturnType<typeof simulateBattle>
    | ReturnType<typeof simulateBattleV4>
    | ReturnType<typeof simulateBattleV5>;
  if (isV5) {
    const d5 = await resolveRegionDefenceV5(tx, region.id, guardRemaining?.get(region.id));
    defence = d5;
    const attack = await resolveArmyAttackV5(tx, a.id, d5.arena);
    const arena = aid ? { ...d5.arena, squadCap: d5.arena.squadCap + 1 } : d5.arena;
    const side = aid ? reserveAidV5(arena, d5.side, aid, d5.militia) : d5.side;
    aidDeployed = Boolean(aid);
    fought = simulateBattleV5(attack, side, arena, seed);
  } else {
    const attack = await resolveArmyAttack(tx, a.id);
    const d = await resolveRegionDefence(tx, region.id, guardRemaining?.get(region.id));
    defence = d;
    const arena = { terrain: ARENA_TERRAIN[region.terrain], fortLevel: d.fortLevel, fordKey: region.id };
    let side = d.side;
    if (aid) {
      const board = isV4 ? BATTLE_SIM_V4.base.board : simCfg?.board;
      if (!board) throw new Error('missing battle board for aid placement');
      const { rows, cols } = board;
      const col = Math.floor(aid.slot / rows);
      const row = aid.slot % rows;
      const canPlace = col < cols;
      const local = canPlace
        ? side.squads.map((s) => (s.col === col && s.row === row ? { ...s, col: null, row: null } : s))
        : side.squads;
      side = {
        ...side,
        squads: [
          { unit: aid.unit, size: aid.count, col: canPlace ? col : null, row: canPlace ? row : null },
          ...local,
        ],
      };
      aidDeployed = true;
    }
    fought = isV4
      ? simulateBattleV4(
          attack,
          side,
          arena,
          seed,
          aid ? { ...BATTLE_SIM_V4, maxSquadsPerSide: BATTLE_SIM_V4.maxSquadsPerSide + 1 } : undefined,
        )
      : simulateBattle(
          attack,
          side,
          arena,
          seed,
          aid && simCfg ? { ...simCfg, maxSquads: simCfg.maxSquads + 1 } : simCfg,
        );
  }
  const won = fought.result.winner === 'attacker';
  const attackerLeft = afterFight(units, fought.result.attacker.start, survivorsOf(fought.result.attacker));
  const garrison = await regionTroops(tx, region.id);
  let defenderLeft = survivorsOf(fought.result.defender);
  let aidAlive = aid?.count ?? 0;
  if (guardRemaining) {
    // The guard is appended after regular garrison squads (or is the whole defence if empty).
    // Track per-squad alive & active state across logged deaths, heals, routs, and cohesion break pursuit,
    // not a proportional approximation of real levy.
    let guardStart = defence.militia;
    const guardSquads = new Map<number, { alive: number; active: boolean }>();
    for (const s of [...fought.log.squads].reverse()) {
      if (s.side !== 'defender' || guardStart <= 0) continue;
      guardSquads.set(s.id, { alive: s.size, active: true });
      guardStart -= s.size;
    }
    if (guardStart !== 0) throw new Error('daily_clash: guard allocation mismatch');
    const aidSquad = aidDeployed ? fought.log.squads.find((s) => s.side === 'defender') : undefined;
    const trackedAid = aidSquad ? { alive: aidSquad.size, active: true } : undefined;
    if (aidSquad && trackedAid) guardSquads.set(aidSquad.id, trackedAid);
    if (isSimV4Log(fought.log) || isSimV5Log(fought.log)) {
      // V4 and V5 logs share the event kinds used here (hit.killed, heal.back, death, rout, break).
      const pursuit = isSimV5Log(fought.log)
        ? BATTLE_SIM_V5.cohesion.pursuit
        : BATTLE_SIM_V4.cohesion.pursuit;
      for (const e of fought.log.events) {
        if (e.kind === 'hit') {
          const g = guardSquads.get(e.target);
          if (g) g.alive -= e.killed;
        } else if (e.kind === 'heal') {
          const g = guardSquads.get(e.target);
          if (g) g.alive += e.back;
        } else if (e.kind === 'death') {
          const g = guardSquads.get(e.s);
          if (g) {
            g.alive = 0;
            g.active = false;
          }
        } else if (e.kind === 'rout') {
          const g = guardSquads.get(e.s);
          if (g) g.active = false;
        } else if (e.kind === 'break' && e.side === 'defender') {
          for (const g of guardSquads.values()) {
            if (g.active && g.alive > 0) g.alive -= Math.round(g.alive * pursuit);
          }
        }
      }
    } else {
      const pursuit = simCfg?.experiment?.cohesion
        ? (simCfg.experiment.cohesionParams?.pursuit ?? COHESION.pursuit)
        : 0;
      for (const round of fought.log.rounds)
        for (const e of round) {
          if (e.t === 'hit') {
            const g = guardSquads.get(e.to);
            if (g) g.alive -= e.kill;
          } else if (e.t === 'heal') {
            const g = guardSquads.get(e.to);
            if (g) g.alive += e.back;
          } else if (e.t === 'die') {
            const g = guardSquads.get(e.s);
            if (g) {
              g.alive = 0;
              g.active = false;
            }
          } else if (e.t === 'rout') {
            const g = guardSquads.get(e.s);
            if (g) g.active = false;
          } else if (e.t === 'break' && e.side === 'defender') {
            for (const g of guardSquads.values()) {
              if (g.active && g.alive > 0) g.alive -= Math.round(g.alive * pursuit);
            }
          }
        }
    }
    if (aid && aidSquad && trackedAid) {
      guardSquads.delete(aidSquad.id);
      aidAlive = trackedAid.alive;
      defenderLeft = { ...defenderLeft, [aid.unit]: (defenderLeft[aid.unit] ?? 0) - aidAlive };
    }
    let guardAlive = 0;
    for (const g of guardSquads.values()) guardAlive += g.alive;
    if (guardAlive < 0 || guardAlive > defence.militia)
      throw new Error('daily_clash: invalid guard survivors');
    guardRemaining.set(region.id, guardAlive);
    defenderLeft = { ...defenderLeft, levy: Math.max(0, (defenderLeft.levy ?? 0) - guardAlive) };
  }
  const paidStart = { ...fought.result.defender.start };
  if (aid && aidDeployed) paidStart[aid.unit] = (paidStart[aid.unit] ?? 0) - aid.count;
  const defenderSurvivors = guardRemaining
    ? afterFight(garrison, { ...paidStart, levy: (paidStart.levy ?? 0) - defence.militia }, defenderLeft)
    : paidDefenceSurvivors(garrison, fought.result.defender.start, defenderLeft, defence.militia);
  const occupied = won && a.goal === 'occupy';
  if (aid) await settleAid(tx, aid, aidAlive, occupied, firesAt);
  if (occupied) guardRemaining?.set(region.id, 0);
  if (!occupied || defenderId) {
    const retreat = occupied && defenderId ? await homeRegion(tx, defenderId, []) : undefined;
    await settleDefenders(tx, region.id, occupied && !retreat ? {} : defenderSurvivors, firesAt, retreat);
  }
  if (occupied) await tx.query('delete from garrisons where region_id = $1', [region.id]);

  const effect: Record<string, unknown> = {};
  const campaign = await campaignForBattle(tx, a.leg_id);
  if (campaign) effect.campaignId = campaign;
  if (aid && aidDeployed) {
    effect.aid = {
      senderId: aid.sender_id,
      unit: aid.unit,
      dispatched: aid.count,
      lost: aid.count - aidAlive,
    };
  }
  let loot: Record<string, number> = {};
  if (won && a.goal === 'raid' && a.raid_action === 'loot' && defenderId) {
    const stock = await lockStock(tx, defenderId);
    const alreadyCarried = STOCK_RESOURCES.reduce((total, r) => total + (a.cargo?.[r] ?? 0), 0);
    loot = {
      ...lootPlan(stockAt(stock, firesAt), Math.max(0, carryCapacity(attackerLeft) - alreadyCarried)),
    };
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
    await occupy(tx, a.season_id, region.id, a.kingdom_id, firesAt, defenderId);
    await recallAidAfterOccupation(tx, region.id, firesAt);
    effect.occupied = true;
    if (defenderId) await rerouteOrphanedReturns(tx, defenderId, firesAt);
  }

  const battleId = await recordBattle(tx, {
    seasonId: a.season_id,
    kind: 'march',
    regionId: region.id,
    armyId: a.id,
    attackerKingdomId: a.kingdom_id,
    defenderKingdomId: defenderId,
    goal: a.goal ?? 'occupy',
    winner: fought.result.winner,
    effect,
    seed,
    log: fought.log,
    foughtAt: firesAt,
  });

  // The army: it stays as the new garrison, goes home with its loot, or is gone.
  await setArmyUnits(tx, a.id, attackerLeft);
  if (!armyTotal(attackerLeft)) {
    await retireArmy(tx, a.id, firesAt);
  } else if (occupied) {
    await standArmy(tx, a, region.id, firesAt);
    await depositCargo(tx, a, firesAt);
  } else {
    await sendHomeFromTarget(tx, a, firesAt, loot);
  }
  await recomputeEconomy(tx, a.kingdom_id, firesAt);
  if (defenderId) await recomputeEconomy(tx, defenderId, firesAt);

  await resolveWarning(tx, tripRef(a), firesAt);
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

/**
 * Combat V6 arrival (step 4). Same shape as the V5 path: sim once with a fresh secret seed, store seed + compact log,
 * then apply losses, occupation or loot, protection and the inbox. Differences, all from GDD §8 Combat V6:
 * - the region is closed to battles for 1 h after any battle; an army arriving earlier waits (its arrival is moved);
 * - the defence is the 12-slot formation; the reserve (garrison beyond it) does not fight;
 * - an attacker win by occupation sends the defender's survivors and reserve to the nearest connected own region
 *   with room under the 18 cap (what finds no room is lost); a defender win leaves the reserve in the garrison,
 *   where the next battle's formation fills the empty slots from it;
 * - a region with nobody in it is a walkover: no battle row, no seed, no log.
 */
async function completeArrivalV6(
  tx: Queryable,
  a: ArmyLeg,
  region: { id: string; name: string; terrain: TerrainId; owner_kingdom_id: string | null },
  units: SimCounts,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const defenderId = region.owner_kingdom_id;
  const until = await protectedUntil(tx, region.id);
  if (until && until > firesAt) {
    // Armies arriving inside the hour wait and fight when it ends (night truce still applies against players).
    const clock = await seasonClock(tx, a.season_id);
    const at = clock.truce && defenderId ? afterNightTruce(until) : until;
    const ev = await schedule(tx, a.season_id, ARMY_ARRIVES_EVENT, payload, at, `army_arrives:${tripRef(a)}:p${until}`);
    await tx.query('update armies set scheduled_event_id = $2 where id = $1', [a.id, ev]);
    return;
  }
  await tx.query("update armies set status = 'fighting' where id = $1", [a.id]);
  // Objective scoring: who counted as "above" is read before the battle changes anything.
  const ranks = defenderId ? await rankingV6(tx, a.season_id, firesAt) : [];
  const garrison = await regionTroops(tx, region.id);
  const defence = await resolveRegionDefenceV6(tx, region.id);
  const attack = await resolveArmyAttackV6(tx, a.id, a.kingdom_id);
  const seed = newSeed();
  const fought =
    defence.fighters.length && attack.fighters.length
      ? simulateCombatHex({
          attacker: attack.fighters,
          defender: defence.fighters,
          terrain: v6BattleTerrain(region.terrain),
          seed,
        })
      : null;
  const won = fought ? fought.result.winner === 'attacker' : attack.fighters.length > 0;
  const attackerLeft = fought ? afterSimV6(units, fought.result.attacker) : units;
  const defenderLeft = fought ? afterSimV6(garrison, fought.result.defender) : {};
  // Protected core: an occupy march that wins takes loot instead; the region and its reserve stay with the owner.
  const onCore = !!defenderId && (await isCoreRegion(tx, region.id));
  const core = a.goal === 'occupy' && onCore;
  const occupied = won && a.goal === 'occupy' && !core;

  const effect: Record<string, unknown> = {};
  const campaign = await campaignForBattle(tx, a.leg_id);
  if (campaign) effect.campaignId = campaign;
  // The defender's side of the region: survivors stay (defender win / raid), or leave with the reserve (occupation).
  await settleDefenders(tx, region.id, occupied ? {} : defenderLeft, firesAt);
  let loot: Record<string, number> = {};
  if (core) effect.core = true;
  // Core loot shield (GDD protected core): after a core loot the whole core is closed to loot for 4 h. An attack
  // arriving inside it still fights (no waiting, unlike the 1 h protection) but takes nothing.
  const shield = onCore && defenderId ? await coreLootShieldUntil(tx, defenderId) : null;
  const shielded = !!shield && shield > firesAt;
  if (shielded && won && ((a.goal === 'raid' && a.raid_action === 'loot') || core)) effect.lootShielded = true;
  if (won && ((a.goal === 'raid' && a.raid_action === 'loot') || core) && defenderId && !shielded) {
    const stock = await lockStock(tx, defenderId);
    const alreadyCarried = STOCK_RESOURCES.reduce((total, r) => total + (a.cargo?.[r] ?? 0), 0);
    loot = {
      ...lootPlan(stockAt(stock, firesAt), Math.max(0, carryCapacity(attackerLeft) - alreadyCarried)),
    };
    if (Object.keys(loot).length) {
      await writeStock(tx, defenderId, spendStock(stock, loot, firesAt));
      effect.loot = loot;
      if (onCore) await startCoreLootShield(tx, defenderId, firesAt);
    }
  }
  if (won && a.goal === 'raid' && a.raid_action === 'burn' && a.raid_target) {
    const burned = await burn(tx, region.id, a.raid_target, firesAt);
    if (burned) effect.burned = burned;
  }
  if (occupied) {
    await occupy(tx, a.season_id, region.id, a.kingdom_id, firesAt, defenderId);
    effect.occupied = true;
    if (defenderId) {
      const room = await connectedOwnRegions(tx, a.season_id, defenderId, region.id);
      const { placed, left } = await placeUnderCap(tx, room, defenderLeft, firesAt);
      effect.retreated = Object.values(placed).reduce((n, c) => n + armyTotal(c), 0);
      effect.lostInRetreat = armyTotal(left);
      await rerouteOrphanedReturns(tx, defenderId, firesAt);
    }
  }
  await protectRegion(tx, region.id, firesAt);

  const battleId = fought
    ? await recordBattle(tx, {
        seasonId: a.season_id,
        kind: 'march',
        regionId: region.id,
        armyId: a.id,
        attackerKingdomId: a.kingdom_id,
        defenderKingdomId: defenderId,
        goal: a.goal ?? 'occupy',
        winner: fought.result.winner,
        effect,
        seed,
        log: fought.log,
        foughtAt: firesAt,
      })
    : null;

  if (fought)
    await awardBattleObjectives(tx, {
      seasonId: a.season_id,
      battleId,
      attackerId: a.kingdom_id,
      defenderId,
      attackerWon: won,
      at: firesAt,
      ranks,
    });
  await setArmyUnits(tx, a.id, attackerLeft);
  if (!armyTotal(attackerLeft)) {
    await retireArmy(tx, a.id, firesAt);
  } else if (occupied) {
    // Survivors become the garrison (the region was just emptied, so they fit; the cap is enforced anyway).
    const around = await connectedOwnRegions(tx, a.season_id, a.kingdom_id, region.id);
    await placeUnderCap(tx, [region.id, ...around], attackerLeft, firesAt);
    await setArmyUnits(tx, a.id, {});
    await retireArmy(tx, a.id, firesAt);
    await depositCargo(tx, a, firesAt);
  } else {
    await sendHomeFromTarget(tx, a, firesAt, loot);
  }
  await recomputeEconomy(tx, a.kingdom_id, firesAt);
  if (defenderId) await recomputeEconomy(tx, defenderId, firesAt);

  await resolveWarning(tx, tripRef(a), firesAt);
  const names = await tx.query<{ id: string; name: string }>(
    'select id, name from kingdoms where id = any($1::uuid[])',
    [[a.kingdom_id, ...(defenderId ? [defenderId] : [])]],
  );
  const nameOf = (id: string | null) => names.find((n) => n.id === id)?.name ?? null;
  const link = battleId ? `/?battle=${battleId}` : '/';
  const sides: [string | null, 'attacker' | 'defender'][] = [
    [a.kingdom_id, 'attacker'],
    [defenderId, 'defender'],
  ];
  for (const [kingdom, role] of sides) {
    const player = await playerOf(tx, kingdom);
    if (!player) continue;
    const mine = (won ? 'attacker' : 'defender') === role;
    await addInbox(
      tx,
      kingdom,
      'battle',
      battleId ?? tripRef(a),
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
        ...(effect.core ? { core: true } : {}),
        ...(effect.lootShielded ? { lootShielded: true } : {}),
        ...(effect.retreated ? { retreated: effect.retreated } : {}),
        ...(effect.lostInRetreat ? { lostInRetreat: effect.lostInRetreat } : {}),
      },
      firesAt,
    );
    await enqueuePush(tx, player, {
      title: 'معركة خلصت',
      body: `${mine ? 'كسبت' : 'خسرت'} معركة ${region.name}. ${fought ? 'اتفرج على الإعادة' : 'الإقليم كان فاضي'}`,
      url: link,
    });
  }
}

// ----------------------------------------------------------------------------------------------
// return
// ----------------------------------------------------------------------------------------------

async function depositCargo(tx: Queryable, a: ArmyRow, at: UtcMillis) {
  const cargo = a.cargo ?? {};
  const gain = Object.fromEntries(
    STOCK_RESOURCES.filter((r) => (cargo[r] ?? 0) > 0).map((r) => [r, cargo[r]]),
  );
  if (Object.keys(gain).length) {
    const stock = await lockStock(tx, a.kingdom_id);
    await writeStock(tx, a.kingdom_id, addStock(stock, gain, at));
  }
  return gain;
}

/** Worker handler: the survivors are home. Idempotent (only a `returning` army is processed). */
export async function completeReturn(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const armyId = typeof payload.armyId === 'string' ? payload.armyId : null;
  if (!armyId) throw new Error('army_returns: payload has no armyId');
  const a = await lockArmy(tx, armyId);
  if (!a || a.status !== 'returning' || !sameLeg(a, payload)) return;
  const units = await armyUnits(tx, a.id);
  // Home is where it left from; if that was lost, the capital (never lost in this loop).
  const home = await homeRegion(tx, a.kingdom_id, [a.path.at(-1) ?? a.origin_region_id]);
  const settled = !!home && armyTotal(units) > 0;
  if (settled && (await seasonIsCombatV6(tx, a.season_id))) {
    // Combat V6: a barracks holds 18. Fill home, then the nearest connected own regions; what finds no room stays
    // home as a standing (free) army, never lost.
    const around = await connectedOwnRegions(tx, a.season_id, a.kingdom_id, home);
    const { left } = await placeUnderCap(tx, [home, ...around], units, firesAt);
    await setArmyUnits(tx, a.id, left);
    if (armyTotal(left) > 0) {
      await tx.query(
        `update armies set status = 'standing', region_id = $2, abroad = false, scheduled_event_id = null
         where id = $1`,
        [a.id, home],
      );
    } else await retireArmy(tx, a.id, firesAt);
  } else if (settled) await standArmy(tx, a, home, firesAt);
  else await retireArmy(tx, a.id, firesAt);
  const gain = settled ? await depositCargo(tx, a, firesAt) : {};
  await recomputeEconomy(tx, a.kingdom_id, firesAt);
  const player = await playerOf(tx, a.kingdom_id);
  if (home && armyTotal(units) > 0)
    await addInbox(
      tx,
      a.kingdom_id,
      'returned',
      tripRef(a),
      { regionName: await regionNameOf(tx, home), loot: gain },
      firesAt,
    );
  if (player && home && armyTotal(units) > 0) {
    await enqueuePush(tx, player, {
      title: 'الجيش رجع',
      body: Object.keys(gain).length
        ? `رجع ${await regionNameOf(tx, home)} ومعاه غنيمة`
        : `رجع ${await regionNameOf(tx, home)}`,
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
  const rows = await db.query<ActiveArmy & { color: number }>(
    `select a.*, k.color from armies a join kingdoms k on k.id = a.kingdom_id
     where a.season_id = $1 and (a.status in ('marching', 'returning') or
       (a.kingdom_id = $2 and a.status in ('moving', 'fighting')))
     order by a.created_order`,
    [seasonId, kingdomId],
  );
  if (!rows.length) return { armies: [], warnings: [] };
  const baseClock = await seasonClock(db, seasonId);
  const clash = await seasonClashClock(db, seasonId);
  const clock = clash ? { ...baseClock, truce: false } : baseClock;
  const all = rows.flatMap((a) => (a.status === 'standing' ? [] : a.path));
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
    const total = armyTotal(units);
    const base = {
      id: a.id,
      kingdomId: a.kingdom_id,
      color: a.color,
      mine,
      size: sizeBucket(total),
    };
    if (a.status === 'standing') {
      armies.push({
        ...base,
        status: 'idle',
        name: a.name,
        regionId: a.region_id,
        units,
        from: a.region_id,
        to: a.region_id,
        progress: 0,
        legEndsAt: now,
        targetRegionId: null,
        arrivesAt: null,
      });
      continue;
    }
    const incoming = !mine && a.status === 'marching' && a.warned_at !== null && own.has(a.target_region_id);
    const travelClock = a.status === 'moving' ? { ...clock, truce: false } : clock;
    const cum = a.status === 'moving' ? a.path.map((_, i) => i) : pathHours(terrain, roads, a.path);
    const pos = armyPositionAt(toTimes(a), cum, now, travelClock);
    if (!mine && !incoming && !visible.has(pos.from) && !visible.has(pos.to)) continue;
    const view: MapArmyView = {
      ...base,
      status: a.status,
      from: pos.from,
      to: pos.to,
      progress: pos.progress,
      legEndsAt: legEndsAt(toTimes(a), cum, pos, travelClock),
      targetRegionId:
        mine || incoming
          ? a.status === 'returning'
            ? (a.path.at(-1) ?? a.origin_region_id)
            : a.target_region_id
          : null,
      arrivesAt: mine || incoming ? a.arrives_at.getTime() : null,
    };
    if (mine) {
      if (a.goal) view.goal = a.goal;
      view.name = a.name;
      view.regionId = a.region_id;
      view.raidAction = a.raid_action;
      view.units = units;
      if (Object.keys(a.cargo ?? {}).length) view.cargo = a.cargo;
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
