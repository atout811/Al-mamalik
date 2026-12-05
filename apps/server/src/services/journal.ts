/**
 * The daily journal (GDD §13). Legacy seasons publish at their old morning schedule; staged daily-clash
 * seasons resolve their 21:00 battles and publish together in one transaction. One entry per season/day.
 */
import {
  JOURNAL_KIND,
  JOURNAL_TOP_ITEMS,
  cairoDayKey,
  journalDayKey,
  journalWindowMs,
  nextJournalAtFor,
  nextClashAt,
  previousClashAt,
  clashDayKey,
  dayHeroes,
  formatGroupJournal,
  rankJournalScores,
  topBattles,
  type JournalBattle,
  type JournalData,
  type JournalRegionChange,
  type SimResult,
  type UtcMillis,
} from '@mamalik/shared';
import { randomBytes } from 'node:crypto';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { seasonSettings, seasonClashClock } from './clock.ts';
import { completeArrival } from './march.ts';
import { enqueuePush } from './push.ts';

export const DAILY_JOURNAL_EVENT = 'daily_journal';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const DAY_MS = 24 * 60 * 60 * 1000;

/** Inserts the day's event. One per season and Cairo day (idempotency key), so calling twice is harmless. */
export async function scheduleJournal(
  tx: Queryable,
  seasonId: string,
  at: UtcMillis,
  key: string = cairoDayKey(at),
): Promise<void> {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
    [
      seasonId,
      DAILY_JOURNAL_EVENT,
      JSON.stringify({ seasonId }),
      iso(at),
      `${DAILY_JOURNAL_EVENT}:${seasonId}:${key}`,
    ],
  );
}

/** Seasons that started before this step (or lost their event) get the next 09:00 on first read. */
export async function ensureJournalScheduled(tx: Queryable, seasonId: string, now: UtcMillis): Promise<void> {
  const [pending] = await tx.query(
    `select 1 from scheduled_events where season_id = $1 and type = $2 and status = 'pending' limit 1`,
    [seasonId, DAILY_JOURNAL_EVENT],
  );
  if (pending) return;
  const [season] = await tx.query<{ starts_at: Date | null }>('select starts_at from seasons where id = $1', [
    seasonId,
  ]);
  const { speed } = await seasonSettings(tx, seasonId);
  const start = season?.starts_at?.getTime() ?? now;
  const clash = await seasonClashClock(tx, seasonId);
  const at = clash ? nextClashAt(now, clash) : nextJournalAtFor(speed, start, now);
  await scheduleJournal(tx, seasonId, at, clash ? clashDayKey(at, clash) : journalDayKey(speed, start, at));
}

async function shareToken(tx: Queryable, battleId: string, playerId: string): Promise<string> {
  const [live] = await tx.query<{ token: string }>(
    'select token from battle_shares where battle_id = $1 and revoked_at is null',
    [battleId],
  );
  if (live) return live.token;
  const token = randomBytes(24).toString('base64url');
  await tx.query('insert into battle_shares (battle_id, created_by, token) values ($1, $2, $3)', [
    battleId,
    playerId,
    token,
  ]);
  return token;
}

interface BattleFact extends Omit<JournalBattle, 'token'> {
  attackerPlayerId: string;
}

async function gatherBattles(tx: Queryable, seasonId: string, from: UtcMillis, to: UtcMillis) {
  const rows = await tx.query<{
    id: string;
    region_name: string;
    attacker_name: string;
    attacker_player: string;
    defender_name: string | null;
    result: 'attacker' | 'defender';
    effect: { occupied?: boolean } | null;
    summary: SimResult | null;
  }>(
    `select b.id, r.name as region_name, ak.name as attacker_name, ak.player_id as attacker_player,
            dk.name as defender_name, b.result, b.effect, b.log->'summary' as summary
     from battles b
       join regions r on r.id = b.region_id
       join kingdoms ak on ak.id = b.attacker_kingdom_id
       left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.season_id = $1 and b.kind = 'march' and b.fought_at > $2 and b.fought_at <= $3
     order by b.fought_at, b.id`,
    [seasonId, iso(from), iso(to)],
  );
  return rows.map((r): BattleFact => {
    const lost = (s: SimResult['attacker'] | undefined) =>
      Object.values(s?.lost ?? {}).reduce((a, n) => a + (Number(n) || 0), 0);
    return {
      battleId: r.id,
      regionName: r.region_name,
      attackerName: r.attacker_name,
      attackerPlayerId: r.attacker_player,
      defenderName: r.defender_name,
      attackerWon: r.result === 'attacker',
      occupied: r.effect?.occupied === true,
      casualties: lost(r.summary?.attacker) + lost(r.summary?.defender),
    };
  });
}

async function gatherRanking(tx: Queryable, seasonId: string, to: UtcMillis) {
  const rows = await tx.query<{
    id: string;
    name: string;
    regions: number;
    rich: number;
    wins: number;
  }>(
    `select k.id, k.name,
       (select count(*)::int from regions r where r.owner_kingdom_id = k.id) as regions,
       (select count(*)::int from regions r where r.owner_kingdom_id = k.id and r.richness = 'rich') as rich,
       (select count(*)::int from battles b where b.season_id = $1 and b.kind = 'march' and b.fought_at <= $2
          and ((b.attacker_kingdom_id = k.id and b.result = 'attacker')
            or (b.defender_kingdom_id = k.id and b.result = 'defender'))) as wins
     from kingdoms k where k.season_id = $1`,
    [seasonId, iso(to)],
  );
  return rankJournalScores(
    rows.map((r) => ({
      kingdomId: r.id,
      name: r.name,
      regions: r.regions,
      richRegions: r.rich,
      battlesWon: r.wins,
    })),
  );
}

/** Worker handler for `daily_journal`. */
export async function completeJournal(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = typeof payload.seasonId === 'string' ? payload.seasonId : null;
  if (!seasonId) throw new Error('daily_journal: payload has no seasonId');
  const [season] = await tx.query<{ status: string; starts_at: Date | null; ends_at: Date | null }>(
    'select status, starts_at, ends_at from seasons where id = $1 for update',
    [seasonId],
  );
  if (!season || season.status !== 'active' || !season.starts_at) return;

  const { speed } = await seasonSettings(tx, seasonId);
  const start = season.starts_at.getTime();
  const clash = await seasonClashClock(tx, seasonId);
  const day = clash ? clashDayKey(firesAt, clash) : journalDayKey(speed, start, firesAt);
  const [exists] = await tx.query(
    'select 1 from chronicle_entries where season_id = $1 and kind = $2 and day = $3',
    [seasonId, JOURNAL_KIND, day],
  );
  if (!exists) {
    if (clash) {
      // One season transaction and lock, so a retried journal can never publish a partial clash.
      const armies = await tx.query<{ id: string; arrives_at: Date }>(
        `select id, arrives_at from armies where season_id = $1 and status = 'marching' and arrives_at <= $2
         order by arrives_at, departs_at, created_at, id`,
        [seasonId, iso(firesAt)],
      );
      if (armies.some((a) => a.arrives_at.getTime() < firesAt))
        throw new Error('daily_clash: missed an earlier clash; refusing later formation resolution');
      const guardRemaining = new Map<string, number>();
      for (const army of armies)
        await completeArrival(tx, { armyId: army.id }, army.arrives_at.getTime(), guardRemaining);
    }
    const facts = await gatherBattles(
      tx,
      seasonId,
      clash ? previousClashAt(firesAt, clash) : firesAt - journalWindowMs(speed),
      firesAt,
    );
    const top = topBattles(facts, JOURNAL_TOP_ITEMS);
    const battles: JournalBattle[] = [];
    for (const f of top) {
      const { attackerPlayerId, ...rest } = f;
      battles.push({ ...rest, token: await shareToken(tx, f.battleId, attackerPlayerId) });
    }
    const changes: JournalRegionChange[] = facts
      .filter((f) => f.attackerWon && f.occupied)
      .map((f) => ({ regionName: f.regionName, fromName: f.defenderName, toName: f.attackerName }));
    const { hero, flop } = dayHeroes(facts);
    const data: JournalData = {
      dayNumber:
        Math.floor((Date.parse(day) - Date.parse(cairoDayKey(season.starts_at.getTime()))) / DAY_MS) + 1,
      battles,
      battleTotal: facts.length,
      changes,
      ranking: await gatherRanking(tx, seasonId, firesAt),
      hero,
      flop,
    };
    const body = formatGroupJournal(data, process.env.APP_URL ?? '');
    await tx.query(
      `insert into chronicle_entries (season_id, kind, day, body, data, published_at)
       values ($1, $2, $3, $4, $5::jsonb, $6) on conflict (season_id, kind, day) do nothing`,
      [seasonId, JOURNAL_KIND, day, body, JSON.stringify(data), iso(firesAt)],
    );
    const members = await tx.query<{ player_id: string }>(
      'select player_id from kingdoms where season_id = $1',
      [seasonId],
    );
    const lead = data.battles[0];
    const text = lead
      ? `${data.battleTotal} معارك إمبارح. أهمها في ${lead.regionName}`
      : 'يوم هادي إمبارح. شوف الترتيب';
    for (const m of members)
      await enqueuePush(tx, m.player_id, { title: 'جرنال الممالك طلع', body: text, url: '/?journal=1' });
  }

  const next = clash ? nextClashAt(firesAt, clash) : nextJournalAtFor(speed, start, firesAt);
  if (season.ends_at && next < season.ends_at.getTime())
    await scheduleJournal(
      tx,
      seasonId,
      next,
      clash ? clashDayKey(next, clash) : journalDayKey(speed, start, next),
    );
}

export interface JournalEntryView {
  id: string;
  day: string;
  dayNumber: number;
  publishedAt: number;
  /** WhatsApp-ready text, with replay links. */
  text: string;
  battles: readonly JournalBattle[];
  changes: readonly JournalRegionChange[];
  ranking: JournalData['ranking'];
  hero: JournalData['hero'];
  flop: JournalData['flop'];
  battleTotal: number;
}

/** The season's journals, newest first. Anyone in the room may read them (they are public by design). */
export async function listJournals(
  db: Queryable,
  seasonId: string,
  appUrl: string,
  limit = 21,
): Promise<JournalEntryView[]> {
  const rows = await db.query<{ id: string; day: string; data: JournalData; published_at: Date }>(
    `select id, day, data, published_at from chronicle_entries
     where season_id = $1 and kind = $2 order by published_at desc limit $3`,
    [seasonId, JOURNAL_KIND, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    day: r.day,
    dayNumber: r.data.dayNumber,
    publishedAt: r.published_at.getTime(),
    text: formatGroupJournal(r.data, appUrl),
    battles: r.data.battles,
    changes: r.data.changes,
    ranking: r.data.ranking,
    hero: r.data.hero,
    flop: r.data.flop,
    battleTotal: r.data.battleTotal,
  }));
}

export async function seasonOfKingdom(db: Queryable, kingdomId: string): Promise<string> {
  const [k] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (!k) throw new ApiError(404, 'not_found');
  return k.season_id;
}
