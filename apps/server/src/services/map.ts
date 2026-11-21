import { defenceEstimate, rankScores, type FortKind, type ScoreRow, type TerrainId } from '@mamalik/shared';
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
  hasIron: boolean;
  /** Total bandit troops while the region is neutral; 0 when cleared or owned. */
  banditTroops: number;
  fortLevel: number;
  /** Public estimate based on visible works and neutral bandits. Foreign troops and traps are private. */
  defence: number;
}

export interface MapView {
  seasonId: string;
  myKingdomId: string;
  regions: MapRegion[];
  edges: { a: string; b: string; crossesRiver: boolean }[];
  /** Points table for the score bar (GDD points; great-citadel hours are not tracked yet). */
  scores: ScoreRow[];
  season: { startsAt: number; endsAt: number };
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
    has_iron: boolean;
    fort_level: number;
    neutral_garrison: Record<string, number>;
  }>(
    `select r.id, r.name, r.terrain, r.map_x, r.map_y, r.owner_kingdom_id, k.name as owner_name,
            coalesce(k.capital_region_id = r.id, false) as is_capital,
            r.has_iron, r.neutral_garrison, coalesce(b.level, 0) as fort_level
     from regions r left join kingdoms k on k.id = r.owner_kingdom_id
     left join buildings b on b.region_id = r.id and b.kingdom_id = r.owner_kingdom_id and b.type = 'fort'
     where r.season_id = $1 order by r.name`,
    [seasonId],
  );
  const edges = await db.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [seasonId],
  );
  const works = await db.query<{ kingdom_id: string; kind: FortKind; hp: number }>(
    `select f.kingdom_id, f.kind, f.hp from fortifications f join kingdoms k on k.id = f.kingdom_id
     where k.season_id = $1 and f.kind not in ('spikes', 'oil')`,
    [seasonId],
  );

  const kingdoms = await db.query<{ id: string; name: string; overlord: string | null }>(
    'select id, name, overlord_kingdom_id as overlord from kingdoms where season_id = $1',
    [seasonId],
  );
  const wins = await db.query<{ k: string; n: string }>(
    `select winner as k, count(*) as n from (
       select case when result = 'attacker_won' then attacker_kingdom_id else defender_kingdom_id end as winner
       from battles where season_id = $1) w where winner is not null group by winner`,
    [seasonId],
  );
  const [season] = await db.query<{ starts_at: Date | string; ends_at: Date | string }>(
    'select starts_at, ends_at from seasons where id = $1',
    [seasonId],
  );
  const scores = rankScores(
    kingdoms.map((k) => ({
      kingdomId: k.id,
      name: k.name,
      isVassal: k.overlord !== null,
      vassals: kingdoms.filter((o) => o.overlord === k.id).length,
      battlesWon: Number(wins.find((w) => w.k === k.id)?.n ?? 0),
      regions: regions
        .filter((r) => r.owner_kingdom_id === k.id)
        .map((r) => ({ terrain: r.terrain, hasIron: r.has_iron, isCapital: r.is_capital })),
    })),
  );

  return {
    seasonId,
    scores,
    season: {
      startsAt: new Date(season?.starts_at ?? 0).getTime(),
      endsAt: new Date(season?.ends_at ?? 0).getTime(),
    },
    myKingdomId: mine.id,
    regions: regions.map((r) => {
      const banditTroops = r.owner_kingdom_id
        ? 0
        : Object.values(r.neutral_garrison).reduce((sum, n) => sum + n, 0);
      return {
        id: r.id,
        name: r.name,
        terrain: r.terrain,
        x: r.map_x,
        y: r.map_y,
        ownerKingdomId: r.owner_kingdom_id,
        ownerName: r.owner_name,
        isCapital: r.is_capital,
        hasIron: r.has_iron,
        fortLevel: r.fort_level,
        banditTroops,
        defence: defenceEstimate({
          terrain: r.terrain,
          troops: banditTroops,
          fortLevel: r.fort_level,
          ...(r.is_capital ? { pieces: works.filter((p) => p.kingdom_id === r.owner_kingdom_id) } : {}),
        }),
      };
    }),
    edges: edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
  };
}
