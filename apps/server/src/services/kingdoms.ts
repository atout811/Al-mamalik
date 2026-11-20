import {
  RESOURCE_IDS,
  type KingdomResources,
  type ResourceId,
  type ResourceState,
  type TerrainId,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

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
}

type KingdomRow = Record<string, unknown> & {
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

function resourcesFromRow(row: KingdomRow): KingdomResources {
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
  };
}
