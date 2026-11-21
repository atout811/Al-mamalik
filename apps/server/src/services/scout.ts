import {
  estimateBattle,
  isUnitId,
  marchArrival,
  routeToFirstFight,
  roadEntrySide,
  sanitizeAttackPlan,
  SCOUTING,
  snapshotFromLog,
  troopRange,
  unitTotal,
  type ScoutSnapshot,
  type SiegeLog,
  type VisibleDefence,
} from '@mamalik/shared';
import { getSeasonMap, type MapRegion, type MapView } from './map.ts';
import { cleanUnits } from './kingdoms.ts';
import type { MarchInput } from './army.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { activePact } from './treaties.ts';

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
  return { scout: visible.kind === 'last_seen' ? visible.scout : null, visible };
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
  const target = map.regions.find((r) => r.id === route.path.at(-1));
  if (!target) throw new ApiError(404, 'not_found');
  const previous = map.regions.find((r) => r.id === route.path.at(-2));
  const plan = sanitizeAttackPlan(input.plan);
  const visible = await visibleDefence(db, input.userId, map, target);
  const arrivesAt = marchArrival(input.now, route.hours, units);
  const pact =
    target.ownerKingdomId && target.ownerKingdomId !== input.kingdomId
      ? await activePact(db, input.kingdomId, target.ownerKingdomId, input.now)
      : undefined;
  return {
    targetRegionId: target.id,
    ...(pact ? { breakPactId: pact.id } : {}),
    arrivesAt,
    serverNow: input.now,
    estimate: estimateBattle(
      units,
      {
        ...plan,
        ...(!target.isCapital && previous ? { side: roadEntrySide(previous, target) } : {}),
      },
      visible,
    ),
  };
}
