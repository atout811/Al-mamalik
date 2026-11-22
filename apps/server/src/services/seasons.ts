import {
  CAPITAL_SIEGE,
  generateMap,
  LATE_JOIN,
  MAX_SEASON_PLAYERS,
  MS_PER_HOUR,
  nextJournalAt,
  reserveWedgeCount,
  RESOURCE_IDS,
  seasonEndsAt,
  seasonLengthForPlayers,
  SEASON_START,
  STARTING_ARMY,
  startingKingdom,
  type GeneratedMap,
  type UtcMillis,
} from '@mamalik/shared';
import { pgErrorInfo, type Db, type Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { addUnits, refreshEconomy } from './army.ts';
import { lockKingdom } from './build.ts';
import { scheduleJournal } from './journal.ts';
import { scheduleLateGame } from './lateGame.ts';
import { enqueuePush } from './push.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export interface CreateSeasonInput {
  readonly name: string;
  readonly seatsMax?: number;
  readonly startsAt: UtcMillis;
  readonly seed: string;
}

async function scheduleStart(tx: Queryable, seasonId: string, at: UtcMillis): Promise<void> {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'season_start', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
    [seasonId, JSON.stringify({ seasonId }), iso(at), `season_start:${seasonId}:${iso(at)}`],
  );
}

export async function createSeason(db: Db, input: CreateSeasonInput): Promise<{ seasonId: string }> {
  const seatsMax = input.seatsMax ?? MAX_SEASON_PLAYERS;
  if (!Number.isInteger(seatsMax) || seatsMax < SEASON_START.minPlayers || seatsMax > MAX_SEASON_PLAYERS) {
    throw new RangeError('Invalid season seat limit');
  }
  return db.transaction(async (tx) => {
    const [season] = await tx.query<{ id: string }>(
      `insert into seasons (name, status, starts_at, ends_at, seats_max, map_seed, config)
       values ($1, 'pending', $2, $3, $4, $5, '{"mapVersion":2}'::jsonb) returning id`,
      [input.name, iso(input.startsAt), iso(seasonEndsAt(input.startsAt)), seatsMax, input.seed],
    );
    if (!season) throw new Error('season insert returned nothing');
    await scheduleStart(tx, season.id, input.startsAt);
    return { seasonId: season.id };
  });
}

async function insertMap(tx: Queryable, seasonId: string, map: GeneratedMap): Promise<StartSlot[]> {
  const inserted = await tx.query<{ id: string; name: string }>(
    `insert into regions (season_id, name, terrain, has_iron, neutral_garrison, map_x, map_y)
       select $1, x.name, x.terrain, x.has_iron, x.neutral_garrison, x.map_x, x.map_y
       from jsonb_to_recordset($2::jsonb)
         as x(name text, terrain text, has_iron boolean, neutral_garrison jsonb, map_x real, map_y real)
       returning id, name`,
    [
      seasonId,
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
    [seasonId, JSON.stringify(edges)],
  );

  await tx.query(
    `insert into start_slots (season_id, slot, fill_order, capital_region_id, extra_region_ids, is_reserve)
       select $1, x.slot, x.fill_order, x.capital, array[x.extra_a, x.extra_b], x.is_reserve
       from jsonb_to_recordset($2::jsonb)
         as x(slot integer, fill_order integer, capital uuid, extra_a uuid, extra_b uuid, is_reserve boolean)`,
    [
      seasonId,
      JSON.stringify(
        map.startSlots.map((s) => ({
          slot: s.slot,
          fill_order: s.fillOrder,
          capital: id(s.capital),
          extra_a: id(s.extras[0]),
          extra_b: id(s.extras[1]),
          is_reserve: s.isReserve,
        })),
      ),
    ],
  );

  return tx.query<StartSlot>(
    'select slot, capital_region_id, extra_region_ids from start_slots where season_id = $1 and not is_reserve order by fill_order',
    [seasonId],
  );
}

type SeasonStatus = 'pending' | 'active' | 'ended' | 'cancelled';
interface SeasonRow {
  status: SeasonStatus;
  starts_at: Date;
  ends_at: Date;
  seats_max: number;
  map_seed: string;
  start_postponed: number;
  config: { mapVersion?: number };
}
interface StartSlot {
  slot: number;
  capital_region_id: string;
  extra_region_ids: string[];
}

async function lockSeason(tx: Queryable, seasonId: string): Promise<SeasonRow> {
  const [season] = await tx.query<SeasonRow>(
    'select status, starts_at, ends_at, seats_max, map_seed, start_postponed, config from seasons where id = $1 for update',
    [seasonId],
  );
  if (!season) throw new ApiError(404, 'not_found');
  return season;
}

async function foundKingdom(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  slot: StartSlot,
  at: UtcMillis,
  late: boolean,
) {
  const start = startingKingdom(at, at);
  const params: unknown[] = [
    kingdomId,
    slot.capital_region_id,
    iso(at),
    start.population,
    start.populationCap,
    late ? iso(at + CAPITAL_SIEGE.protectionHours * MS_PER_HOUR) : null,
    late ? iso(at + LATE_JOIN.catchUpHours * MS_PER_HOUR) : null,
  ];
  const stock = RESOURCE_IDS.flatMap((r) =>
    (
      [
        [`${r}_amount`, start.resources[r].amount],
        [`${r}_rate_per_hour`, start.resources[r].ratePerHour],
        [`${r}_cap`, start.resources[r].cap],
      ] as const
    ).map(([col, value]) => {
      params.push(value);
      return `${col} = $${params.length}`;
    }),
  );
  await tx.query(
    `update kingdoms set capital_region_id = $2, resources_updated_at = $3, popularity_updated_at = $3,
     population = $4, population_cap = $5, protected_until = $6, late_join_catch_up_until = $7,
     ${stock.join(', ')} where id = $1`,
    params,
  );
  await tx.query(
    `update regions set owner_kingdom_id = $1, neutral_garrison = '{}'::jsonb where id = any ($2::uuid[])`,
    [kingdomId, [slot.capital_region_id, ...slot.extra_region_ids]],
  );
  for (const b of start.capitalBuildings) {
    await tx.query(
      'insert into buildings (kingdom_id, region_id, type, level, created_at, updated_at) values ($1, $2, $3, $4, $5, $5)',
      [kingdomId, slot.capital_region_id, b.type, b.level, iso(at)],
    );
  }
  await tx.query(
    'update start_slots set kingdom_id = $1, claimed_at = $2 where season_id = $3 and slot = $4',
    [kingdomId, iso(at), seasonId, slot.slot],
  );
  await addUnits(tx, seasonId, kingdomId, slot.capital_region_id, STARTING_ARMY);
  const founded = await lockKingdom(tx, kingdomId);
  if (!founded) throw new Error('Missing founded kingdom');
  await refreshEconomy(tx, founded, at);
}

type StartResult = 'started' | 'postponed' | 'waiting' | 'cancelled' | 'unchanged';

export function startSeason(db: Db, seasonId: string, at: UtcMillis): Promise<StartResult> {
  return db.transaction(async (tx) => {
    const result = await startSeasonInTransaction(tx, seasonId, at);
    if (result === 'started') {
      await tx.query(
        "update scheduled_events set status = 'cancelled' where season_id = $1 and type = 'season_start' and status = 'pending'",
        [seasonId],
      );
    }
    return result;
  });
}

/** The worker passes the booked time, so a stale event cannot start or postpone a rescheduled lobby. */
async function startSeasonInTransaction(
  tx: Queryable,
  seasonId: string,
  at: UtcMillis,
  scheduled = false,
): Promise<StartResult> {
  const season = await lockSeason(tx, seasonId);
  const bookedAt = season.starts_at.getTime();
  if (season.status !== 'pending' || (scheduled && bookedAt !== at)) return 'unchanged';
  if (!season.config.mapVersion) {
    // Pre-lobby seasons already have a map and their other events.
    if (at < bookedAt) return 'waiting';
    await tx.query("update seasons set status = 'active' where id = $1", [seasonId]);
    return 'started';
  }
  const kingdoms = await tx.query<{ id: string; player_id: string }>(
    'select id, player_id from kingdoms where season_id = $1 order by lobby_join_order, created_at, id',
    [seasonId],
  );
  if (kingdoms.length < SEASON_START.minPlayers) {
    if (at < bookedAt) return 'waiting';
    if (season.start_postponed >= SEASON_START.maxPostpones) {
      await tx.query("update seasons set status = 'cancelled' where id = $1", [seasonId]);
      return 'cancelled';
    }
    const next = bookedAt + SEASON_START.postponeHours * MS_PER_HOUR;
    await tx.query(
      'update seasons set starts_at = $2, ends_at = $3, start_postponed = start_postponed + 1 where id = $1',
      [seasonId, iso(next), iso(seasonEndsAt(next))],
    );
    await scheduleStart(tx, seasonId, next);
    for (const kingdom of kingdoms) {
      await enqueuePush(tx, kingdom.player_id, { title: 'الممالك', body: 'مستنيين لاعب كمان', url: '/' });
    }
    return 'postponed';
  }

  const reserves = reserveWedgeCount(kingdoms.length, season.seats_max);
  const map = generateMap(kingdoms.length, season.map_seed, reserves);
  const slots = await insertMap(tx, seasonId, map);
  for (const [index, kingdom] of kingdoms.entries()) {
    const slot = slots[index];
    if (!slot) throw new Error('Missing start slot for lobby kingdom');
    await foundKingdom(tx, seasonId, kingdom.id, slot, at, false);
  }
  const lengthDays = seasonLengthForPlayers(kingdoms.length);
  const endsAt = seasonEndsAt(at, lengthDays);
  await tx.query(
    `update seasons set status = 'active', starts_at = $2, ends_at = $3, reserve_wedges = $4,
     config = config || $5::jsonb where id = $1`,
    [seasonId, iso(at), iso(endsAt), reserves, JSON.stringify({ lengthDays, startPlayers: kingdoms.length })],
  );
  await scheduleJournal(tx, seasonId, nextJournalAt(at));
  await scheduleLateGame(tx, seasonId, at, endsAt);
  return 'started';
}

export async function seasonStartEvent(tx: Queryable, payload: Record<string, unknown>, at: UtcMillis) {
  await startSeasonInTransaction(tx, String(payload['seasonId']), at, true);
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
  myKingdomName: string | null;
  joinOpen: boolean;
}

const joinWindowMs = LATE_JOIN.hours * MS_PER_HOUR;

/** Reserve start land has a camp throughout the lobby window and opens to conquest when it closes. */
export async function checkReserveAttack(
  tx: Queryable,
  seasonId: string,
  startsAt: UtcMillis,
  regionId: string,
  at: UtcMillis,
) {
  if (at >= startsAt + joinWindowMs) return;
  const [reserve] = await tx.query(
    `select 1 from start_slots
     where season_id = $1 and is_reserve and kingdom_id is null
       and $2 = any(array_append(extra_region_ids, capital_region_id))`,
    [seasonId, regionId],
  );
  if (reserve) throw new ApiError(409, 'reserve_protected');
}
const freeSlot = `s.kingdom_id is null and not exists (
  select 1 from regions r where r.id = any (array_append(s.extra_region_ids, s.capital_region_id))
    and r.owner_kingdom_id is not null
)`;

export async function listSeasons(db: Queryable, userId: string, now: UtcMillis): Promise<SeasonSummary[]> {
  const rows = await db.query<{
    id: string;
    name: string;
    status: SeasonSummary['status'];
    starts_at: Date;
    ends_at: Date;
    seats_max: number;
    player_count: number;
    my_kingdom_id: string | null;
    my_kingdom_name: string | null;
    has_reserve: boolean;
    lobby: boolean;
  }>(
    `select season.id, season.name, season.status, season.starts_at, season.ends_at, season.seats_max,
            (select count(*)::int from kingdoms k where k.season_id = season.id) as player_count,
            mine.id as my_kingdom_id, mine.name as my_kingdom_name,
            season.config ? 'mapVersion' as lobby,
            exists (select 1 from start_slots s
                    where s.season_id = season.id and (s.is_reserve or not (season.config ? 'mapVersion'))
                      and ${freeSlot}) as has_reserve
     from seasons season
     left join kingdoms mine on mine.season_id = season.id and mine.player_id = $1
     where season.status in ('pending', 'active') and season.ends_at > $2
     order by season.starts_at desc`,
    [userId, iso(now)],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    startsAt: r.starts_at.getTime(),
    endsAt: r.ends_at.getTime(),
    maxPlayers: r.seats_max,
    playerCount: r.player_count,
    myKingdomId: r.my_kingdom_id,
    myKingdomName: r.my_kingdom_name,
    joinOpen:
      r.player_count < r.seats_max &&
      ((r.lobby && r.status === 'pending') ||
        (r.has_reserve && (!r.lobby || now < r.starts_at.getTime() + joinWindowMs))),
  }));
}

export interface JoinSeasonInput {
  readonly userId: string;
  readonly seasonId: string;
  readonly kingdomName: string;
  readonly now: UtcMillis;
}

export async function joinSeason(
  db: Db,
  input: JoinSeasonInput,
): Promise<{
  kingdomId: string;
  pending: boolean;
}> {
  const { seasonId, userId, kingdomName, now } = input;
  try {
    return await db.transaction(async (tx) => {
      const [player] = await tx.query('select id from players where id = $1', [userId]);
      if (!player) throw new ApiError(409, 'profile_required');

      const season = await lockSeason(tx, seasonId);
      const lobby = !!season.config.mapVersion;
      const pending = lobby && season.status === 'pending';
      const startsAt = season.starts_at.getTime();
      if (
        season.status === 'ended' ||
        season.status === 'cancelled' ||
        season.ends_at.getTime() <= now ||
        (lobby && !pending && now >= startsAt + joinWindowMs)
      ) {
        throw new ApiError(409, 'season_closed');
      }

      const existing = await tx.query<{ player_id: string; name: string }>(
        'select player_id, name from kingdoms where season_id = $1',
        [seasonId],
      );
      if (existing.some((k) => k.player_id === userId)) throw new ApiError(409, 'already_joined');
      if (existing.some((k) => k.name === kingdomName)) throw new ApiError(409, 'name_taken');
      if (existing.length >= season.seats_max) throw new ApiError(409, 'season_full');

      const [kingdom] = await tx.query<{ id: string }>(
        `insert into kingdoms (season_id, player_id, name, created_at, lobby_join_order)
         values ($1, $2, $3, $4, $5) returning id`,
        [seasonId, userId, kingdomName, iso(now), pending ? existing.length : null],
      );
      if (!kingdom) throw new Error('kingdom insert returned nothing');
      if (!pending) {
        const slots = await tx.query<StartSlot>(
          `select s.slot, s.capital_region_id, s.extra_region_ids from start_slots s
           where s.season_id = $1 and (s.is_reserve or not $2) and ${freeSlot}
           order by s.fill_order`,
          [seasonId, lobby],
        );
        let claimed = false;
        for (const slot of slots) {
          // A capture may run concurrently with the join. Recheck under the region locks.
          const regions = await tx.query<{ owner_kingdom_id: string | null }>(
            'select owner_kingdom_id from regions where id = any ($1::uuid[]) order by id for update',
            [[slot.capital_region_id, ...slot.extra_region_ids]],
          );
          if (regions.some((r) => r.owner_kingdom_id !== null)) continue;
          await foundKingdom(tx, seasonId, kingdom.id, slot, Math.max(now, startsAt), lobby);
          claimed = true;
          break;
        }
        if (!claimed) throw new ApiError(409, 'season_full');
      }
      return { kingdomId: kingdom.id, pending };
    });
  } catch (err) {
    const { code, constraint } = pgErrorInfo(err);
    if (code === '23505' && constraint === 'kingdoms_season_id_player_id_key') {
      throw new ApiError(409, 'already_joined');
    }
    if (code === '23505' && constraint === 'kingdoms_season_id_name_key')
      throw new ApiError(409, 'name_taken');
    throw err;
  }
}
