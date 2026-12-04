import {
  DEFAULT_ARMY_NAME,
  addArmyCounts,
  armyTotal,
  canRaiseArmy,
  distributeSurvivors,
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
  start_fraction: number;
  cargo: Record<string, number>;
  leg_id: string | null;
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

export async function canFoundArmy(tx: Queryable, kingdomId: string) {
  const [row] = await tx.query<{ n: number }>(
    "select count(*)::int as n from armies where kingdom_id = $1 and status <> 'done' and not legacy_detachment",
    [kingdomId],
  );
  return canRaiseArmy(row?.n ?? 0);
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

export async function foundRoyalArmy(tx: Queryable, kingdomId: string, capitalId: string, name: string) {
  await createArmy(tx, kingdomId, capitalId, await takeReserve(tx, capitalId), name);
}

export async function receiveTraining(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  units: SimCounts,
  at: UtcMillis,
) {
  const [oldest] = await tx.query<{ id: string }>(
    `select id from armies where kingdom_id = $1 and region_id = $2 and status = 'standing'
     order by created_order limit 1`,
    [kingdomId, regionId],
  );
  if (oldest) await setArmyUnits(tx, oldest.id, addArmyCounts(await armyUnits(tx, oldest.id), units));
  else if (await canFoundArmy(tx, kingdomId)) await createArmy(tx, kingdomId, regionId, units);
  else await addToReserve(tx, regionId, units, at);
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
  if (a.legacy_detachment) {
    await receiveTraining(tx, a.kingdom_id, regionId, units, at);
    await setArmyUnits(tx, a.id, {});
    await retireArmy(tx, a.id, at);
    return;
  }
  await setArmyUnits(tx, a.id, addArmyCounts(units, await takeReserve(tx, regionId)));
  await tx.query(
    `update armies set status = 'standing', region_id = $2, goal = null, raid_action = null,
        raid_target = null, origin_region_id = null, target_region_id = null, path = null,
        departs_at = null, arrives_at = null, warned_at = null, start_fraction = 0, cargo = '{}',
        scheduled_event_id = null, leg_id = null, abroad = false where id = $1`,
    [a.id, regionId],
  );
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
  const reserve = await takeReserve(tx, regionId);
  const units = await Promise.all(armies.map((a) => armyUnits(tx, a.id)));
  const [reserveLeft, ...armyLeft] = distributeSurvivors([reserve, ...units], survivors);
  await addToReserve(tx, retreatTo ?? regionId, reserveLeft ?? {}, at);
  for (const [i, a] of armies.entries()) {
    const left = armyLeft[i] ?? {};
    await setArmyUnits(tx, a.id, left);
    if (!armyTotal(left) && (retreatTo || armyTotal(units[i] ?? {}))) await retireArmy(tx, a.id, at);
    else if (retreatTo) await tx.query('update armies set region_id = $2 where id = $1', [a.id, retreatTo]);
  }
}
