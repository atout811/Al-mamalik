// Scouting is parked for v2 (see docs/progress.md); its routes are not wired. Only previewMarch is still used.
import {
  abroadReason,
  abroadSurcharge,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyAtHome,
  armyUpkeep,
  describeOwner,
  estimateBattle,
  incomeWarnings,
  hoursUntilEmpty,
  isUnitId,
  kingdomUpkeep,
  marchTimeline,
  RESOURCE_IDS,
  regionExposure,
  routeToFirstFight,
  roadEntrySide,
  sanitizeAttackPlan,
  SCOUTING,
  BUILDINGS,
  CAPITAL_BASE_POPULATION_CAP,
  STARTING_POPULATION,
  MS_PER_HOUR,
  snapshotFromLog,
  troopRange,
  troopShare,
  unitTotal,
  warGoals,
  WAR_CARD,
  type AttackGoal,
  type ResourceAmounts,
  type ResourceId,
  type ScoutSnapshot,
  type SiegeLog,
  type UnitCounts,
  type VisibleDefence,
} from '@mamalik/shared';
import { getSeasonMap, type MapRegion, type MapView } from './map.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { applyDrops, type MarchInput } from './army.ts';
import type { Db, Queryable } from '../db.ts';
import { politicalCommand, requireStock, settledStock, changeStock } from './politicsSupport.ts';
import { previewRaid } from './sites.ts';
import { previewGoal } from './raids.ts';
import { ApiError } from '../errors.ts';
import { activePact } from './treaties.ts';
import { strengthOf } from './lateGame.ts';
import { checkReserveAttack } from './seasons.ts';

/**
 * Last-seen data for an enemy region: what the player's own latest fight there showed (walls, gate, towers
 * and the defenders counted then). Hidden traps and the defence rule never appear. `null` = never seen.
 * (Spies are a later milestone; a fight is the only way to see a capital for now.)
 */
export async function getScout(
  db: Queryable,
  userId: string,
  kingdomId: string,
  regionId: string,
  ownerId: string | null,
): Promise<ScoutSnapshot | null> {
  const [kingdom] = await db.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (!kingdom || kingdom.player_id !== userId) throw new ApiError(404, 'not_found');
  const [row] = await db.query<{ log: SiegeLog; fought_at: Date }>(
    `select log, fought_at from battles where status = 'done' and attacker_kingdom_id = $1 and region_id = $2 and defender_kingdom_id is not distinct from $3::uuid
     order by fought_at desc limit 1`,
    [kingdomId, regionId, ownerId],
  );
  if (!row || row.log.version !== 2) return null;
  return snapshotFromLog(row.log, regionId, row.fought_at.getTime());
}

const maximumGarrison =
  CAPITAL_BASE_POPULATION_CAP +
  BUILDINGS.houses.maxLevel * (BUILDINGS.houses.effects?.populationCapPerLevel ?? 0) -
  STARTING_POPULATION;

async function visibleDefence(
  db: Queryable,
  userId: string,
  map: MapView,
  region: MapRegion,
  now: number,
): Promise<VisibleDefence> {
  const { ownerKingdomId, terrain, fortLevel } = region;
  if (ownerKingdomId === map.myKingdomId) return { kind: 'friendly' };
  if (!ownerKingdomId) return { kind: 'bandits', troops: region.banditRange, terrain, fortLevel };

  const [border] = await db.query<{ seen_at: Date; troops_min: number; troops_max: number }>(
    'select seen_at, troops_min, troops_max from border_scouts where kingdom_id = $1 and region_id = $2 and owner_id = $3',
    [map.myKingdomId, region.id, region.occupiedById ?? ownerKingdomId],
  );
  const sighting = border?.seen_at.getTime();
  if (border && sighting !== undefined && now - sighting < SCOUTING.freshHours * MS_PER_HOUR)
    return {
      kind: 'adjacent',
      troops: { min: border.troops_min, max: border.troops_max },
      terrain,
      fortLevel,
      isCapital: region.isCapital,
      seenAt: sighting,
    };

  const scout = await getScout(db, userId, map.myKingdomId, region.id, ownerKingdomId);
  const seenAt = Math.max(sighting ?? -Infinity, scout?.seenAt ?? -Infinity);
  return {
    kind: 'unknown',
    troops: { min: 0, max: maximumGarrison },
    ...(Number.isFinite(seenAt) ? { seenAt } : {}),
  };
}

export async function sendBorderScout(
  db: Db,
  input: { userId: string; kingdomId: string; regionId: string; now: number },
) {
  await politicalCommand(db, input, null, async (tx, mine) => {
    const [target] = await tx.query<{
      owner_kingdom_id: string | null;
      occupier: string | null;
      adjacent: boolean;
    }>(
      `select r.owner_kingdom_id, case when k.capital_region_id = r.id then k.overlord_kingdom_id end as occupier, exists (
        select 1 from region_adjacency e join regions ours
          on ours.id = case when e.region_a = r.id then e.region_b else e.region_a end
        where r.id in (e.region_a, e.region_b) and ours.owner_kingdom_id = $1
      ) as adjacent from regions r left join kingdoms k on k.id = r.owner_kingdom_id
       where r.id = $2 and r.season_id = $3 for update of r`,
      [mine.id, input.regionId, mine.season_id],
    );
    const owner = target?.owner_kingdom_id;
    if (!owner || owner === mine.id || !target.adjacent) throw new ApiError(409, 'scout_border_only');
    const stock = settledStock(mine, input.now);
    requireStock(stock.amounts, { gold: SCOUTING.borderScoutGold });
    const [garrison] = await tx.query<{ units: Record<string, number> }>(
      "select units from armies where region_id = $1 and kingdom_id = $2 and status = 'stationed'",
      [input.regionId, target.occupier ?? owner],
    );
    const count = unitTotal(cleanUnits(garrison?.units ?? {}));
    const range = troopRange(Math.max(1, count), SCOUTING.adjacentRangeStep);
    await tx.query(
      `insert into border_scouts (kingdom_id, region_id, owner_id, seen_at, troops_min, troops_max)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (kingdom_id, region_id) do update set owner_id = excluded.owner_id, seen_at = excluded.seen_at,
       troops_min = excluded.troops_min, troops_max = excluded.troops_max`,
      [
        mine.id,
        input.regionId,
        target.occupier ?? owner,
        new Date(input.now).toISOString(),
        count < SCOUTING.adjacentRangeStep ? 0 : range.min,
        range.max,
      ],
    );
    await changeStock(tx, mine, stock, { gold: -SCOUTING.borderScoutGold });
  });
  return scoutRegion(db, input.userId, input.kingdomId, input.regionId, input.now);
}

async function mapForKingdom(db: Db, userId: string, kingdomId: string, now: number) {
  const [kingdom] = await db.query<{ season_id: string }>(
    'select season_id from kingdoms where id = $1 and player_id = $2',
    [kingdomId, userId],
  );
  if (!kingdom) throw new ApiError(404, 'not_found');
  return getSeasonMap(db, userId, kingdom.season_id, now);
}

export async function scoutRegion(db: Db, userId: string, kingdomId: string, regionId: string, now: number) {
  const map = await mapForKingdom(db, userId, kingdomId, now);
  const target = map.regions.find((r) => r.id === regionId);
  if (!target) throw new ApiError(404, 'not_found');
  const visible = await visibleDefence(db, userId, map, target, now);
  return {
    scout:
      target.ownerKingdomId && target.ownerKingdomId !== map.myKingdomId
        ? await getScout(db, userId, map.myKingdomId, regionId, target.ownerKingdomId)
        : null,
    visible,
    /** Named from the live map at this moment, so a region that changed hands is never called "bandits". */
    owner: describeOwner(target, map.myKingdomId),
    region: { id: target.id, name: target.name, isCapital: target.isCapital },
  };
}

export async function previewMarch(db: Db, input: MarchInput, findEnough = false) {
  const map = await mapForKingdom(db, input.userId, input.kingdomId, input.now);
  if (Object.keys(input.units).some((id) => !isUnitId(id)))
    throw new ApiError(400, 'bad_request', { need: ['units'] });
  const units = cleanUnits(input.units);
  if (!unitTotal(units)) throw new ApiError(409, 'no_army');
  if (input.fromRegionId === input.targetRegionId) throw new ApiError(409, 'same_region');
  const [army] = await db.query<{ units: Record<string, number> }>(
    "select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'",
    [input.kingdomId, input.fromRegionId],
  );
  if (!army) throw new ApiError(409, 'no_army');
  for (const [unit, count] of Object.entries(units)) {
    if ((army.units[unit] ?? 0) < count)
      throw new ApiError(409, 'not_enough_units', {
        need: { [unit]: count },
        have: { [unit]: army.units[unit] ?? 0 },
      });
  }
  const route = routeToFirstFight(
    map.regions,
    map.edges,
    input.fromRegionId,
    input.targetRegionId,
    input.kingdomId,
  );
  if (!route) throw new ApiError(409, 'no_route');
  const { main: column, drops } = applyDrops(units, input.drops, route.path, map.regions, input.kingdomId);
  const target = map.regions.find((r) => r.id === route.path.at(-1));
  if (!target) throw new ApiError(404, 'not_found');
  if (!target.ownerKingdomId)
    await checkReserveAttack(db, map.seasonId, map.season.startsAt, target.id, input.now);
  const goal = input.goal ?? (input.mode === 'siege' && !route.blockedAt ? 'siege' : 'capture');
  const previous = map.regions.find((r) => r.id === route.path.at(-2));
  const plan = sanitizeAttackPlan(input.plan);
  const visible = await visibleDefence(db, input.userId, map, target, input.now);
  const timeline = marchTimeline(
    input.now,
    route.hours,
    column,
    target.isCapital && visible.kind !== 'friendly',
  );
  const arrivesAt = timeline.arrivesAt;
  const opponent = target.occupiedById ?? target.ownerKingdomId;
  const pact =
    opponent && opponent !== input.kingdomId
      ? await activePact(db, input.kingdomId, opponent, input.now)
      : undefined;

  // What the order does to the bills: before and after, with the abroad surcharge named.
  const name = (regionId: string) => map.regions.find((r) => r.id === regionId)?.name ?? '?';
  const owned = map.regions.filter((r) => r.ownerKingdomId === input.kingdomId);
  const ownedIds = new Set(owned.map((r) => r.id));
  const armyRows = await db.query<{
    status: string;
    region_id: string | null;
    target_region_id: string | null;
    units: Record<string, number>;
  }>('select status, region_id, target_region_id, units from armies where kingdom_id = $1', [
    input.kingdomId,
  ]);
  const now = armyRows.map((a) => ({
    status: a.status,
    regionId: a.region_id,
    targetRegionId: a.target_region_id,
    units: cleanUnits(a.units),
  }));
  const standing = cleanUnits(army.units);
  const leftBehind: Record<string, number> = { ...standing };
  for (const [unit, count] of Object.entries(units))
    leftBehind[unit] = (leftBehind[unit] ?? 0) - (count ?? 0);
  const left = cleanUnits(leftBehind);
  const hypothetical = [
    ...now.filter((a) => !(a.status === 'stationed' && a.regionId === input.fromRegionId)),
    ...(unitTotal(left) > 0
      ? [{ status: 'stationed', regionId: input.fromRegionId, targetRegionId: null, units: left }]
      : []),
    { status: 'marching', regionId: null, targetRegionId: target.id, units: column },
    ...drops.map((d) => ({
      status: 'marching',
      regionId: null,
      targetRegionId: d.regionId,
      units: d.units,
    })),
  ];
  const before = kingdomUpkeep(owned, now);
  const after = kingdomUpkeep(owned, hypothetical);
  const delta = Object.fromEntries(RESOURCE_IDS.map((r) => [r, after[r] - before[r]])) as ResourceAmounts;
  const [kingdomRow] = await db.query<KingdomRow>('select * from kingdoms where id = $1', [input.kingdomId]);
  const [targetOwner] =
    target.ownerKingdomId && target.ownerKingdomId !== input.kingdomId
      ? await db.query<{ overlord_kingdom_id: string | null }>(
          'select overlord_kingdom_id from kingdoms where id = $1',
          [target.ownerKingdomId],
        )
      : [];
  const ownVassal = targetOwner?.overlord_kingdom_id === input.kingdomId;
  const ownOverlord = !!targetOwner && kingdomRow?.['overlord_kingdom_id'] === target.ownerKingdomId;
  const directEnemy = !route.blockedAt && !!targetOwner && !ownVassal && !ownOverlord;
  const goalOwner = directEnemy && !target.occupiedById ? target.ownerKingdomId : null;
  const troops = unitTotal(column);
  const quoteGoal = (wanted: AttackGoal) =>
    previewGoal(db, {
      goal: wanted,
      burnTarget: wanted === 'burn' ? input.burnTarget : undefined,
      ownerId: goalOwner,
      regionId: target.id,
      isCapital: target.isCapital,
      legacySiege: input.goal === undefined && input.mode === 'siege',
      troops,
      now: input.now,
      attacker: kingdomRow,
    });
  const [plunder, burn] = await Promise.all([quoteGoal('plunder'), quoteGoal('burn')]);
  const { goals, breaksPact } = warGoals({
    isCapital: target.isCapital,
    ownVassal,
    pactPartner: !!pact,
    plunderStock: plunder.plunder?.total ?? 0,
    burnTargets: burn.burn?.targets ?? [],
    plunderProtected: plunder.blocked === 'plunder_protected',
    occupied: !!target.occupiedById,
  });
  const strength = { attacker: await strengthOf(db, input.kingdomId) };
  const attack = {
    ...plan,
    ...(!target.isCapital && previous ? { side: roadEntrySide(previous, target) } : {}),
  };
  const estimate = estimateBattle(column, attack, visible, strength);
  const winShare = estimate.winShare ?? null;
  let enoughUnits: UnitCounts | null = null;
  if (findEnough && directEnemy && winShare !== null && drops.length === 0) {
    const steps = Math.round(1 / WAR_CARD.enoughStepShare);
    const threshold = WAR_CARD.oddsSteps.find(({ label }) => label === WAR_CARD.enoughTarget)?.at ?? 1;
    const tried = new Set<string>();
    for (let step = 1; step <= steps; step += 1) {
      const subset = troopShare(standing, step / steps);
      const key = JSON.stringify(subset);
      if (tried.has(key)) continue;
      tried.add(key);
      const fair =
        unitTotal(subset) === unitTotal(column) && unitTotal(column) === unitTotal(standing)
          ? winShare
          : estimateBattle(subset, attack, visible, strength).winShare;
      if ((fair ?? 0) >= threshold) {
        enoughUnits = subset;
        break;
      }
    }
  }
  const stock = kingdomRow ? resourcesFromRow(kingdomRow) : undefined;
  const rates = Object.fromEntries(RESOURCE_IDS.map((r) => [r, stock?.[r].ratePerHour ?? 0])) as Record<
    ResourceId,
    number
  >;
  const foodEmptyIn = stock
    ? hoursUntilEmpty({ ...stock.food, ratePerHour: rates.food - delta.food }, input.now)
    : null;
  const foodRunsOutAt =
    foodEmptyIn !== null && input.now + foodEmptyIn * MS_PER_HOUR <= arrivesAt
      ? input.now + foodEmptyIn * MS_PER_HOUR
      : null;
  const abroad = !armyAtHome(ownedIds, { status: 'marching', regionId: null, targetRegionId: target.id });
  const origin = map.regions.find((r) => r.id === input.fromRegionId);
  const originNeighbors = map.edges.flatMap((e) => {
    const other = e.a === input.fromRegionId ? e.b : e.b === input.fromRegionId ? e.a : null;
    const owner = other ? map.regions.find((r) => r.id === other) : undefined;
    return owner ? [{ ownerKingdomId: owner.ownerKingdomId }] : [];
  });
  const exposure = regionExposure(input.kingdomId, unitTotal(left), originNeighbors);
  return {
    targetRegionId: target.id,
    target: {
      regionId: target.id,
      name: target.name,
      isCapital: target.isCapital,
      owner: describeOwner(target, input.kingdomId),
      occupiedByName: target.occupiedByName,
      protectedUntil: target.protectedUntil,
    },
    ...(pact ? { breakPactId: pact.id, pactEndsAt: pact.ends_at?.getTime() } : {}),
    warGoals: directEnemy ? goals : [],
    warBreaksPact: directEnemy && breaksPact,
    winShare,
    ...(findEnough ? { enoughUnits } : {}),
    /** Beating the #1 kingdom counts 1.5x in battle points (GDD). */
    vsLeader: opponent !== input.kingdomId && !!map.scores.find((s) => s.kingdomId === opponent)?.leader,
    leaderBountyMultiplier: map.lateGame.leaderBountyMultiplier,
    arrivesAt,
    travelHours: timeline.travelHours,
    truceDelayHours: timeline.truceDelayHours,
    capitalWarningDelayHours: timeline.capitalWarningDelayHours,
    serverNow: input.now,
    upkeep: {
      /** Hourly bill of the column that marches on, as it stands at home and where it will be. */
      atHome: armyUpkeep(column, false, ARMY_ABROAD_UPKEEP_MULTIPLIER),
      whileAway: armyUpkeep(column, abroad, ARMY_ABROAD_UPKEEP_MULTIPLIER),
      abroad,
      surcharge: abroad ? abroadSurcharge(column, ARMY_ABROAD_UPKEEP_MULTIPLIER) : null,
      surchargeReason: abroad ? abroadReason() : null,
      /** Change to the kingdom's total hourly bill caused by this order. */
      delta,
      warnings: incomeWarnings(rates, delta),
      foodRunsOutAt,
    },
    leftBehind: {
      regionId: input.fromRegionId,
      name: origin?.name ?? name(input.fromRegionId),
      units: left,
      count: unitTotal(left),
      exposed: exposure.exposed,
      enemyBorder: exposure.enemyBorder,
    },
    drops: drops.map((d) => ({
      regionId: d.regionId,
      name: name(d.regionId),
      units: d.units,
      count: unitTotal(d.units),
    })),
    estimate,
    ...(input.raidSite
      ? {
          raid: await previewRaid(
            db,
            {
              id: target.id,
              terrain: target.terrain,
              hasIron: target.hasIron,
              foreign: !!target.ownerKingdomId && target.ownerKingdomId !== input.kingdomId,
              isCapital: target.isCapital,
            },
            input.raidSite,
            input.now,
          ),
        }
      : {}),
    goal: goal === 'plunder' ? plunder : goal === 'burn' ? burn : await quoteGoal(goal),
  };
}
