/**
 * Rooms (GDD §2): create, join by code or link, leave, lobby, and the owner starting a season.
 * Rules decided in docs/decisions.md (2026-12-01, step 2).
 */
import { ROYAL_ARMY_NAME } from '@mamalik/shared';
import { foundRoyalArmy } from './armyRoster.ts';
import { randomInt, randomBytes } from 'node:crypto';
import {
  inviteCodeFrom,
  journalDayKey,
  clashDayKey,
  nextClashAt,
  nextJournalAtFor,
  ROOM,
  seasonCombatV2,
  seasonCombatV3,
  seasonCombatV4,
  seasonCombatV5,
  seasonCombatV6,
  daySpeed,
  lobbySettingsFrom,
  pacedSettings,
  seasonEndFor,
  seasonSettingsFrom,
  validateSeasonSettings,
  type SeasonMapView,
  type SeasonSettings,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { startKingdomEconomy } from './build.ts';
import { scheduleJournal } from './journal.ts';
import { startScoreReads } from './scoreV6.ts';
import { processDueEvents } from './events.ts';
import { readFinalStandings, readFinalStory, readNextSeasonVotes, scheduleSeasonEnds } from './seasonEnd.ts';
import { scheduleDecree } from './decree.ts';
import {
  insertSeasonMap,
  readSeasonMap,
  refreshSightings,
  seasonMapMaker,
  type MapMaker,
} from './seasonMap.ts';

export type SeasonStatus = 'lobby' | 'active' | 'ended';

export interface RoomMemberView {
  playerId: string;
  name: string;
  /** Index into the 12 player colours: join order in the lobby, the kingdom's colour once a season runs. */
  color: number;
  role: 'owner' | 'member';
  isMe: boolean;
}

export interface RoomSeasonView {
  id: string;
  number: number;
  status: SeasonStatus;
  startsAt: number | null;
  endsAt: number | null;
  myKingdomId: string | null;
  /** Length, speed and truce switch (docs/decisions.md, 2026-12-02). Set by the owner in the lobby. */
  settings: SeasonSettings;
  /** Combat V2 ruleset (cohesion, catapult) chosen by the owner for this season; absent when off. */
  combatV2?: true;
  /** Combat V3 ruleset (cavalry, abilities, synergies) chosen by the owner for this season; absent when off. */
  combatV3?: true;
  /** Combat V4 ruleset (continuous tactical combat) chosen by the owner for this season; absent when off. */
  combatV4?: true;
  /** Combat V5 ruleset (free-form warfare, sim_version 8) chosen by the owner for this season; absent when off. */
  combatV5?: true;
  combatV6?: true;
}

export interface RoomLobbyView {
  id: string;
  name: string;
  inviteCode: string;
  isOwner: boolean;
  members: RoomMemberView[];
  season: RoomSeasonView | null;
  minPlayers: number;
  maxMembers: number;
}

export interface RoomSummary {
  id: string;
  name: string;
  isOwner: boolean;
  memberCount: number;
  season: { number: number; status: SeasonStatus } | null;
}

export interface InvitePreview {
  name: string;
  ownerName: string;
  memberCount: number;
  maxMembers: number;
  /** The open season is already running: joining will be refused. */
  started: boolean;
  alreadyMember: boolean;
}

const ms = (d: Date | string | null): number | null => (d === null ? null : new Date(d).getTime());

function newInviteCode(): string {
  return inviteCodeFrom(Array.from({ length: ROOM.inviteCodeLength }, () => randomInt(0, 1_000_000) / 1e6));
}

async function requireProfile(db: Queryable, playerId: string): Promise<string> {
  const [p] = await db.query<{ display_name: string }>('select display_name from players where id = $1', [
    playerId,
  ]);
  if (!p) throw new ApiError(403, 'profile_required');
  return p.display_name;
}

/** The room's open season (lobby or active), or the last one when every season has ended. */
async function currentSeason(db: Queryable, roomId: string) {
  const [s] = await db.query<{
    id: string;
    number: number;
    status: SeasonStatus;
    starts_at: Date | null;
    ends_at: Date | null;
    config: unknown;
  }>(
    `select id, number, status, starts_at, ends_at, config from seasons where room_id = $1
     order by (status <> 'ended') desc, number desc limit 1`,
    [roomId],
  );
  return s ?? null;
}

const activeCount = async (db: Queryable, roomId: string): Promise<number> =>
  (
    await db.query<{ n: number }>(
      'select count(*)::int as n from room_members where room_id = $1 and left_at is null',
      [roomId],
    )
  )[0]?.n ?? 0;

export async function createRoom(db: Db, playerId: string, name: string): Promise<RoomLobbyView> {
  await requireProfile(db, playerId);
  const roomId = await db.transaction(async (tx) => {
    // Codes are 31^6 ≈ 887M; retry the rare collision instead of failing.
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newInviteCode();
      const [room] = await tx.query<{ id: string }>(
        `insert into rooms (name, created_by, invite_code) values ($1, $2, $3)
         on conflict (invite_code) do nothing returning id`,
        [name, playerId, code],
      );
      if (!room) continue;
      await tx.query("insert into room_members (room_id, player_id, role) values ($1, $2, 'owner')", [
        room.id,
        playerId,
      ]);
      await tx.query("insert into seasons (room_id, number, status) values ($1, 1, 'lobby')", [room.id]);
      return room.id;
    }
    throw new Error('could not draw a free invite code');
  });
  return getLobby(db, playerId, roomId);
}

export async function listRooms(db: Queryable, playerId: string): Promise<RoomSummary[]> {
  const rows = await db.query<{
    id: string;
    name: string;
    role: 'owner' | 'member';
    members: number;
    number: number | null;
    status: SeasonStatus | null;
  }>(
    `select r.id, r.name, m.role,
       (select count(*)::int from room_members x where x.room_id = r.id and x.left_at is null) as members,
       s.number, s.status
     from room_members m
     join rooms r on r.id = m.room_id
     left join lateral (
       select number, status from seasons where room_id = r.id
       order by (status <> 'ended') desc, number desc limit 1
     ) s on true
     where m.player_id = $1 and m.left_at is null
     order by (s.status = 'active') desc, m.joined_at desc`,
    [playerId],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isOwner: r.role === 'owner',
    memberCount: r.members,
    season: r.number === null || r.status === null ? null : { number: r.number, status: r.status },
  }));
}

export async function getLobby(db: Queryable, playerId: string, roomId: string): Promise<RoomLobbyView> {
  const [[room], season] = await Promise.all([
    db.query<{ id: string; name: string; invite_code: string; role: string | null }>(
      `select r.id, r.name, r.invite_code, m.role from rooms r
       join room_members m on m.room_id = r.id and m.player_id = $2 and m.left_at is null
       where r.id = $1`,
      [roomId, playerId],
    ),
    currentSeason(db, roomId),
  ]);
  // Not a member looks the same as no room: rooms are private to their members.
  if (!room) throw new ApiError(404, 'not_found');
  const running = season && season.status !== 'lobby';
  const members = await db.query<{
    player_id: string;
    name: string;
    role: 'owner' | 'member';
    color: number | null;
    kingdom_id: string | null;
  }>(
    `select m.player_id, p.display_name as name, m.role, k.color, k.id as kingdom_id
     from room_members m
     join players p on p.id = m.player_id
     left join kingdoms k on k.season_id = $2 and k.player_id = m.player_id
     where m.room_id = $1 and m.left_at is null
     order by m.joined_at, m.player_id`,
    [roomId, season?.id ?? null],
  );
  const mine = members.find((m) => m.player_id === playerId);
  return {
    id: room.id,
    name: room.name,
    inviteCode: room.invite_code,
    isOwner: room.role === 'owner',
    members: members.map((m, i) => ({
      playerId: m.player_id,
      name: m.name,
      color: running && m.color !== null ? m.color : i,
      role: m.role,
      isMe: m.player_id === playerId,
    })),
    season: season
      ? {
          id: season.id,
          number: season.number,
          status: season.status,
          startsAt: ms(season.starts_at),
          endsAt: ms(season.ends_at),
          settings:
            season.status === 'lobby' ? lobbySettingsFrom(season.config) : seasonSettingsFrom(season.config),
          ...(seasonCombatV2(season.config) ? { combatV2: true as const } : {}),
          ...(seasonCombatV3(season.config) ? { combatV3: true as const } : {}),
          ...(seasonCombatV4(season.config) ? { combatV4: true as const } : {}),
          ...(seasonCombatV5(season.config) ? { combatV5: true as const } : {}),
          ...(seasonCombatV6(season.config) ? { combatV6: true as const } : {}),
          myKingdomId: running && mine ? (mine.kingdom_id ?? null) : null,
        }
      : null,
    minPlayers: ROOM.minPlayersToStart,
    maxMembers: ROOM.maxMembers,
  };
}

async function roomByCode(db: Queryable, code: string, lock = false) {
  const [room] = await db.query<{ id: string; name: string; created_by: string }>(
    `select id, name, created_by from rooms where invite_code = $1${lock ? ' for update' : ''}`,
    [code],
  );
  if (!room) throw new ApiError(404, 'room_not_found');
  return room;
}

async function isMember(db: Queryable, roomId: string, playerId: string): Promise<boolean> {
  const [m] = await db.query(
    'select 1 from room_members where room_id = $1 and player_id = $2 and left_at is null',
    [roomId, playerId],
  );
  return !!m;
}

/** What an invite link shows before you join: room name, who owns it, how full it is. */
export async function previewInvite(db: Queryable, playerId: string, code: string): Promise<InvitePreview> {
  const room = await roomByCode(db, code);
  const [[owner], season, memberCount, alreadyMember] = await Promise.all([
    db.query<{ name: string }>(
      `select p.display_name as name from room_members m join players p on p.id = m.player_id
       where m.room_id = $1 and m.role = 'owner'`,
      [room.id],
    ),
    currentSeason(db, room.id),
    activeCount(db, room.id),
    isMember(db, room.id, playerId),
  ]);
  return {
    name: room.name,
    ownerName: owner?.name ?? '',
    memberCount,
    maxMembers: ROOM.maxMembers,
    started: season?.status === 'active',
    alreadyMember,
  };
}

export async function joinRoom(db: Db, playerId: string, code: string): Promise<RoomLobbyView> {
  await requireProfile(db, playerId);
  const roomId = await db.transaction(async (tx) => {
    const room = await roomByCode(tx, code, true);
    // Joining a room you are already in just opens it, whatever its state.
    if (await isMember(tx, room.id, playerId)) return room.id;
    const season = await currentSeason(tx, room.id);
    if (season?.status === 'active') throw new ApiError(409, 'season_already_started');
    if ((await activeCount(tx, room.id)) >= ROOM.maxMembers) throw new ApiError(409, 'room_full');
    await tx.query(
      `insert into room_members (room_id, player_id, role) values ($1, $2, 'member')
       on conflict (room_id, player_id) do update set left_at = null, joined_at = now(), role = 'member'`,
      [room.id, playerId],
    );
    return room.id;
  });
  return getLobby(db, playerId, roomId);
}

/** Leave while the room is in its lobby (or between seasons). The owner hands the room to the next member. */
export async function leaveRoom(db: Db, playerId: string, roomId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [room] = await tx.query('select 1 from rooms where id = $1 for update', [roomId]);
    if (!room || !(await isMember(tx, roomId, playerId))) throw new ApiError(404, 'not_found');
    const season = await currentSeason(tx, roomId);
    if (season?.status === 'active') throw new ApiError(409, 'room_season_running');
    const [me] = await tx.query<{ role: string }>(
      'select role from room_members where room_id = $1 and player_id = $2',
      [roomId, playerId],
    );
    await tx.query(
      "update room_members set left_at = now(), role = 'member' where room_id = $1 and player_id = $2",
      [roomId, playerId],
    );
    if (me?.role === 'owner') {
      await tx.query(
        `update room_members set role = 'owner' where (room_id, player_id) = (
           select room_id, player_id from room_members where room_id = $1 and left_at is null
           order by joined_at, player_id limit 1)`,
        [roomId],
      );
    }
  });
}

/** The owner starts the lobby's season: map, kingdoms and capitals for every member, then it runs. */
export async function startSeason(
  db: Db,
  playerId: string,
  roomId: string,
  now: UtcMillis,
  makeMap: MapMaker = seasonMapMaker,
  mapSeed: () => string = () => randomBytes(16).toString('hex'),
  dailyClash = false,
): Promise<RoomLobbyView> {
  await db.transaction(async (tx) => {
    const [room] = await tx.query('select 1 from rooms where id = $1 for update', [roomId]);
    const [me] = await tx.query<{ role: string }>(
      'select role from room_members where room_id = $1 and player_id = $2 and left_at is null',
      [roomId, playerId],
    );
    if (!room || !me) throw new ApiError(404, 'not_found');
    if (me.role !== 'owner') throw new ApiError(403, 'forbidden');
    const season = await currentSeason(tx, roomId);
    if (season?.status === 'active') throw new ApiError(409, 'season_already_started');
    const members = await tx.query<{ player_id: string; name: string }>(
      `select m.player_id, p.display_name as name from room_members m join players p on p.id = m.player_id
       where m.room_id = $1 and m.left_at is null order by m.joined_at, m.player_id`,
      [roomId],
    );
    if (members.length < ROOM.minPlayersToStart)
      throw new ApiError(409, 'room_too_small', { need: ROOM.minPlayersToStart, have: members.length });

    if (season?.status !== 'lobby') throw new ApiError(409, 'season_not_started');
    const seasonId = season.id;

    const seed = mapSeed();
    const plan = makeMap(members.length, seed);
    if (plan.starts.length !== members.length) throw new Error('map seats do not match the players');
    const regionIds = await insertSeasonMap(tx, seasonId, plan);
    const usedNames = new Set<string>();
    const kingdomIds: string[] = [];
    for (const [i, m] of members.entries()) {
      // The kingdom carries the player's name so the map says whose land it is (unique per season).
      let name = m.name.slice(0, 40);
      for (let n = 2; usedNames.has(name); n++) name = `${m.name.slice(0, 36)} ${n}`;
      usedNames.add(name);
      const start = plan.starts[i];
      const capital = start ? regionIds[start.capital] : undefined;
      if (!start || !capital) throw new Error('start slot without a region');
      const [k] = await tx.query<{ id: string }>(
        `insert into kingdoms (season_id, player_id, name, color, pick_order, capital_region_id)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [seasonId, m.player_id, name, i, i + 1, capital],
      );
      // The capital and its two neighbours are the kingdom's on day one (GDD §4).
      const owned = [capital, ...start.extras.map((e) => regionIds[e])];
      // The same three regions are the kingdom's protected core (V6 never lets anyone occupy them).
      await tx.query('update regions set owner_kingdom_id = $2, core_of_kingdom_id = $2 where id = any($1::uuid[])', [
        owned,
        k?.id,
      ]);
      kingdomIds.push(k?.id ?? '');
    }
    const chosen = lobbySettingsFrom(season.config);
    const settings = dailyClash ? { ...chosen, truce: false } : chosen;
    const startsAt = new Date(now);
    const endsAt = new Date(seasonEndFor(settings, now));
    await tx.query(
      `update seasons set status = 'active', starts_at = $2, ends_at = $3, map_seed = $4, decrees_from = $2,
         config = config || $5::jsonb where id = $1`,
      [
        seasonId,
        startsAt.toISOString(),
        endsAt.toISOString(),
        seed,
        JSON.stringify({ ...settings, dailyClash }),
      ],
    );
    for (const [i, k] of kingdomIds.entries()) {
      const capital = regionIds[plan.starts[i]?.capital ?? -1];
      if (capital) {
        await foundRoyalArmy(tx, k, capital, ROYAL_ARMY_NAME);
        await startKingdomEconomy(tx, k, capital, now);
      }
      await refreshSightings(tx, seasonId, k, now);
      await scheduleDecree(tx, seasonId, k, now, endsAt.getTime(), settings);
    }
    const speed = daySpeed(settings);
    const clashClock = { startsAt: now, speed };
    const firstJournal = dailyClash ? nextClashAt(now, clashClock) : nextJournalAtFor(speed, now, now);
    if (!dailyClash || firstJournal < endsAt.getTime())
      await scheduleJournal(
        tx,
        seasonId,
        firstJournal,
        dailyClash ? clashDayKey(firstJournal, clashClock) : journalDayKey(speed, now, firstJournal),
      );
    if (seasonCombatV6(season.config)) await startScoreReads(tx, seasonId, now);
    await scheduleSeasonEnds(tx, seasonId, null);
  });
  return getLobby(db, playerId, roomId);
}

/** Open a new lobby with the last season's settings. */
export async function openNextSeason(db: Db, playerId: string, roomId: string): Promise<RoomLobbyView> {
  await db.transaction(async (tx) => {
    const [room] = await tx.query('select 1 from rooms where id = $1 for update', [roomId]);
    const [me] = await tx.query<{ role: string }>(
      'select role from room_members where room_id = $1 and player_id = $2 and left_at is null',
      [roomId, playerId],
    );
    if (!room || !me) throw new ApiError(404, 'not_found');
    if (me.role !== 'owner') throw new ApiError(403, 'forbidden');
    const season = await currentSeason(tx, roomId);
    if (season?.status !== 'ended') throw new ApiError(409, 'season_not_ended');
    await tx.query(
      `insert into seasons (room_id, number, status, config) values ($1, $2, 'lobby', $3::jsonb)`,
      [
        roomId,
        season.number + 1,
        JSON.stringify({
          // A season of an older kind hands over to the new default length; a paced one keeps its length.
          paced: false,
          ...lobbySettingsFrom(season.config),
          ...(seasonCombatV2(season.config) ? { combatV2: true } : {}),
          ...(seasonCombatV3(season.config) ? { combatV3: true } : {}),
          ...(seasonCombatV4(season.config) ? { combatV4: true } : {}),
          ...(seasonCombatV5(season.config) ? { combatV5: true } : {}),
          ...(seasonCombatV6(season.config) ? { combatV6: true } : {}),
        }),
      ],
    );
  });
  return getLobby(db, playerId, roomId);
}

/** The owner sets the next season's length, speed and truce while the room is in its lobby. */
export async function setSeasonSettings(
  db: Db,
  playerId: string,
  roomId: string,
  patch: {
    days?: number | undefined;
    speed?: number | undefined;
    truce?: boolean | undefined;
    combatV2?: boolean | undefined;
    combatV3?: boolean | undefined;
    combatV4?: boolean | undefined;
    combatV5?: boolean | undefined;
    combatV6?: boolean | undefined;
  },
): Promise<RoomLobbyView> {
  if (
    (patch.combatV4 !== undefined && typeof patch.combatV4 !== 'boolean') ||
    (patch.combatV5 !== undefined && typeof patch.combatV5 !== 'boolean') ||
    (patch.combatV6 !== undefined && typeof patch.combatV6 !== 'boolean')
  ) {
    throw new ApiError(400, 'bad_request');
  }
  const clean: Partial<SeasonSettings> = {
    ...(patch.days !== undefined ? { days: patch.days } : {}),
    ...(patch.speed !== undefined ? { speed: patch.speed } : {}),
    ...(patch.truce !== undefined ? { truce: patch.truce } : {}),
  };
  const bad = validateSeasonSettings({
    ...clean,
    ...(patch.combatV2 !== undefined ? { combatV2: patch.combatV2 } : {}),
    ...(patch.combatV3 !== undefined ? { combatV3: patch.combatV3 } : {}),
  });
  if (bad) throw new ApiError(400, bad);
  await db.transaction(async (tx) => {
    const [room] = await tx.query('select 1 from rooms where id = $1 for update', [roomId]);
    const [me] = await tx.query<{ role: string }>(
      'select role from room_members where room_id = $1 and player_id = $2 and left_at is null',
      [roomId, playerId],
    );
    if (!room || !me) throw new ApiError(404, 'not_found');
    if (me.role !== 'owner') throw new ApiError(403, 'forbidden');
    const season = await currentSeason(tx, roomId);
    if (season?.status === 'active') throw new ApiError(409, 'season_already_started');
    if (season?.status === 'lobby') {
      const rulesPatch: {
        combatV2?: boolean;
        combatV3?: boolean;
        combatV4?: boolean;
        combatV5?: boolean;
        combatV6?: boolean;
      } = {
        ...(patch.combatV2 !== undefined ? { combatV2: patch.combatV2 } : {}),
        ...(patch.combatV3 !== undefined ? { combatV3: patch.combatV3 } : {}),
        ...(patch.combatV4 !== undefined ? { combatV4: patch.combatV4 } : {}),
        ...(patch.combatV5 !== undefined ? { combatV5: patch.combatV5 } : {}),
        ...(patch.combatV6 !== undefined ? { combatV6: patch.combatV6 } : {}),
      };
      // The rulesets are exclusive: turning one on turns the others off.
      const only = (on: 'combatV2' | 'combatV3' | 'combatV4' | 'combatV5' | 'combatV6') => {
        for (const k of ['combatV2', 'combatV3', 'combatV4', 'combatV5', 'combatV6'] as const)
          rulesPatch[k] = k === on;
      };
      if (patch.combatV6 === true) only('combatV6');
      else if (patch.combatV5 === true) only('combatV5');
      else if (patch.combatV4 === true) only('combatV4');
      else if (patch.combatV3 === true) only('combatV3');
      else if (patch.combatV2 === true) only('combatV2');
      const before = lobbySettingsFrom(season.config);
      // 7, 14 or 21 days is a normal season. Any other length, or a speed, is a custom test season.
      const paced =
        clean.speed !== undefined
          ? null
          : clean.days !== undefined
            ? pacedSettings(clean.days, clean.truce ?? before.truce)
            : before.paced
              ? { ...before, ...clean }
              : null;
      const custom = { days: before.days, speed: before.paced ? 1 : before.speed, ...clean };
      const next = {
        ...(paced ?? { truce: before.truce, ...custom, paced: false }),
        ...rulesPatch,
      };
      await tx.query('update seasons set config = config || $2::jsonb where id = $1', [
        season.id,
        JSON.stringify(next),
      ]);
    } else throw new ApiError(409, 'season_not_started');
  });
  return getLobby(db, playerId, roomId);
}

/** A command supplies its timestamp. Historical reads can still use an ended kingdom. */
export async function roomKingdom(
  db: Queryable,
  playerId: string,
  roomId: string,
  at?: UtcMillis,
): Promise<string> {
  if (!(await isMember(db, roomId, playerId))) throw new ApiError(404, 'not_found');
  const season = await currentSeason(db, roomId);
  if (!season || season.status === 'lobby') throw new ApiError(409, 'season_not_started');
  if (at !== undefined && (season.status === 'ended' || (season.ends_at && at >= season.ends_at.getTime())))
    throw new ApiError(409, 'season_over');
  const [k] = await db.query<{ id: string }>(
    'select id from kingdoms where season_id = $1 and player_id = $2',
    [season.id, playerId],
  );
  if (!k) throw new ApiError(404, 'not_found');
  return k.id;
}

/** The running season's map, as the player sees it (fog of war, GDD §4). */
export async function getSeasonMap(
  db: Db,
  playerId: string,
  roomId: string,
  now: number = Date.now(),
): Promise<SeasonMapView> {
  const [member, initialSeason] = await Promise.all([
    isMember(db, roomId, playerId),
    currentSeason(db, roomId),
  ]);
  if (!member) throw new ApiError(404, 'not_found');
  let season = initialSeason;
  if (season?.status === 'active') {
    await processDueEvents(db, now, { seasonId: season.id });
    if (!season.ends_at || now >= season.ends_at.getTime()) {
      season = await currentSeason(db, roomId);
    }
  }
  if (!season || season.status === 'lobby' || !season.starts_at || !season.ends_at)
    throw new ApiError(409, 'season_not_started');
  const end = season.ends_at.getTime();
  const [[mine], standings] = await Promise.all([
    db.query<{ id: string }>('select id from kingdoms where season_id = $1 and player_id = $2', [
      season.id,
      playerId,
    ]),
    season.status === 'ended' ? readFinalStandings(db, season.id) : Promise.resolve(null),
  ]);
  const map = await readSeasonMap(
    db,
    {
      id: season.id,
      number: season.number,
      startsAt: new Date(season.starts_at).getTime(),
      endsAt: end,
    },
    mine?.id ?? null,
    Math.min(now, end),
  );
  if (!standings) return map;
  const [finalStory, nextSeason] = await Promise.all([
    readFinalStory(db, season.id),
    readNextSeasonVotes(db, roomId, season.id, playerId),
  ]);
  return { ...map, finalStandings: standings, finalStory, nextSeason };
}
