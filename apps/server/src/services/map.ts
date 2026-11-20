import type { TerrainId } from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

export interface MapRegion {
  id: string;
  name: string;
  terrain: TerrainId;
  x: number;
  y: number;
  ownerKingdomId: string | null;
  ownerName: string | null;
  /** True for a kingdom's capital region. */
  isCapital: boolean;
  /** Total bandit troops while the region is neutral; 0 when cleared or owned. */
  banditTroops: number;
}

export interface MapView {
  seasonId: string;
  myKingdomId: string;
  regions: MapRegion[];
  edges: { a: string; b: string; crossesRiver: boolean }[];
}

/**
 * The season map as a player in that season sees it. Anyone without a kingdom in the season gets 404.
 * M1 shows the whole map with no fog of war; the per-player "last seen" snapshots come later.
 * Only the total bandit strength is sent, never the exact garrison.
 */
export async function getSeasonMap(db: Queryable, userId: string, seasonId: string): Promise<MapView> {
  const [mine] = await db.query<{ id: string }>(
    'select id from kingdoms where season_id = $1 and player_id = $2',
    [seasonId, userId],
  );
  if (!mine) throw new ApiError(404, 'not_found');

  const regions = await db.query<{
    id: string;
    name: string;
    terrain: TerrainId;
    map_x: number;
    map_y: number;
    owner_kingdom_id: string | null;
    owner_name: string | null;
    is_capital: boolean;
    neutral_garrison: Record<string, number>;
  }>(
    `select r.id, r.name, r.terrain, r.map_x, r.map_y, r.owner_kingdom_id, k.name as owner_name,
            coalesce(k.capital_region_id = r.id, false) as is_capital,
            r.neutral_garrison
     from regions r left join kingdoms k on k.id = r.owner_kingdom_id
     where r.season_id = $1 order by r.name`,
    [seasonId],
  );
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [seasonId],
  );

  return {
    seasonId,
    myKingdomId: mine.id,
    regions: regions.map((r) => ({
      id: r.id,
      name: r.name,
      terrain: r.terrain,
      x: r.map_x,
      y: r.map_y,
      ownerKingdomId: r.owner_kingdom_id,
      ownerName: r.owner_name,
      isCapital: r.is_capital,
      banditTroops: r.owner_kingdom_id ? 0 : Object.values(r.neutral_garrison).reduce((sum, n) => sum + n, 0),
    })),
    edges: edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
  };
}
