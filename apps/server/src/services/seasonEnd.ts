import {
  FINAL_JOURNAL_KIND,
  SEASON_END_TITLE,
  finalStandings,
  formatFinalJournal,
  freezeStock,
  journalDayKey,
  seasonDayInfo,
  daySpeed,
  seasonSettingsFrom,
  seasonStory,
  arabicDigits,
  type BookOfKingsView,
  type FinalStanding,
  type NextSeasonVotes,
  type JournalData,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { addInbox } from './inbox.ts';
import { gatherRanking } from './journal.ts';
import { awardLandmarks } from './scoreV6.ts';
import { enqueuePush } from './push.ts';

export const SEASON_END_EVENT = 'season_end';

/** Also backfills overdue seasons started before season-end events were introduced. */
export async function scheduleSeasonEnds(
  tx: Queryable,
  seasonId: string | null,
  through: Date | null,
): Promise<void> {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     select id, 'season_end', jsonb_build_object('seasonId', id), ends_at, 'season_end:' || id::text
     from seasons where status = 'active' and ends_at is not null
       and ($1::uuid is null or id = $1) and ($2::timestamptz is null or ends_at <= $2)
     on conflict (idempotency_key) do nothing`,
    [seasonId, through?.toISOString() ?? null],
  );
}

export async function readFinalStandings(
  db: Queryable,
  seasonId: string,
): Promise<readonly FinalStanding[] | null> {
  const [row] = await db.query<{ standings: FinalStanding[] }>(
    "select data->'finalStandings' as standings from chronicle_entries where season_id = $1 and kind = $2",
    [seasonId, FINAL_JOURNAL_KIND],
  );
  return row?.standings ?? null;
}

/** The finale's story lines, stored with the final standings (empty for seasons ended before 2026-12-14). */
export async function readFinalStory(db: Queryable, seasonId: string): Promise<readonly string[]> {
  const [row] = await db.query<{ story: string[] | null }>(
    "select data->'story' as story from chronicle_entries where season_id = $1 and kind = $2",
    [seasonId, FINAL_JOURNAL_KIND],
  );
  return row?.story ?? [];
}

/** Who said "I'm in" for the next season, out of the room's current members. */
export async function readNextSeasonVotes(
  db: Queryable,
  roomId: string,
  seasonId: string,
  playerId: string,
): Promise<NextSeasonVotes> {
  const rows = await db.query<{ player_id: string; name: string }>(
    `select v.player_id, coalesce(k.name, p.display_name) as name
     from next_season_votes v
     join room_members m on m.room_id = $1 and m.player_id = v.player_id and m.left_at is null
     join players p on p.id = v.player_id
     left join kingdoms k on k.season_id = v.season_id and k.player_id = v.player_id
     where v.season_id = $2 order by v.voted_at, v.player_id`,
    [roomId, seasonId],
  );
  const [members] = await db.query<{ n: number }>(
    'select count(*)::int as n from room_members where room_id = $1 and left_at is null',
    [roomId],
  );
  return {
    ready: rows.map((r) => r.name),
    members: members?.n ?? 0,
    mine: rows.some((r) => r.player_id === playerId),
  };
}

/**
 * "I'm in" for the next season (decision 2026-12-14). Idempotent; the room owner gets a push for each new vote.
 * Only on the room's current season once it has ended.
 */
export async function voteNextSeason(
  db: Queryable,
  roomId: string,
  playerId: string,
): Promise<NextSeasonVotes> {
  const [season] = await db.query<{ id: string; status: string }>(
    `select s.id, s.status from seasons s
     join room_members m on m.room_id = s.room_id and m.player_id = $2 and m.left_at is null
     where s.room_id = $1 order by s.number desc limit 1`,
    [roomId, playerId],
  );
  if (!season) throw new ApiError(404, 'not_found');
  if (season.status !== 'ended') throw new ApiError(409, 'season_not_ended');
  const [added] = await db.query<{ player_id: string }>(
    `insert into next_season_votes (season_id, player_id) values ($1, $2)
     on conflict do nothing returning player_id`,
    [season.id, playerId],
  );
  const votes = await readNextSeasonVotes(db, roomId, season.id, playerId);
  if (added) {
    const owners = await db.query<{ player_id: string }>(
      "select player_id from room_members where room_id = $1 and role = 'owner' and left_at is null and player_id <> $2",
      [roomId, playerId],
    );
    const who = votes.ready.at(-1) ?? '';
    for (const o of owners)
      await enqueuePush(db, o.player_id, {
        kind: 'nextSeason',
        title: 'موسم جديد؟',
        body: `${who} جاهز للموسم الجاي (${arabicDigits(votes.ready.length)} من ${arabicDigits(votes.members)})`,
        url: '/',
      });
  }
  return votes;
}

/** The room's Book of Kings: every ended season, newest first (GDD §12, decision 2026-12-14). */
export async function readBookOfKings(
  db: Queryable,
  roomId: string,
  playerId: string,
): Promise<BookOfKingsView> {
  const [room] = await db.query<{ name: string }>(
    `select r.name from rooms r join room_members m on m.room_id = r.id and m.player_id = $2 and m.left_at is null
     where r.id = $1`,
    [roomId, playerId],
  );
  if (!room) throw new ApiError(404, 'not_found');
  const rows = await db.query<{
    number: number;
    ends_at: Date;
    standings: FinalStanding[] | null;
    story: string[] | null;
  }>(
    `select s.number, s.ends_at, c.data->'finalStandings' as standings, c.data->'story' as story
     from seasons s join chronicle_entries c on c.season_id = s.id and c.kind = $2
     where s.room_id = $1 and s.status = 'ended' order by s.number desc`,
    [roomId, FINAL_JOURNAL_KIND],
  );
  return {
    roomName: room.name,
    seasons: rows.map((r) => ({
      number: r.number,
      endedAt: r.ends_at.getTime(),
      standings: r.standings ?? [],
      story: r.story ?? [],
    })),
  };
}

export async function completeSeasonEnd(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: number,
  eventId: string,
): Promise<void> {
  const seasonId = payload.seasonId;
  if (typeof seasonId !== 'string') throw new Error('season_end: payload has no seasonId');
  const [season] = await tx.query<{
    room_id: string;
    starts_at: Date;
    ends_at: Date;
    config: unknown;
  }>(
    `update seasons set status = 'ended' where id = $1 and status = 'active' and ends_at <= $2
     returning room_id, starts_at, ends_at, config`,
    [seasonId, new Date(firesAt).toISOString()],
  );
  if (!season) return;

  const end = season.ends_at.getTime();
  const publishedAt = season.ends_at.toISOString();
  await awardLandmarks(tx, seasonId, end, null);
  const ranking = await gatherRanking(tx, seasonId, end);
  const battles = await tx.query<{
    attacker_kingdom_id: string;
    defender_kingdom_id: string | null;
    result: string;
    summary: {
      attacker?: { lost?: number | Record<string, number> };
      defender?: { lost?: number | Record<string, number> };
    } | null;
    occupied: boolean;
    region_name: string;
    fought_at: Date;
  }>(
    `select b.attacker_kingdom_id, b.defender_kingdom_id, b.result, b.log->'summary' as summary,
       coalesce((b.effect->>'occupied')::boolean, false) as occupied, r.name as region_name, b.fought_at
     from battles b join regions r on r.id = b.region_id
     where b.season_id = $1 and b.kind = 'march' and b.fought_at <= $2
     order by b.fought_at, b.id`,
    [seasonId, publishedAt],
  );
  // A betrayal succeeded if the betrayer won the first battle against the victim after it (GDD §12 Fox).
  const betrayals = await tx.query<{ betrayer_id: string; victim_id: string; betrayed_at: Date }>(
    `select betrayer_id, case when betrayer_id = proposer_id then recipient_id else proposer_id end as victim_id,
       betrayed_at
     from treaties where season_id = $1 and status = 'betrayed' and betrayer_id is not null
       and betrayed_at is not null and betrayed_at <= $2
     order by betrayed_at, id`,
    [seasonId, publishedAt],
  );
  const lost = (side?: { lost?: number | Record<string, number> } | null): number => {
    if (!side?.lost) return 0;
    if (typeof side.lost === 'number') return side.lost;
    return Object.values(side.lost).reduce((sum, n) => sum + n, 0);
  };
  const succeeded = (b: (typeof betrayals)[number]) => {
    const pair = [b.betrayer_id, b.victim_id];
    const first = battles.find(
      (x) =>
        x.fought_at >= b.betrayed_at &&
        x.defender_kingdom_id !== null &&
        pair.includes(x.attacker_kingdom_id) &&
        pair.includes(x.defender_kingdom_id),
    );
    if (!first) return false;
    const winner = first.result === 'attacker' ? first.attacker_kingdom_id : first.defender_kingdom_id;
    return winner === b.betrayer_id;
  };
  const standings = finalStandings(
    ranking,
    battles.map((battle) => ({
      attackerId: battle.attacker_kingdom_id,
      defenderId: battle.defender_kingdom_id,
      attackerLost: lost(battle.summary?.attacker),
      defenderLost: lost(battle.summary?.defender),
      defenderWon: battle.result === 'defender',
    })),
    betrayals.map((b) => ({ betrayerId: b.betrayer_id, succeeded: succeeded(b) })),
  );
  const clock = seasonSettingsFrom(season.config);
  const dayOf = (at: Date) =>
    seasonDayInfo({ startsAt: season.starts_at.getTime(), endsAt: end, clock }, at.getTime()).day;
  const nameOf = (id: string | null) => ranking.find((r) => r.kingdomId === id)?.name ?? null;
  const story = seasonStory({
    standings,
    battles: battles.map((b) => ({
      attacker: nameOf(b.attacker_kingdom_id) ?? '',
      defender: b.defender_kingdom_id ? (nameOf(b.defender_kingdom_id) ?? '') : null,
      region: b.region_name,
      day: dayOf(b.fought_at),
      losses: lost(b.summary?.attacker) + lost(b.summary?.defender),
      attackerWon: b.result === 'attacker',
      occupied: b.occupied,
    })),
    betrayals: betrayals.map((b) => ({
      day: dayOf(b.betrayed_at),
      betrayer: nameOf(b.betrayer_id) ?? '',
      victim: nameOf(b.victim_id) ?? '',
    })),
  });
  const data: JournalData = {
    dayNumber: clock.days,
    finalStandings: standings,
    story,
    ranking,
    battles: [],
    battleTotal: 0,
    changes: [],
    hero: null,
    flop: null,
  };
  await tx.query(
    `insert into chronicle_entries (season_id, kind, day, body, data, published_at)
     values ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      seasonId,
      FINAL_JOURNAL_KIND,
      journalDayKey(daySpeed(clock), season.starts_at.getTime(), end),
      formatFinalJournal(standings, story),
      JSON.stringify(data),
      publishedAt,
    ],
  );
  const members = await tx.query<{ player_id: string; kingdom_id: string | null }>(
    `select m.player_id, k.id as kingdom_id from room_members m
     left join kingdoms k on k.season_id = $1 and k.player_id = m.player_id
     where m.room_id = $2 and m.left_at is null`,
    [seasonId, season.room_id],
  );
  const winner = standings[0]?.name ?? null;
  const body = winner ? `ملك الموسم · ${winner}. قول لو انت معانا في الموسم الجاي` : 'شوف الترتيب النهائي';
  for (const member of members) {
    await addInbox(tx, member.kingdom_id, 'season_end', seasonId, { winner }, end);
    await enqueuePush(tx, member.player_id, {
      kind: 'seasonEnd',
      title: SEASON_END_TITLE,
      body,
      url: '/?journal=1',
    });
  }
  const kingdoms = await tx.query<{ id: string }>('select id from kingdoms where season_id = $1', [seasonId]);
  for (const { id } of kingdoms) {
    await writeStock(tx, id, freezeStock(await lockStock(tx, id), end));
  }
  await tx.query(
    "update scheduled_events set status = 'cancelled' where season_id = $1 and status = 'pending' and id <> $2",
    [seasonId, eventId],
  );
}
