import {
  generateMap,
  nextJournalAt,
  RESOURCE_IDS,
  seasonEndsAt,
  SEASON_LENGTH_DAYS,
  startingKingdom,
  type UtcMillis,
} from '@mamalik/shared';
import { pgErrorInfo, type Db, type Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { scheduleJournal } from './journal.ts';
import { scheduleLateGame } from './lateGame.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export interface CreateSeasonInput {
  readonly name: string;
  readonly players: number;
  readonly startsAt: UtcMillis;
  readonly lengthDays?: number;
  readonly seed: string;
}

/** Creates a season and its whole map (regions, edges, start slots) in one transaction. */
export async function createSeason(db: Db, input: CreateSeasonInput): Promise<{ seasonId: string }> {
  const lengthDays = input.lengthDays ?? SEASON_LENGTH_DAYS;
  const endsAt = seasonEndsAt(input.startsAt, lengthDays);
  const map = generateMap(input.players, input.seed);

  return db.transaction(async (tx) => {
    const [season] = await tx.query<{ id: string }>(
      `insert into seasons (name, status, starts_at, ends_at, max_players, map_seed, config)
       values ($1, 'pending', $2, $3, $4, $5, $6::jsonb) returning id`,
      [
        input.name,
        iso(input.startsAt),
        iso(endsAt),
        input.players,
        input.seed,
        JSON.stringify({ lengthDays }),
      ],
    );
    if (!season) throw new Error('season insert returned nothing');

    const inserted = await tx.query<{ id: string; name: string }>(
      `insert into regions (season_id, name, terrain, has_iron, neutral_garrison, map_x, map_y)
       select $1, x.name, x.terrain, x.has_iron, x.neutral_garrison, x.map_x, x.map_y
       from jsonb_to_recordset($2::jsonb)
         as x(name text, terrain text, has_iron boolean, neutral_garrison jsonb, map_x real, map_y real)
       returning id, name`,
      [
        season.id,
        JSON.stringify(
          map.regions.map((r) => ({
            name: r.name,
            terrain: r.terrain,
            has_iron: r.hasIron,
            neutral_garrison: r.neutralGarrison,
            map_x: r.mapX,
            map_y: r.mapY,
          })),
        ),
      ],
    );
    const idByName = new Map(inserted.map((r) => [r.name, r.id]));
    const id = (index: number): string => {
      const region = map.regions[index];
      const found = region && idByName.get(region.name);
      if (!found) throw new Error(`region ${index} missing after insert`);
      return found;
    };

    // Edges are stored with region_a < region_b by uuid, so re-order after ids are known.
    const edges = map.edges.map((e) => {
      const [a, b] = [id(e.a), id(e.b)].sort();
      return { region_a: a, region_b: b, crosses_river: e.crossesRiver };
    });
    await tx.query(
      `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
       select $1, x.region_a, x.region_b, x.crosses_river
       from jsonb_to_recordset($2::jsonb) as x(region_a uuid, region_b uuid, crosses_river boolean)`,
      [season.id, JSON.stringify(edges)],
    );

    await tx.query(
      `insert into start_slots (season_id, slot, fill_order, capital_region_id, extra_region_ids)
       select $1, x.slot, x.fill_order, x.capital, array[x.extra_a, x.extra_b]
       from jsonb_to_recordset($2::jsonb)
         as x(slot integer, fill_order integer, capital uuid, extra_a uuid, extra_b uuid)`,
      [
        season.id,
        JSON.stringify(
          map.startSlots.map((s) => ({
            slot: s.slot,
            fill_order: s.fillOrder,
            capital: id(s.capital),
            extra_a: id(s.extras[0]),
            extra_b: id(s.extras[1]),
          })),
        ),
      ],
    );

    await scheduleJournal(tx, season.id, nextJournalAt(input.startsAt));
    await scheduleLateGame(tx, season.id, input.startsAt, endsAt);
    return { seasonId: season.id };
  });
}

export interface SeasonSummary {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'ended';
  startsAt: UtcMillis;
  endsAt: UtcMillis;
  maxPlayers: number;
  playerCount: number;
  myKingdomId: string | null;
}

/** Seasons that haven't ended, newest first, with whether this user is already in them. */
export async function listSeasons(db: Queryable, userId: string, now: UtcMillis): Promise<SeasonSummary[]> {
  const rows = await db.query<{
    id: string;
    name: string;
    status: SeasonSummary['status'];
    starts_at: Date;
    ends_at: Date;
    max_players: number;
    player_count: number;
    my_kingdom_id: string | null;
  }>(
    `select s.id, s.name, s.status, s.starts_at, s.ends_at, s.max_players,
            (select count(*)::int from kingdoms k where k.season_id = s.id) as player_count,
            (select k.id from kingdoms k where k.season_id = s.id and k.player_id = $1) as my_kingdom_id
     from seasons s
     where s.status <> 'ended' and s.ends_at > $2
     order by s.starts_at desc`,
    [userId, iso(now)],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    startsAt: r.starts_at.getTime(),
    endsAt: r.ends_at.getTime(),
    maxPlayers: r.max_players,
    playerCount: r.player_count,
    myKingdomId: r.my_kingdom_id,
  }));
}

export interface JoinSeasonInput {
  readonly userId: string;
  readonly seasonId: string;
  readonly kingdomName: string;
  readonly now: UtcMillis;
}

/**
 * Founds the player's kingdom: claims the next free start slot (capital + 2 regions), clears the
 * bandits there, places a level-1 castle and sets starting resources. The season row is locked, so
 * concurrent joins to one season run one at a time.
 */
export async function joinSeason(db: Db, input: JoinSeasonInput): Promise<{ kingdomId: string }> {
  try {
    return await db.transaction(async (tx) => {
      const [player] = await tx.query<{ id: string }>('select id from players where id = $1', [input.userId]);
      if (!player) throw new ApiError(409, 'profile_required');

      const [season] = await tx.query<{ status: string; starts_at: Date; ends_at: Date }>(
        'select status, starts_at, ends_at from seasons where id = $1 for update',
        [input.seasonId],
      );
      if (!season) throw new ApiError(404, 'not_found');
      if (season.status === 'ended' || season.ends_at.getTime() <= input.now) {
        throw new ApiError(409, 'season_closed');
      }

      const existing = await tx.query<{ player_id: string; name: string }>(
        'select player_id, name from kingdoms where season_id = $1 and (player_id = $2 or name = $3)',
        [input.seasonId, input.userId, input.kingdomName],
      );
      if (existing.some((k) => k.player_id === input.userId)) throw new ApiError(409, 'already_joined');
      if (existing.length > 0) throw new ApiError(409, 'name_taken');

      // First free slot whose three regions nobody has taken (they can be captured while unclaimed).
      const [slot] = await tx.query<{ slot: number; capital_region_id: string; extra_region_ids: string[] }>(
        `select s.slot, s.capital_region_id, s.extra_region_ids
         from start_slots s
         where s.season_id = $1 and s.kingdom_id is null
           and not exists (
             select 1 from regions r
             where r.id = any (array_append(s.extra_region_ids, s.capital_region_id))
               and r.owner_kingdom_id is not null)
         order by s.fill_order
         limit 1
         for update of s`,
        [input.seasonId],
      );
      if (!slot) throw new ApiError(409, 'season_full');

      const start = startingKingdom(input.now, season.starts_at.getTime());
      const resourceCols = RESOURCE_IDS.flatMap((r) => [`${r}_amount`, `${r}_rate_per_hour`, `${r}_cap`]);
      const resourceVals = RESOURCE_IDS.flatMap((r) => [
        start.resources[r].amount,
        start.resources[r].ratePerHour,
        start.resources[r].cap,
      ]);
      const fixed = [
        input.seasonId,
        input.userId,
        input.kingdomName,
        slot.capital_region_id,
        iso(start.resources.food.updatedAt),
        start.population,
        start.populationCap,
        iso(input.now),
        iso(input.now),
      ];
      const cols = [
        'season_id',
        'player_id',
        'name',
        'capital_region_id',
        'resources_updated_at',
        'population',
        'population_cap',
        'created_at',
        'popularity_updated_at',
        ...resourceCols,
      ];
      const values = [...fixed, ...resourceVals];
      const [kingdom] = await tx.query<{ id: string }>(
        `insert into kingdoms (${cols.join(', ')})
         values (${values.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
        values,
      );
      if (!kingdom) throw new Error('kingdom insert returned nothing');

      const regionIds = [slot.capital_region_id, ...slot.extra_region_ids];
      await tx.query(
        `update regions set owner_kingdom_id = $1, neutral_garrison = '{}'::jsonb where id = any ($2::uuid[])`,
        [kingdom.id, regionIds],
      );
      for (const b of start.capitalBuildings) {
        await tx.query(
          'insert into buildings (kingdom_id, region_id, type, level, created_at, updated_at) values ($1, $2, $3, $4, $5, $5)',
          [kingdom.id, slot.capital_region_id, b.type, b.level, iso(input.now)],
        );
      }
      await tx.query(
        'update start_slots set kingdom_id = $1, claimed_at = $2 where season_id = $3 and slot = $4',
        [kingdom.id, iso(input.now), input.seasonId, slot.slot],
      );
      return { kingdomId: kingdom.id };
    });
  } catch (err) {
    // Backstop for races the checks above can't see.
    const { code, constraint } = pgErrorInfo(err);
    if (code === '23505' && constraint === 'kingdoms_season_id_player_id_key') {
      throw new ApiError(409, 'already_joined');
    }
    if (code === '23505' && constraint === 'kingdoms_season_id_name_key')
      throw new ApiError(409, 'name_taken');
    throw err;
  }
}
