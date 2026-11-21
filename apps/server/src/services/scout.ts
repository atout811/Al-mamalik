import {
  abroadReason,
  abroadSurcharge,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyAtHome,
  armyUpkeep,
  describeOwner,
  estimateBattle,
  incomeWarnings,
  isUnitId,
  kingdomUpkeep,
  marchTimeline,
  RESOURCE_IDS,
  regionExposure,
  routeToFirstFight,
  roadEntrySide,
  sanitizeAttackPlan,
  SCOUTING,
  snapshotFromLog,
  troopRange,
  unitTotal,
  type ResourceAmounts,
  type ResourceId,
  type ScoutSnapshot,
  type SiegeLog,
  type VisibleDefence,
} from '@mamalik/shared';
import { getSeasonMap, type MapRegion, type MapView } from './map.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { applyDrops, type MarchInput } from './army.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { activePact } from './treaties.ts';
import { strengthOf } from './lateGame.ts';

/**
 * Last-seen data for an enemy region: what the player's own latest fight there showed (walls, gate, towers
 * and the defenders counted then). Hidden traps and the defence rule never appear. `null` = never seen.
 * (Spies are a later milestone; a fight is the only way to see a capital for now.)
 */
export async function getScout(
  db: Db,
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
    `select log, fought_at from battles where attacker_kingdom_id = $1 and region_id = $2 and defender_kingdom_id is not distinct from $3::uuid
     order by fought_at desc limit 1`,
    [kingdomId, regionId, ownerId],
  );
  if (!row || row.log.version !== 2) return null;
  return snapshotFromLog(row.log, regionId, row.fought_at.getTime());
}

async function visibleDefence(
  db: Db,
  userId: string,
  map: MapView,
  region: MapRegion,
): Promise<VisibleDefence> {
  const { ownerKingdomId, terrain, fortLevel } = region;
  if (ownerKingdomId === map.myKingdomId) return { kind: 'friendly' };
  if (!ownerKingdomId) return { kind: 'bandits', troops: region.banditRange, terrain, fortLevel };

  const scout = await getScout(db, userId, map.myKingdomId, region.id, ownerKingdomId);
  if (scout) return { kind: 'last_seen', scout, isCapital: region.isCapital, fortLevel };
  const owned = new Set(map.regions.filter((r) => r.ownerKingdomId === map.myKingdomId).map((r) => r.id));
  const adjacent = map.edges.some(
    ({ a, b }) => (a === region.id && owned.has(b)) || (b === region.id && owned.has(a)),
  );
  if (!adjacent) return { kind: 'unknown' };
  const [garrison] = await db.query<{ units: Record<string, number> }>(
    "select units from armies where region_id = $1 and kingdom_id = $2 and status = 'stationed'",
    [region.id, ownerKingdomId],
  );
  const troops = troopRange(unitTotal(cleanUnits(garrison?.units ?? {})), SCOUTING.adjacentRangeStep);
  return { kind: 'adjacent', troops, terrain, fortLevel, isCapital: region.isCapital };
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
  const visible = await visibleDefence(db, userId, map, target);
  return {
    scout: visible.kind === 'last_seen' ? visible.scout : null,
    visible,
    /** Named from the live map at this moment, so a region that changed hands is never called "bandits". */
    owner: describeOwner(target, map.myKingdomId),
    region: { id: target.id, name: target.name, isCapital: target.isCapital },
  };
}

export async function previewMarch(db: Db, input: MarchInput) {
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
  const previous = map.regions.find((r) => r.id === route.path.at(-2));
  const plan = sanitizeAttackPlan(input.plan);
  const visible = await visibleDefence(db, input.userId, map, target);
  const timeline = marchTimeline(input.now, route.hours, column);
  const arrivesAt = timeline.arrivesAt;
  const pact =
    target.ownerKingdomId && target.ownerKingdomId !== input.kingdomId
      ? await activePact(db, input.kingdomId, target.ownerKingdomId, input.now)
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
  const stock = kingdomRow ? resourcesFromRow(kingdomRow) : undefined;
  const rates = Object.fromEntries(RESOURCE_IDS.map((r) => [r, stock?.[r].ratePerHour ?? 0])) as Record<
    ResourceId,
    number
  >;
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
    },
    ...(pact ? { breakPactId: pact.id } : {}),
    /** Beating the #1 kingdom counts 1.5x in battle points (GDD). */
    vsLeader: !!map.scores.find((s) => s.kingdomId === target.ownerKingdomId)?.leader,
    leaderBountyMultiplier: map.lateGame.leaderBountyMultiplier,
    arrivesAt,
    travelHours: timeline.travelHours,
    truceDelayHours: timeline.truceDelayHours,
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
    estimate: estimateBattle(
      column,
      {
        ...plan,
        ...(!target.isCapital && previous ? { side: roadEntrySide(previous, target) } : {}),
      },
      visible,
      { attacker: await strengthOf(db, input.kingdomId) },
    ),
  };
}
