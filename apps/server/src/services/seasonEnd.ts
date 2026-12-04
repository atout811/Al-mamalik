import {
  FINAL_JOURNAL_KIND,
  SEASON_END_TITLE,
  finalStandings,
  formatFinalJournal,
  freezeStock,
  journalDayKey,
  seasonSettingsFrom,
  type FinalStanding,
  type JournalData,
  type SimResult,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { lockStock, writeStock } from './build.ts';
import { addInbox } from './inbox.ts';
import { gatherRanking } from './journal.ts';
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
  const ranking = await gatherRanking(tx, seasonId, end);
  const battles = await tx.query<{
    attacker_kingdom_id: string;
    defender_kingdom_id: string | null;
    result: string;
    summary: SimResult | null;
  }>(
    `select attacker_kingdom_id, defender_kingdom_id, result, log->'summary' as summary
     from battles where season_id = $1 and kind = 'march' and fought_at <= $2`,
    [seasonId, publishedAt],
  );
  const lost = (side?: SimResult['attacker']) =>
    Object.values(side?.lost ?? {}).reduce((sum, n) => sum + n, 0);
  const standings = finalStandings(
    ranking,
    battles.map((battle) => ({
      attackerId: battle.attacker_kingdom_id,
      defenderId: battle.defender_kingdom_id,
      attackerLost: lost(battle.summary?.attacker),
      defenderLost: lost(battle.summary?.defender),
      defenderWon: battle.result === 'defender',
    })),
  );
  const { speed, days } = seasonSettingsFrom(season.config);
  const data: JournalData = {
    dayNumber: days,
    finalStandings: standings,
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
      journalDayKey(speed, season.starts_at.getTime(), end),
      formatFinalJournal(standings),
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
  const body = winner ? `ملك الموسم · ${winner}` : 'شوف الترتيب النهائي';
  for (const member of members) {
    await addInbox(tx, member.kingdom_id, 'season_end', seasonId, { winner }, end);
    await enqueuePush(tx, member.player_id, { title: SEASON_END_TITLE, body, url: '/?journal=1' });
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
