import {
  fullAllianceCap,
  ruinsEventsPerDay,
  neutralGarrisonAt,
  isHomeCamp,
  generateSites,
  siteRatePerHour,
  type SiteKind,
  LEADER_BOUNTY,
  type LateGameView,
  defenceEstimate,
  SCOUTING,
  troopRange,
  unitTotal,
  type FortKind,
  type ScoreRow,
  type TerrainId,
  type TroopRange,
  type SettlementClaim,
} from '@mamalik/shared';
import { cleanUnits } from './kingdoms.ts';
import { seasonScores } from './scores.ts';
import { lateGameView } from './lateGame.ts';
import { settlementClaims } from './settlements.ts';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

export interface MapSite {
  key: string;
  kind: SiteKind;
  dx: number;
  dy: number;
  workers: number;
  tools: boolean;
  /** Idle after a raid until this time. */
  idleUntil: number | null;
  /** Output per hour right now (0 when empty or idle). */
  ratePerHour: number;
  /** 0 sound, 1 damaged, 2 burned (M5 step 8). */
  damage: number;
  /** A repair finishes at this time. */
  repairUntil: number | null;
}

export interface MapRegion {
  id: string;
  name: string;
  terrain: TerrainId;
  x: number;
  y: number;
  ownerKingdomId: string | null;
  ownerName: string | null;
  oathbreakerUntil: number | null;
  /** True for a kingdom's capital region. */
  isCapital: boolean;
  occupiedById: string | null;
  occupiedByName: string | null;
  protectedUntil: number | null;
  hasIron: boolean;
  /** Midpoint of the public bandit range. Zero for a cleared or owned region. */
  banditTroops: number;
  banditRange: TroopRange;
  fortLevel: number;
  /** World resource sites with their public staffing (M5 step 5). */
  sites: MapSite[];
  /** Public estimate based on visible works and neutral bandits. Foreign troops and traps are private. */
  defence: number;
}

export interface MapView {
  seasonId: string;
  myKingdomId: string;
  regions: MapRegion[];
  settlements: SettlementClaim[];
  edges: { a: string; b: string; crossesRiver: boolean }[];
  /** Points table for the score bar (GDD points; the citadel hours are in each row's breakdown). */
  scores: ScoreRow[];
  /** Season phase, the Great Citadel, catch-up and bounty rules (round 2 fixes B and G). */
  lateGame: LateGameView;
  rules: { fullAllianceCap: number; ruinsEventsPerDay: number };
  season: { startsAt: number; endsAt: number; mapWedges?: number; startPlayers?: number };
}

/**
 * The season map as a player in that season sees it. Anyone without a kingdom in the season gets 404.
 * M1 shows the whole map with no fog of war; the per-player "last seen" snapshots come later.
 * Neutral camps publish a troop range. Foreign field orders and troop counts stay private.
 */
export async function getSeasonMap(
  db: Queryable,
  userId: string,
  seasonId: string,
  now: number,
): Promise<MapView> {
  const [mine] = await db.query<{ id: string; capital_region_id: string | null }>(
    'select id, capital_region_id from kingdoms where season_id = $1 and player_id = $2',
    [seasonId, userId],
  );
  if (!mine) throw new ApiError(404, 'not_found');
  if (!mine.capital_region_id) throw new ApiError(409, 'season_not_started');

  const regions = await db.query<{
    id: string;
    name: string;
    terrain: TerrainId;
    map_x: number;
    map_y: number;
    owner_kingdom_id: string | null;
    owner_name: string | null;
    oathbreaker_until: Date | null;
    is_capital: boolean;
    occupied_by_id: string | null;
    occupied_by_name: string | null;
    protected_until: Date | null;
    has_iron: boolean;
    fort_level: number;
    neutral_garrison: Record<string, number>;
    bandits_since: Date;
  }>(
    `select r.id, r.name, r.terrain, r.map_x, r.map_y, r.owner_kingdom_id, k.name as owner_name, k.oathbreaker_until,
            coalesce(k.capital_region_id = r.id, false) as is_capital,
            o.id as occupied_by_id, o.name as occupied_by_name, k.protected_until,
            r.has_iron, r.neutral_garrison, coalesce(b.level, 0) as fort_level,
            coalesce((select max(fought_at) from battles where status = 'done' and region_id = r.id and defender_kingdom_id is null), s.starts_at) as bandits_since
     from regions r join seasons s on s.id = r.season_id left join kingdoms k on k.id = r.owner_kingdom_id
     left join kingdoms o on o.id = k.overlord_kingdom_id and k.capital_region_id = r.id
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

  const staffing = await db.query<{
    region_id: string;
    site_key: string;
    workers: number;
    tools: boolean;
    idle_until: Date | null;
    damage: number;
    repair_until: Date | null;
  }>(
    `select s.region_id, s.site_key, s.workers, s.tools, s.idle_until, s.damage, s.repair_until
     from site_staffing s join regions r on r.id = s.region_id where r.season_id = $1`,
    [seasonId],
  );

  const scores = await seasonScores(db, seasonId, now);
  const [season] = await db.query<{
    starts_at: Date;
    ends_at: Date;
    start_players: number | null;
    reserve_wedges: number;
  }>(
    "select starts_at, ends_at, (config->>'startPlayers')::int as start_players, reserve_wedges from seasons where id = $1",
    [seasonId],
  );

  const startsAt = new Date(season?.starts_at ?? 0).getTime();
  const endsAt = new Date(season?.ends_at ?? 0).getTime();
  const garrisonOf = (r: (typeof regions)[number]) =>
    unitTotal(
      neutralGarrisonAt(
        r.terrain,
        cleanUnits(r.neutral_garrison),
        r.bandits_since.getTime(),
        now,
        { startsAt, endsAt },
        isHomeCamp({ terrain: r.terrain, x: r.map_x, y: r.map_y }),
      ),
    );
  const citadelRegion = regions.find((r) => r.terrain === 'great_citadel');
  const lateGame = lateGameView(
    startsAt,
    endsAt,
    now,
    citadelRegion
      ? {
          regionId: citadelRegion.id,
          ownerKingdomId: citadelRegion.owner_kingdom_id,
          ownerName: citadelRegion.owner_name,
          troops: citadelRegion.owner_kingdom_id ? 0 : garrisonOf(citadelRegion),
        }
      : null,
    LEADER_BOUNTY.multiplier,
  );

  return {
    seasonId,
    scores,
    lateGame,
    rules: {
      fullAllianceCap: fullAllianceCap(scores.length),
      ruinsEventsPerDay: ruinsEventsPerDay(season?.start_players ?? scores.length),
    },
    season: {
      startsAt,
      endsAt,
      ...(season?.start_players && {
        startPlayers: season.start_players,
        mapWedges: season.start_players + season.reserve_wedges,
      }),
    },
    myKingdomId: mine.id,
    settlements: await settlementClaims(db, seasonId),
    regions: regions.map((r) => {
      const protection = r.is_capital ? r.protected_until?.getTime() : undefined;
      const count = r.owner_kingdom_id ? 0 : garrisonOf(r);
      const banditRange = troopRange(count, SCOUTING.banditRangeStep);
      const banditTroops = Math.round((banditRange.min + banditRange.max) / 2);
      return {
        id: r.id,
        name: r.name,
        terrain: r.terrain,
        x: r.map_x,
        y: r.map_y,
        ownerKingdomId: r.owner_kingdom_id,
        ownerName: r.owner_name,
        oathbreakerUntil:
          r.oathbreaker_until && r.oathbreaker_until.getTime() > now ? r.oathbreaker_until.getTime() : null,
        isCapital: r.is_capital,
        occupiedById: r.occupied_by_id,
        occupiedByName: r.occupied_by_name,
        protectedUntil: protection !== undefined && protection > now ? protection : null,
        hasIron: r.has_iron,
        sites: generateSites(r.id, r.terrain, r.has_iron, r.is_capital).map((site) => {
          const staff = staffing.find((x) => x.region_id === r.id && x.site_key === site.key);
          const idleUntil = staff?.idle_until ? staff.idle_until.getTime() : null;
          const crew = {
            workers: staff?.workers ?? 0,
            tools: staff?.tools ?? false,
            idleUntil,
            damage: staff?.damage ?? 0,
          };
          return {
            key: site.key,
            kind: site.kind,
            dx: Math.round(site.dx * 1000) / 1000,
            dy: Math.round(site.dy * 1000) / 1000,
            workers: crew.workers,
            tools: crew.tools,
            idleUntil: idleUntil !== null && idleUntil > now ? idleUntil : null,
            ratePerHour: Math.round(siteRatePerHour(site.kind, crew, now) * 100) / 100,
            damage: crew.damage,
            repairUntil:
              staff?.repair_until && staff.repair_until.getTime() > now ? staff.repair_until.getTime() : null,
          };
        }),
        fortLevel: r.fort_level,
        banditTroops,
        banditRange,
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
