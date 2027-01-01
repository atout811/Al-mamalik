/**
 * A season's map: written once when the season starts (mapgen-v2, GDD §4), then served with fog of war.
 * `insertSeasonMap` is the one writer of regions, roads, sites, slots and bandit garrisons;
 * `refreshSightings` records what a kingdom sees; `readSeasonMap` builds the fogged view.
 */
import { REGION_TROOPS_SQL } from './armyRoster.ts';
import { readAssaults } from './assault.ts';
import { densInSight } from './den.ts';
import { readCorridors } from './powers.ts';
import { readSkillPicks } from './skills.ts';
import { readCorridorNow } from './corridor.ts';
import { randomUUID } from 'node:crypto';
import {
  clockOf,
  banditsToV6,
  eraPlanFrom,
  generateIslandsMap,
  generateDistrictsMap,
  generateKingdomsMap,
  LANDMARKS,
  generateSeasonMap,
  kingdomEconomy,
  realHoursMs,
  realRate,
  seasonSettingsFrom,
  isSlotProducer,
  SITE_MAX_LEVEL,
  siteOutputPerHour,
  slotOutputPerHour,
  SUPPLY_CUT_OFF_FACTOR,
  MARCH_RULES,
  rankOf,
  type MapSiteKind,
  type MapFog,
  type MapViewRegion,
  type RegionSnapshotV2,
  type SeasonMapV2,
  type SeasonMapView,
  type UtcMillis,
  seasonHasAssault,
  seasonHasDens,
  seasonIsActiveEconomy,
  ACTIVE_ECONOMY,
  seasonHasPowers,
  type DenView,
  seasonHasBattleKit,
  seasonHasBattlePlan,
  seasonHasWarRules,
  type PowerId,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { seasonDecree } from './decree.ts';
import { readAgreements } from './agreements.ts';
import { passageSightOwners } from './passage.ts';
import { readAid } from './aid.ts';
import { publicPacts } from './politics.ts';
import {
  decreeMultiplier,
  shieldRemaining,
  timedActive,
  SITE_BUILDINGS,
  type ScoutReport,
} from '@mamalik/shared';
import { readEconomy } from './build.ts';
import { readArmies } from './march.ts';
import { gatherRanking } from './journal.ts';
import { readCamps } from './camps.ts';
import { readChests } from './chests.ts';
import { readExpedition } from './expedition.ts';
import { scoreViewV6 } from './scoreV6.ts';
import { insertLandmarks, landmarksView } from './landmarks.ts';
import { readBeast } from './beastEvent.ts';

export type MapMaker = (players: number, seed: string) => SeasonMapV2;

export const seasonMapMaker: MapMaker = generateSeasonMap;
/** The one-island kingdoms map for any player count (playtest runners, `--map kingdoms`). */
export const kingdomsMapMaker: MapMaker = generateKingdomsMap;
/** Islands and bridges from 10 players up, the kingdoms map below that. */
export const islandsMapMaker: MapMaker = generateIslandsMap;
/** Districts between rivers, 3 to 20 players: the map of new seasons since 2027-01-01. */
export const districtsMapMaker: MapMaker = generateDistrictsMap;

/** What a new season in a real room gets. Hesham opened all of it but the skills on 2027-01-01. */
export const LIVE_SEASON = {
  makeMap: districtsMapMaker,
  landmarks: true,
  eras: true,
  battleKit: true,
  battlePlan: true,
  warRules: true,
  assault: true,
  /** Only with `assault`. */
  den: true,
  /** Resources from playing (ECO-03). Opened by Hesham on 2027-01-01, with the two below. */
  activeEconomy: true,
  /** The monsters, fought in turns: the scorpion, then the rukh. */
  beasts: true,
  /**
   * The corridors that can be walked to a power. Only with `assault`. The storm's alone at first, all four by Hesham's word
   * on 2027-01-01. A season keeps the list it started with.
   */
  powers: ['storm', 'dome', 'reaper', 'net'] as readonly PowerId[],
  /** 60 soldiers in every capital on the first day (Hesham, 2027-01-01). */
  startSoldiers: true,
  /** Only with `assault`. Put off by Hesham (2027-01-01) until the rest is finished. */
  skills: false,
} as const;

/** Writes the plan's regions, roads, sites, slots and bandits; returns the new region ids by plan index. */
export async function insertSeasonMap(tx: Queryable, seasonId: string, plan: SeasonMapV2): Promise<string[]> {
  const ids = plan.regions.map(() => randomUUID());
  const r = plan.regions;
  await tx.query(
    `insert into regions (id, season_id, name, terrain, richness, start_slot, map_x, map_y)
     select id, $1, name, terrain, richness, slot, x, y
     from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::smallint[], $7::real[], $8::real[])
       as t(id, name, terrain, richness, slot, x, y)`,
    [
      seasonId,
      ids,
      r.map((x) => x.name),
      r.map((x) => x.terrain),
      r.map((x) => x.richness),
      r.map((x) => (x.capitalOf === null ? null : x.capitalOf + 1)),
      r.map((x) => x.x),
      r.map((x) => x.y),
    ],
  );
  const roads = plan.roads.map(([a, b]) => {
    const [ra, rb] = [ids[a], ids[b]].sort() as [string, string];
    return { ra, rb, river: r[a]?.terrain === 'river' || r[b]?.terrain === 'river' };
  });
  await tx.query(
    `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
     select $1, a, b, river from unnest($2::uuid[], $3::uuid[], $4::boolean[]) as t(a, b, river)`,
    [seasonId, roads.map((x) => x.ra), roads.map((x) => x.rb), roads.map((x) => x.river)],
  );
  const sites = r.flatMap((x, i) => x.sites.map((s, pos) => ({ region: ids[i], pos, ...s })));
  await tx.query(
    `insert into region_sites (region_id, position, kind, stars)
     select region, pos, kind, stars from unnest($1::uuid[], $2::smallint[], $3::text[], $4::smallint[])
       as t(region, pos, kind, stars)`,
    [
      sites.map((s) => s.region),
      sites.map((s) => s.pos),
      sites.map((s) => s.kind),
      sites.map((s) => s.stars),
    ],
  );
  const slots = r.flatMap((x, i) => Array.from({ length: x.slots }, (_, pos) => ({ region: ids[i], pos })));
  await tx.query(
    `insert into region_slots (region_id, position)
     select region, pos from unnest($1::uuid[], $2::smallint[]) as t(region, pos)`,
    [slots.map((s) => s.region), slots.map((s) => s.pos)],
  );
  // Combat V6: bandits use V6 ids (old squads become single fighters, `banditsToV6`).
  const v6 = await seasonIsCombatV6(tx, seasonId);
  const troops = r.flatMap((x, i) =>
    Object.entries(v6 ? banditsToV6(x.bandits, x.landmark && LANDMARKS.guards[x.landmark]) : x.bandits).map(
      ([unit, count]) => ({
        region: ids[i],
        unit,
        count: count ?? 0,
      }),
    ),
  );
  await tx.query(
    `insert into garrisons (region_id, unit_type, count)
     select region, unit, n from unnest($1::uuid[], $2::text[], $3::integer[]) as t(region, unit, n)`,
    [troops.map((t) => t.region), troops.map((t) => t.unit), troops.map((t) => t.count)],
  );
  await insertLandmarks(tx, seasonId, plan, ids);
  return ids;
}

type RegionRow = {
  stabilizing_until?: Date | null;
  id: string;
  name: string;
  terrain: RegionSnapshotV2['terrain'];
  richness: RegionSnapshotV2['richness'];
  map_x: number;
  map_y: number;
  owner_kingdom_id: string | null;
  refill_off?: boolean;
  core_of_kingdom_id: string | null;
};

/** Regions a kingdom sees now: its own and their neighbours (GDD §4). */
export async function visibleIds(db: Queryable, seasonId: string, kingdomId: string): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(
    `with mine as (select id from regions where season_id = $1 and owner_kingdom_id = $2)
     select id from mine
     union select case when a.region_a = m.id then a.region_b else a.region_a end
       from region_adjacency a join mine m on m.id in (a.region_a, a.region_b)`,
    [seasonId, kingdomId],
  );
  return new Set(rows.map((r) => r.id));
}

async function sitesBy(db: Queryable, regionIds: readonly string[]) {
  const rows = await db.query<{ region_id: string; kind: string; stars: number; level: number }>(
    `select region_id, kind, stars, level from region_sites where region_id = any($1::uuid[])
     order by region_id, position`,
    [regionIds],
  );
  const out = new Map<string, { kind: string; stars: number; level: number }[]>();
  for (const s of rows) out.set(s.region_id, [...(out.get(s.region_id) ?? []), s]);
  return out;
}

async function slotsBy(db: Queryable, regionIds: readonly string[]) {
  const rows = await db.query<{ region_id: string; building: string | null; level: number }>(
    `select region_id, building, level from region_slots where region_id = any($1::uuid[])
     order by region_id, position`,
    [regionIds],
  );
  const out = new Map<string, { building: string | null; level: number }[]>();
  for (const s of rows) out.set(s.region_id, [...(out.get(s.region_id) ?? []), s]);
  return out;
}

/** Regions across a mountain wall from `own` land: seen over the peaks, though no road goes there. */
export function overMountains(walls: readonly (readonly [string, string])[], own: ReadonlySet<string>) {
  return new Set(walls.flatMap(([a, b]) => [...(own.has(a) ? [b] : []), ...(own.has(b) ? [a] : [])]));
}

/** Records the kingdom's current view of every region it sees, for the fog's "last seen" memory. */
export async function refreshSightings(db: Queryable, seasonId: string, kingdomId: string, now: UtcMillis) {
  const [ids, own, seasons] = await Promise.all([
    visibleIds(db, seasonId, kingdomId),
    db.query<{ id: string }>('select id from regions where season_id = $1 and owner_kingdom_id = $2', [
      seasonId,
      kingdomId,
    ]),
    db.query<{ walls: [string, string][] | null }>(
      "select config->'kingdomsMap'->'walls' as walls from seasons where id = $1",
      [seasonId],
    ),
  ]);
  const across = overMountains(seasons[0]?.walls ?? [], new Set(own.map((r) => r.id)));
  await saveSightings(db, kingdomId, now, [...new Set([...ids, ...across])]);
}

/** Freeze each partner's own border view, never a copy of another alliance's intelligence. */
export async function rememberPartner(db: Queryable, seasonId: string, a: string, b: string, now: number) {
  await saveSightings(db, a, now, [...(await visibleIds(db, seasonId, b))]);
  await saveSightings(db, b, now, [...(await visibleIds(db, seasonId, a))]);
}

/** A passage is one-way: only the traveler keeps a last view of the owner's land and its borders. */
export async function rememberPassage(
  db: Queryable,
  seasonId: string,
  traveler: string,
  owner: string,
  now: number,
) {
  await saveSightings(db, traveler, now, [...(await visibleIds(db, seasonId, owner))]);
}

export async function saveSightings(db: Queryable, kingdomId: string, now: number, ids: string[]) {
  if (!ids.length) return;
  const [regions, sites, slots] = await Promise.all([
    db.query<RegionRow>(
      'select id, name, terrain, richness, map_x, map_y, owner_kingdom_id from regions where id = any($1::uuid[])',
      [ids],
    ),
    sitesBy(db, ids),
    slotsBy(db, ids),
  ]);
  const snaps = regions.map((r) => {
    const snap: RegionSnapshotV2 = {
      ownerId: r.owner_kingdom_id,
      name: r.name,
      terrain: r.terrain,
      richness: r.richness,
      sites: (sites.get(r.id) ?? []).map((s) => ({
        kind: s.kind as RegionSnapshotV2['sites'][number]['kind'],
        stars: s.stars as 1 | 2 | 3,
      })),
      slotCount: slots.get(r.id)?.length ?? 0,
    };
    return { id: r.id, snap: JSON.stringify(snap) };
  });
  await db.query(
    `insert into region_sightings (kingdom_id, region_id, seen_at, snapshot)
     select $1, id, $2, snap from unnest($3::uuid[], $4::jsonb[]) as t(id, snap)
     on conflict (kingdom_id, region_id) do update set seen_at = excluded.seen_at, snapshot = excluded.snapshot`,
    [kingdomId, new Date(now).toISOString(), snaps.map((s) => s.id), snaps.map((s) => s.snap)],
  );
}

/** The season map as `kingdomId` sees it (null: a member without a kingdom sees only geography and capitals). */
function activeTimestamp(value: Date | null, now: number): number | null {
  const at = value?.getTime() ?? null;
  return timedActive(at, now) ? at : null;
}

export async function readSeasonMap(
  db: Queryable,
  season: { id: string; number: number; startsAt: number; endsAt: number },
  kingdomId: string | null,
  now: UtcMillis = Date.now(),
): Promise<SeasonMapView> {
  const [kingdoms, regions, roads, sightings, calendarRows, reports, pacts, economy, ranking] =
    await Promise.all([
      db.query<{
        id: string;
        name: string;
        color: number;
        capital_region_id: string | null;
        regions: string;
        shield_blocks_used: number;
        shield_until: Date | null;
        betrayal_until: Date | null;
      }>(
        `select k.id, k.name, k.color, k.capital_region_id, k.shield_blocks_used, k.shield_until, k.betrayal_until,
           (select count(*) from regions r where r.owner_kingdom_id = k.id) as regions
         from kingdoms k where k.season_id = $1 order by k.color`,
        [season.id],
      ),
      db.query<RegionRow>(
        `select id, name, terrain, richness, map_x, map_y, owner_kingdom_id, core_of_kingdom_id, stabilizing_until,
           refill_off from regions
         where season_id = $1 order by start_slot nulls last, name`,
        [season.id],
      ),
      db.query<{ region_a: string; region_b: string }>(
        'select region_a, region_b from region_adjacency where season_id = $1 order by region_a, region_b',
        [season.id],
      ),
      kingdomId
        ? db.query<{ region_id: string; seen_at: string | Date; snapshot: RegionSnapshotV2 }>(
            'select region_id, seen_at, snapshot from region_sightings where kingdom_id = $1',
            [kingdomId],
          )
        : Promise.resolve([]),
      db.query<
        Omit<Parameters<typeof seasonDecree>[0], 'starts_at' | 'ends_at' | 'map_seed'> & {
          starts_at: Date | null;
          ends_at: Date | null;
          map_seed: string | null;
        }
      >('select id, config, map_seed, starts_at, ends_at, decrees_from from seasons where id = $1', [
        season.id,
      ]),
      kingdomId
        ? db.query<{ region_id: string; report: ScoutReport }>(
            'select region_id, report from scouting_reports where kingdom_id = $1',
            [kingdomId],
          )
        : Promise.resolve([]),
      publicPacts(db, season.id, now),
      kingdomId ? readEconomy(db, kingdomId) : Promise.resolve(null),
      kingdomId ? gatherRanking(db, season.id, now) : Promise.resolve(null),
    ]);

  const memory = new Map(sightings.map((s) => [s.region_id, s]));
  const [calendar] = calendarRows;
  const baseClock = clockOf(seasonSettingsFrom(calendar?.config));
  const dailyClash = Boolean(
    calendar?.starts_at &&
    calendar.config &&
    typeof calendar.config === 'object' &&
    'dailyClash' in calendar.config &&
    calendar.config.dailyClash === true,
  );
  const clock = dailyClash ? { ...baseClock, truce: false } : baseClock;
  const decree =
    calendar?.starts_at &&
    calendar.ends_at &&
    calendar.map_seed &&
    calendar.decrees_from &&
    now >= calendar.decrees_from.getTime() &&
    now < (kingdomId ? calendar.ends_at.getTime() : season.endsAt)
      ? seasonDecree(calendar as Parameters<typeof seasonDecree>[0], now).decree
      : null;
  const scoutByRegion = new Map(reports.map(({ region_id, report }) => [region_id, report]));
  const ownIds = regions.filter((r) => kingdomId && r.owner_kingdom_id === kingdomId).map((r) => r.id);
  const own = new Set(ownIds);
  const copies = kingdomId
    ? await db.query<{ region_id: string; report: ScoutReport }>(
        'select region_id,report from shared_scouts where kingdom_id=$1',
        [kingdomId],
      )
    : [];
  const sharedReports = new Map(copies.map((row) => [row.region_id, row.report]));
  const visible = new Set<string>();
  if (kingdomId) {
    // Only the land and borders of direct partners and of owners who granted a passage. Never combine another kingdom's fog snapshots.
    const partners = new Set([
      ...pacts.filter((p) => p.kind === 'full' && p.kingdoms.includes(kingdomId)).flatMap((p) => p.kingdoms),
      ...(await passageSightOwners(db, season.id, kingdomId, now)),
    ]);
    const sight = new Set([
      ...ownIds,
      ...regions.filter((r) => r.owner_kingdom_id && partners.has(r.owner_kingdom_id)).map((r) => r.id),
    ]);
    for (const id of sight) visible.add(id);
    for (const road of roads) {
      if (sight.has(road.region_a)) visible.add(road.region_b);
      if (sight.has(road.region_b)) visible.add(road.region_a);
    }
  }
  const kingdomsMap =
    calendar?.config && typeof calendar.config === 'object' && 'kingdomsMap' in calendar.config
      ? (calendar.config.kingdomsMap as NonNullable<SeasonMapView['season']['kingdomsMap']>)
      : undefined;
  // Over the mountains only the land itself shows, not armies or smoke, so it stays out of `visible`.
  const inView = new Set([...visible, ...overMountains(kingdomsMap?.walls ?? [], own)]);
  const visibleList = [...visible];
  const inViewList = [...inView];
  const [sites, ownSlots, burns, garrisons, armiesView] = await Promise.all([
    inViewList.length
      ? sitesBy(db, inViewList)
      : Promise.resolve(new Map<string, { kind: string; stars: number; level: number }[]>()),
    inViewList.length
      ? slotsBy(db, inViewList)
      : Promise.resolve(new Map<string, { building: string | null; level: number }[]>()),
    visibleList.length
      ? db.query<{ region_id: string; target: 'site' | 'slot'; position: number; at: Date }>(
          `select region_id, target, position, at from (
             select region_id, 'site' as target, position, burned_at as at from region_sites
               where region_id = any($1::uuid[]) and burned_at > $2
             union all
             select region_id, 'slot', position, burned_at from region_slots
               where region_id = any($1::uuid[]) and burned_at > $2) b
           order by at desc`,
          [visibleList, new Date(now - realHoursMs(clock, MARCH_RULES.smokeHours)).toISOString()],
        )
      : Promise.resolve([]),
    ownIds.length
      ? db.query<{ region_id: string; unit_type: string; count: number }>(
          `select region_id, unit_type, sum(count)::int as count from (${REGION_TROOPS_SQL}) troops
           where region_id = any($1::uuid[]) and count > 0 group by region_id, unit_type`,
          [ownIds],
        )
      : Promise.resolve([]),
    kingdomId
      ? readArmies(db, season.id, kingdomId, visible, own, now)
      : Promise.resolve({ armies: [], warnings: [] }),
  ]);

  const burned = new Map<string, { at: number; target: 'site' | 'slot'; position: number }>();
  for (const b of burns)
    if (!burned.has(b.region_id))
      burned.set(b.region_id, { at: b.at.getTime(), target: b.target, position: b.position });
  const capitals = new Map(
    kingdoms.flatMap((k) => (k.capital_region_id ? [[k.capital_region_id, k.id]] : [])),
  );
  const myCapital = kingdoms.find((k) => k.id === kingdomId)?.capital_region_id ?? null;
  const active = seasonIsActiveEconomy(calendar?.config);
  const eco = kingdomId
    ? kingdomEconomy({
        kingdomId,
        now,
        decree,
        capitalId: myCapital,
        regions: ownIds.map((id) => ({
          id,
          ownerId: kingdomId,
          sites: (sites.get(id) ?? []).map((x) => ({ ...x, kind: x.kind as MapSiteKind })),
          slots: ownSlots.get(id) ?? [],
          stabilizingUntil: regions.find((r) => r.id === id)?.stabilizing_until?.getTime() ?? null,
        })),
        roads: roads.map((x) => [x.region_a, x.region_b] as const),
        active,
      })
    : null;

  const dens =
    kingdomId && seasonHasDens(calendar?.config)
      ? await densInSight(
          db,
          kingdomId,
          regions.filter((r) => !r.owner_kingdom_id && inView.has(r.id)),
          now,
        )
      : new Map<string, DenView>();
  const view: MapViewRegion[] = regions.map((r) => {
    const scout = scoutByRegion.get(r.id);
    const sharedScout = sharedReports.get(r.id);
    const base = {
      ...(scout ? { scout } : {}),
      ...(sharedScout ? { sharedScout } : {}),
      id: r.id,
      x: r.map_x,
      y: r.map_y,
      isCapital: capitals.has(r.id),
    };
    if (inView.has(r.id)) {
      const mine = own.has(r.id);
      const slots = ownSlots.get(r.id) ?? [];
      const regionEco = mine ? (eco?.regions.get(r.id) ?? null) : null;
      const factor =
        (regionEco?.supplied === false ? SUPPLY_CUT_OFF_FACTOR : 1) *
        (regionEco?.stabilizing ? MARCH_RULES.stabilizingFactor : 1);
      /** Output now and one level up, both under today's supply, calm and decree. */
      const rates = (kind: MapSiteKind, level: number, output: (level: number) => number) => {
        const at = (l: number) =>
          realRate(
            clock,
            output(l) *
              factor *
              (active ? ACTIVE_ECONOMY.production : 1) *
              decreeMultiplier(decree, SITE_BUILDINGS[kind].resource),
          );
        return {
          ratePerHour: at(level),
          ...(level < SITE_MAX_LEVEL ? { nextRatePerHour: at(level + 1) } : {}),
        };
      };
      return {
        ...base,
        fog: 'visible' as MapFog,
        seenAt: null,
        ownerId: r.owner_kingdom_id,
        name: r.name,
        terrain: r.terrain,
        richness: r.richness,
        sites: (sites.get(r.id) ?? []).map((s) => ({
          kind: s.kind as RegionSnapshotV2['sites'][number]['kind'],
          stars: s.stars as 1 | 2 | 3,
          ...(mine
            ? {
                level: s.level,
                ...rates(s.kind as MapSiteKind, s.level, (l) =>
                  siteOutputPerHour(s.kind as MapSiteKind, s.stars, l),
                ),
              }
            : {}),
        })),
        slotCount: slots.length,
        slots: mine
          ? slots.map((s) => ({
              building: s.building,
              level: s.level,
              ...(isSlotProducer(s.building)
                ? rates(s.building, s.level, (l) => slotOutputPerHour(s.building, l))
                : {}),
            }))
          : null,
        garrison: mine
          ? Object.fromEntries(
              garrisons.filter((g) => g.region_id === r.id).map((g) => [g.unit_type, g.count]),
            )
          : null,
        economy: regionEco && {
          ...regionEco,
          production: Object.fromEntries(
            Object.entries(regionEco.production).map(([k, v]) => [k, realRate(clock, v as number)]),
          ) as typeof regionEco.production,
        },
        stabilizingUntil:
          mine && r.stabilizing_until && r.stabilizing_until.getTime() > now
            ? r.stabilizing_until.getTime()
            : null,
        burned: burned.get(r.id) ?? null,
        ...(mine && r.refill_off ? { refillOff: true as const } : {}),
        ...(!r.owner_kingdom_id && r.core_of_kingdom_id ? { reservedFor: r.core_of_kingdom_id } : {}),
        ...(dens.has(r.id) ? { den: dens.get(r.id) as DenView } : {}),
      };
    }
    const seen = memory.get(r.id);
    if (seen) {
      return {
        ...base,
        fog: 'remembered' as MapFog,
        seenAt: new Date(seen.seen_at).getTime(),
        ownerId: seen.snapshot.ownerId,
        name: seen.snapshot.name,
        terrain: seen.snapshot.terrain,
        richness: seen.snapshot.richness,
        sites: seen.snapshot.sites,
        slotCount: seen.snapshot.slotCount,
        slots: null,
        garrison: null,
        economy: null,
        stabilizingUntil: null,
      };
    }
    return {
      ...base,
      fog: 'unseen' as MapFog,
      seenAt: null,
      ownerId: capitals.get(r.id) ?? null,
      name: null,
      terrain: null,
      richness: null,
      sites: null,
      slotCount: null,
      slots: null,
      garrison: null,
      economy: null,
      stabilizingUntil: null,
    };
  });
  const eraPlan = eraPlanFrom(calendar?.config);
  const landmarks = await landmarksView(db, season.id, kingdomId, now);
  const beast = await readBeast(db, season.id, kingdomId, now);
  const picks = kingdomId ? await readSkillPicks(db, kingdomId) : null;
  const camps = kingdomId && active ? await readCamps(db, kingdomId, now) : undefined;
  const expedition = kingdomId && active ? await readExpedition(db, kingdomId, now) : undefined;
  const seenIds = new Set(view.filter((r) => r.fog !== 'unseen').map((r) => r.id));
  return {
    ...(beast ? { beast } : {}),
    season: {
      ...season,
      clock,
      ...(calendar?.config &&
      typeof calendar.config === 'object' &&
      'arabianDawn' in calendar.config &&
      calendar.config.arabianDawn === true
        ? { arabianDawn: true }
        : {}),
      ...(kingdomsMap ? { kingdomsMap } : {}),
      ...(eraPlan ? { eraPlan } : {}),
      ...(seasonHasBattleKit(calendar?.config) ? { battleKit: true as const } : {}),
      ...(seasonHasBattlePlan(calendar?.config) ? { battlePlan: true as const } : {}),
      ...(seasonHasWarRules(calendar?.config) ? { warRules: true as const } : {}),
      ...(seasonHasAssault(calendar?.config) ? { assault: true as const } : {}),
      ...(seasonHasDens(calendar?.config) ? { den: true as const } : {}),
      ...(active ? { activeEconomy: true as const } : {}),
      ...(seasonHasPowers(calendar?.config) ? { powers: true as const } : {}),
      ...(picks ? { skills: true as const } : {}),
      ...(dailyClash ? { dailyClash: true } : {}),
    },
    ...(landmarks ? { landmarks } : {}),
    myKingdomId: kingdomId,
    shieldHoursLeft: shieldRemaining(
      kingdoms.find((k) => k.id === kingdomId)?.shield_blocks_used ?? 0,
      clock,
    ),
    pacts,
    agreements: kingdomId ? await readAgreements(db, kingdomId, now) : [],
    aid: kingdomId ? await readAid(db, kingdomId, now) : [],
    decree,
    kingdoms: kingdoms.map((k) => ({
      id: k.id,
      name: k.name,
      color: k.color,
      capitalRegionId: k.capital_region_id,
      regionCount: Number(k.regions),
      shieldUntil: activeTimestamp(k.shield_until, now),
      betrayalUntil: activeTimestamp(k.betrayal_until, now),
    })),
    regions: view,
    roads: roads
      .filter((x) => seenIds.has(x.region_a) || seenIds.has(x.region_b))
      .map((x) => [x.region_a, x.region_b]),
    economy,
    ...armiesView,
    ...(kingdomId && active
      ? {
          chests: await readChests(db, kingdomId, now),
          ...(camps ? { camps } : {}),
          ...(expedition ? { expedition } : {}),
        }
      : {}),
    ...(kingdomId && seasonHasAssault(calendar?.config)
      ? { assaults: await readAssaults(db, kingdomId) }
      : {}),
    ...(kingdomId && seasonHasPowers(calendar?.config)
      ? {
          corridors: await readCorridors(db, kingdomId),
          corridorNow: await readCorridorNow(db, kingdomId, now),
        }
      : {}),
    ...(picks && kingdomId ? { skills: picks } : {}),
    rank: ranking && kingdomId ? rankOf(ranking, kingdomId) : null,
    ...(ranking && kingdomId && (await seasonIsCombatV6(db, season.id))
      ? { scoreV6: await scoreViewV6(db, season.id, kingdomId, ranking, now) }
      : {}),
  };
}
