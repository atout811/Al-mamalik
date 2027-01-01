import {
  DEFAULT_ARMY_NAME,
  ECONOMY_START,
  ERA1_STARTER_UNITS,
  addArmyCounts,
  canRaiseArmy,
  type SimCounts,
  type SimUnit,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

const iso = (at: UtcMillis) => new Date(at).toISOString();
type UnitRow = { unit_type: SimUnit; count: number };
const counts = (rows: UnitRow[]): SimCounts => Object.fromEntries(rows.map((r) => [r.unit_type, r.count]));

interface ArmyRecord {
  id: string;
  season_id: string;
  kingdom_id: string;
  name: string;
  goal: 'occupy' | 'raid' | null;
  raid_action: 'loot' | 'burn' | null;
  raid_target: { type: 'site' | 'slot'; position: number } | null;
  warned_at: Date | null;
  warned_kingdom_id: string | null;
  start_fraction: number;
  cargo: Record<string, number>;
  march_kit: unknown;
  leg_id: string | null;
  scheduled_event_id: string | null;
  legacy_detachment: boolean;
  abroad: boolean;
}

export type ArmyLeg = ArmyRecord & {
  status: 'moving' | 'marching' | 'fighting' | 'returning';
  region_id: null;
  origin_region_id: string;
  target_region_id: string;
  path: string[];
  departs_at: Date;
  arrives_at: Date;
};

export type ActiveArmy = ArmyLeg | (ArmyRecord & { status: 'standing'; region_id: string });
export type ArmyRow = ActiveArmy | (ArmyRecord & { status: 'done'; region_id: null });

export async function lockArmy(tx: Queryable, id: string): Promise<ArmyRow | undefined> {
  return (await tx.query<ArmyRow>('select * from armies where id = $1 for update', [id]))[0];
}

export async function standingArmy(tx: Queryable, kingdomId: string, id: string) {
  const a = await lockArmy(tx, id);
  if (!a || a.kingdom_id !== kingdomId || a.legacy_detachment) throw new ApiError(404, 'not_found');
  if (a.status !== 'standing')
    throw new ApiError(409, 'bad_request', { hint: 'This army must be standing in a region.' });
  return a;
}

export async function armyUnits(q: Queryable, armyId: string): Promise<SimCounts> {
  return counts(
    await q.query<UnitRow>('select unit_type, count from army_units where army_id = $1 and count > 0', [
      armyId,
    ]),
  );
}

export async function setArmyUnits(tx: Queryable, armyId: string, units: SimCounts): Promise<void> {
  await tx.query('delete from army_units where army_id = $1', [armyId]);
  for (const [unit, count] of Object.entries(units))
    if (count)
      await tx.query('insert into army_units (army_id, unit_type, count) values ($1, $2, $3)', [
        armyId,
        unit,
        count,
      ]);
}

export async function addToReserve(tx: Queryable, regionId: string, units: SimCounts, at: UtcMillis) {
  for (const [unit, count] of Object.entries(units)) {
    if (!count) continue;
    await tx.query(
      `insert into garrisons (region_id, unit_type, count, updated_at) values ($1, $2, $3, $4)
       on conflict (region_id, unit_type) do update set count = garrisons.count + excluded.count,
         updated_at = excluded.updated_at`,
      [regionId, unit, count, iso(at)],
    );
  }
}

async function takeReserve(tx: Queryable, regionId: string): Promise<SimCounts> {
  return counts(
    await tx.query<UnitRow>('delete from garrisons where region_id = $1 returning unit_type, count', [
      regionId,
    ]),
  );
}

/**
 * Deducts `requested` soldiers from a region's stationed forces (garrison plus any pre-migration standing
 * armies in that region, folding leftovers back into the region's garrison).
 */
export async function takeRegionTroops(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  requested: SimCounts,
  at: UtcMillis,
): Promise<void> {
  const legacyArmies = await tx.query<{ id: string }>(
    "select id from armies where kingdom_id = $1 and region_id = $2 and status = 'standing' order by created_order for update",
    [kingdomId, regionId],
  );
  const reserve = await takeReserve(tx, regionId);
  const legacyUnits = await Promise.all(legacyArmies.map((a) => armyUnits(tx, a.id)));
  const total = addArmyCounts(reserve, ...legacyUnits);
  const remaining: SimCounts = {};
  for (const [unit, haveRaw] of Object.entries(total)) {
    const have = haveRaw ?? 0;
    const need = requested[unit as SimUnit] ?? 0;
    if (need > have) throw new ApiError(409, 'not_enough_troops');
    if (have > need) remaining[unit as SimUnit] = have - need;
  }
  for (const [unit, needRaw] of Object.entries(requested)) {
    const need = needRaw ?? 0;
    if (need > (total[unit as SimUnit] ?? 0)) throw new ApiError(409, 'not_enough_troops');
  }
  for (const a of legacyArmies) {
    await setArmyUnits(tx, a.id, {});
    await retireArmy(tx, a.id, at);
  }
  await addToReserve(tx, regionId, remaining, at);
}

export async function canFoundArmy(_tx: Queryable, _kingdomId: string) {
  return canRaiseArmy(0);
}

export async function createArmy(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  units: SimCounts,
  name = DEFAULT_ARMY_NAME,
): Promise<string> {
  const [row] = await tx.query<{ id: string }>(
    `insert into armies (season_id, kingdom_id, status, region_id, name)
     select season_id, id, 'standing', $2, $3 from kingdoms where id = $1 returning id`,
    [kingdomId, regionId, name],
  );
  if (!row) throw new Error('army kingdom missing');
  await setArmyUnits(tx, row.id, units);
  return row.id;
}

export async function foundRoyalArmy(_tx: Queryable, _kingdomId: string, _capitalId: string, _name: string) {
  // Region forces live directly in `garrisons`; no standing royal army is created.
}

/** The soldiers a kingdom has on its first day, in equal parts of the first era's kinds. */
export async function giveFirstSoldiers(tx: Queryable, capitalId: string, at: UtcMillis) {
  const each = Math.floor(ECONOMY_START.soldiers / ERA1_STARTER_UNITS.length);
  await addToReserve(tx, capitalId, Object.fromEntries(ERA1_STARTER_UNITS.map((u) => [u, each])), at);
}

export async function receiveTraining(
  tx: Queryable,
  _kingdomId: string,
  regionId: string,
  units: SimCounts,
  at: UtcMillis,
) {
  await addToReserve(tx, regionId, units, at);
}

export async function retireArmy(tx: Queryable, id: string, at: UtcMillis) {
  await tx.query(
    `update armies set status = 'done', region_id = null, finished_at = $2, cargo = '{}',
        scheduled_event_id = null, abroad = false where id = $1`,
    [id, iso(at)],
  );
}

export async function standArmy(tx: Queryable, a: ArmyRow, regionId: string, at: UtcMillis) {
  const units = await armyUnits(tx, a.id);
  await addToReserve(tx, regionId, units, at);
  await setArmyUnits(tx, a.id, {});
  await retireArmy(tx, a.id, at);
}

export async function homeRegion(tx: Queryable, kingdomId: string, preferred: readonly string[]) {
  const [home] = await tx.query<{ id: string }>(
    `select r.id from regions r join kingdoms k on k.id = r.owner_kingdom_id
     where k.id = $1 and (r.id = any($2::uuid[]) or r.id = k.capital_region_id)
     order by array_position($2::uuid[], r.id) nulls last limit 1`,
    [kingdomId, [...preferred]],
  );
  return home?.id;
}

// Kept as one projection so defence, scouting and the old map garrison field use the same totals.
export const REGION_TROOPS_SQL = `
  select region_id, unit_type, count from garrisons
  union all
  select a.region_id, u.unit_type, u.count from armies a join army_units u on u.army_id = a.id
  where a.status = 'standing'`;

export async function regionTroops(q: Queryable, regionId: string): Promise<SimCounts> {
  return counts(
    await q.query<UnitRow>(
      `select unit_type, sum(count)::int as count from (${REGION_TROOPS_SQL}) troops
     where region_id = $1 and count > 0 group by unit_type`,
      [regionId],
    ),
  );
}

export async function settleDefenders(
  tx: Queryable,
  regionId: string,
  survivors: SimCounts,
  at: UtcMillis,
  retreatTo?: string,
) {
  const armies = await tx.query<{ id: string }>(
    "select id from armies where region_id = $1 and status = 'standing' order by created_order",
    [regionId],
  );
  await takeReserve(tx, regionId);
  for (const a of armies) {
    await setArmyUnits(tx, a.id, {});
    await retireArmy(tx, a.id, at);
  }
  await addToReserve(tx, retreatTo ?? regionId, survivors, at);
}
