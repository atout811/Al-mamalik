import {
  RESOURCE_IDS,
  type KingdomResources,
  type ResourceId,
  type ResourceState,
  type BattleLog,
  type TerrainId,
  type UnitCounts,
  isUnitId,
  populationUsed,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { getFortView, type FortView } from './fortify.ts';
import { getGarrisonView, type GarrisonView } from './garrison.ts';

export interface KingdomView {
  id: string;
  name: string;
  season: { id: string; name: string; status: string; startsAt: number; endsAt: number };
  capitalRegionId: string | null;
  resources: KingdomResources;
  population: number;
  populationCap: number;
  regions: { id: string; name: string; terrain: TerrainId; hasIron: boolean }[];
  buildings: { regionId: string; type: string; level: number }[];
  /** Soldiers trained, marching, stationed or in training orders, as population. */
  militaryPopulation: number;
  armies: {
    id: string;
    status: 'stationed' | 'marching';
    regionId: string | null;
    units: UnitCounts;
    targetRegionId: string | null;
    departsAt: number | null;
    arrivesAt: number | null;
  }[];
  training: {
    id: string;
    buildingType: string;
    unit: string;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
  }[];
  /** Foreign armies marching at one of my regions. Their size is hidden (no watchtower yet). */
  incoming: { armyId: string; fromKingdomName: string; targetRegionId: string; arrivesAt: number }[];
  battles: {
    id: string;
    regionName: string;
    role: 'attacker' | 'defender';
    opponentName: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    foughtAt: number;
    log: BattleLog;
  }[];
  fort: FortView;
  garrison: GarrisonView;
  queue: {
    id: string;
    regionId: string;
    type: string;
    targetLevel: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
  }[];
}

export type KingdomRow = Record<string, unknown> & {
  id: string;
  name: string;
  player_id: string;
  capital_region_id: string | null;
  resources_updated_at: Date;
  population: number;
  population_cap: number;
  season_id: string;
  season_name: string;
  season_status: string;
  starts_at: Date;
  ends_at: Date;
};

/** Drops zero entries and anything that is not a known unit. */
export function cleanUnits(units: Record<string, unknown>): UnitCounts {
  const out: Partial<Record<string, number>> = {};
  for (const [id, n] of Object.entries(units)) {
    if (isUnitId(id) && typeof n === 'number' && n > 0) out[id] = n;
  }
  return out;
}

export function resourcesFromRow(row: KingdomRow): KingdomResources {
  const out = {} as Record<ResourceId, ResourceState>;
  const updatedAt = row.resources_updated_at.getTime();
  for (const r of RESOURCE_IDS) {
    out[r] = {
      amount: Number(row[`${r}_amount`]),
      ratePerHour: Number(row[`${r}_rate_per_hour`]),
      cap: Number(row[`${r}_cap`]),
      updatedAt,
    };
  }
  return out;
}

/** A kingdom as its owner sees it. Other players get 404, not 403, so ids reveal nothing. */
export async function getOwnKingdom(db: Queryable, userId: string, kingdomId: string): Promise<KingdomView> {
  const [row] = await db.query<KingdomRow>(
    `select k.*, s.name as season_name, s.status as season_status, s.starts_at, s.ends_at
     from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and k.player_id = $2`,
    [kingdomId, userId],
  );
  if (!row) throw new ApiError(404, 'not_found');

  const regions = await db.query<{ id: string; name: string; terrain: TerrainId; has_iron: boolean }>(
    `select id, name, terrain, has_iron from regions where owner_kingdom_id = $1
     order by (id = $2) desc, name`,
    [kingdomId, row.capital_region_id],
  );
  const buildings = await db.query<{ region_id: string; type: string; level: number }>(
    'select region_id, type, level from buildings where kingdom_id = $1 order by type',
    [kingdomId],
  );

  const queue = await db.query<{
    id: string;
    region_id: string;
    building_type: string;
    target_level: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    started_at: Date | null;
    completes_at: Date | null;
  }>(
    `select id, region_id, building_type, target_level, status, position, started_at, completes_at
     from build_queue where kingdom_id = $1 and status in ('queued', 'in_progress')
     order by (status = 'in_progress') desc, completes_at, position`,
    [kingdomId],
  );

  const armyRows = await db.query<{
    id: string;
    status: 'stationed' | 'marching';
    region_id: string | null;
    units: Record<string, number>;
    target_region_id: string | null;
    departs_at: Date | null;
    arrives_at: Date | null;
  }>(
    `select id, status, region_id, units, target_region_id, departs_at, arrives_at
     from armies where kingdom_id = $1 order by status, arrives_at, id`,
    [kingdomId],
  );
  const trainRows = await db.query<{
    id: string;
    building_type: string;
    unit_type: string;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    started_at: Date | null;
    completes_at: Date | null;
  }>(
    `select id, building_type, unit_type, count, status, position, started_at, completes_at
     from training_queue where kingdom_id = $1 and status in ('queued', 'in_progress')
     order by building_type, (status = 'in_progress') desc, position`,
    [kingdomId],
  );
  const incoming = await db.query<{
    id: string;
    from_name: string;
    target_region_id: string;
    arrives_at: Date;
  }>(
    `select a.id, k.name as from_name, a.target_region_id, a.arrives_at
     from armies a join regions r on r.id = a.target_region_id join kingdoms k on k.id = a.kingdom_id
     where a.status = 'marching' and r.owner_kingdom_id = $1 and a.kingdom_id <> $1
     order by a.arrives_at, a.id`,
    [kingdomId],
  );
  const battleRows = await db.query<{
    id: string;
    region_name: string;
    attacker_kingdom_id: string;
    attacker_name: string;
    defender_name: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    fought_at: Date;
    log: BattleLog;
  }>(
    `select b.id, r.name as region_name, b.attacker_kingdom_id, ak.name as attacker_name, dk.name as defender_name,
            b.result, b.captured, b.fought_at, b.log
     from battles b join regions r on r.id = b.region_id
       join kingdoms ak on ak.id = b.attacker_kingdom_id left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.attacker_kingdom_id = $1 or b.defender_kingdom_id = $1
     order by b.fought_at desc limit 20`,
    [kingdomId],
  );
  let militaryPopulation = 0;
  for (const a of armyRows) militaryPopulation += populationUsed(cleanUnits(a.units));
  for (const t of trainRows) {
    if (isUnitId(t.unit_type)) militaryPopulation += populationUsed({ [t.unit_type]: t.count });
  }

  const fort = await getFortView(db, kingdomId);
  const garrison = await getGarrisonView(db, kingdomId);
  return {
    id: row.id,
    name: row.name,
    season: {
      id: row.season_id,
      name: row.season_name,
      status: row.season_status,
      startsAt: row.starts_at.getTime(),
      endsAt: row.ends_at.getTime(),
    },
    capitalRegionId: row.capital_region_id,
    resources: resourcesFromRow(row),
    population: row.population,
    populationCap: row.population_cap,
    regions: regions.map((r) => ({ id: r.id, name: r.name, terrain: r.terrain, hasIron: r.has_iron })),
    buildings: buildings.map((b) => ({ regionId: b.region_id, type: b.type, level: b.level })),
    militaryPopulation,
    armies: armyRows.map((a) => ({
      id: a.id,
      status: a.status,
      regionId: a.region_id,
      units: cleanUnits(a.units),
      targetRegionId: a.target_region_id,
      departsAt: a.departs_at?.getTime() ?? null,
      arrivesAt: a.arrives_at?.getTime() ?? null,
    })),
    training: trainRows.map((t) => ({
      id: t.id,
      buildingType: t.building_type,
      unit: t.unit_type,
      count: t.count,
      status: t.status,
      position: t.position,
      startedAt: t.started_at?.getTime() ?? null,
      completesAt: t.completes_at?.getTime() ?? null,
    })),
    incoming: incoming.map((i) => ({
      armyId: i.id,
      fromKingdomName: i.from_name,
      targetRegionId: i.target_region_id,
      arrivesAt: i.arrives_at.getTime(),
    })),
    battles: battleRows.map((b) => {
      const mine = b.attacker_kingdom_id === kingdomId;
      return {
        id: b.id,
        regionName: b.region_name,
        role: mine ? ('attacker' as const) : ('defender' as const),
        opponentName: mine ? b.defender_name : b.attacker_name,
        result: b.result,
        captured: b.captured,
        foughtAt: b.fought_at.getTime(),
        log: b.log,
      };
    }),
    fort,
    garrison,
    queue: queue.map((q) => ({
      id: q.id,
      regionId: q.region_id,
      type: q.building_type,
      targetLevel: q.target_level,
      status: q.status,
      position: q.position,
      startedAt: q.started_at?.getTime() ?? null,
      completesAt: q.completes_at?.getTime() ?? null,
    })),
  };
}
