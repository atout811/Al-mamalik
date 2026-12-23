/**
 * The daily journal (GDD §13). Legacy seasons publish at their old morning schedule; staged daily-clash
 * seasons resolve their 21:00 battles and publish together in one transaction. One entry per season/day.
 */
import {
  JOURNAL_KIND,
  FINAL_JOURNAL_KIND,
  JOURNAL_TOP_ITEMS,
  cairoDayKey,
  journalDayKey,
  journalWindowMs,
  decreeForDay,
  nextJournalAtFor,
  nextClashAt,
  previousClashAt,
  clashDayKey,
  dayHeroes,
  eraOpenings,
  eraPlanFrom,
  formatGroupJournal,
  rankJournalScores,
  rankScoresV6,
  daySpeed,
  seasonSettingsFrom,
  topBattles,
  type CastlePower,
  type ClashClock,
  type LandmarkKind,
  type JournalBattle,
  type JournalWalkover,
  v6BattleTerrain,
  type JournalData,
  type JournalRegionChange,
  type UtcMillis,
} from '@mamalik/shared';
import { randomBytes } from 'node:crypto';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { ledgerTotals } from './scoreV6.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { completeCampaigns } from './campaigns.ts';
import { endClashAid } from './aid.ts';
import { settleProtectionAtClash } from './agreements.ts';
import { completeArrival } from './march.ts';
import { seasonDecree } from './decree.ts';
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
     select id, $2, $3::jsonb, $4, $5 from seasons
     where id = $1 and status = 'active' and $4 < ends_at
     on conflict (idempotency_key) do nothing`,
    [
      seasonId,
      DAILY_JOURNAL_EVENT,
      JSON.stringify({ seasonId }),
      iso(at),
      `${DAILY_JOURNAL_EVENT}:${seasonId}:${key}`,
    ],
  );
}

function clashClockFrom(
  startsAt: Date | null,
  endsAt: Date | null,
  config: unknown,
  speed: number,
): (ClashClock & { endsAt: number | null }) | null {
  if (
    !startsAt ||
    !config ||
    typeof config !== 'object' ||
    !('dailyClash' in config) ||
    config.dailyClash !== true
  )
    return null;
  return { startsAt: startsAt.getTime(), speed, endsAt: endsAt?.getTime() ?? null };
}

/** Seasons that started before this step (or lost their event) get the next 09:00 on first read. */
export async function ensureJournalScheduled(tx: Queryable, seasonId: string, now: UtcMillis): Promise<void> {
  const [pending] = await tx.query(
    `select 1 from scheduled_events where season_id = $1 and type = $2 and status = 'pending' limit 1`,
    [seasonId, DAILY_JOURNAL_EVENT],
  );
  if (pending) return;
  const [season] = await tx.query<{ starts_at: Date; ends_at: Date | null; config: unknown }>(
    "select starts_at, ends_at, config from seasons where id = $1 and status = 'active' and ends_at > $2 for no key update",
    [seasonId, iso(now)],
  );
  if (!season) return;
  const speed = daySpeed(seasonSettingsFrom(season.config));
  const start = season.starts_at.getTime();
  const clash = clashClockFrom(season.starts_at, season.ends_at, season.config, speed);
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
  /** Not published with the battle. */
  source: { playerId: string; landmark: LandmarkKind | null };
}

async function gatherBattles(tx: Queryable, seasonId: string, from: UtcMillis, to: UtcMillis) {
  const rows = await tx.query<{
    id: string;
    region_name: string;
    attacker_name: string;
    attacker_player: string;
    defender_name: string | null;
    result: 'attacker' | 'defender';
    effect: { occupied?: boolean; core?: boolean; lootShielded?: boolean } | null;
    summary: {
      attacker?: { lost?: number | Record<string, number> };
      defender?: { lost?: number | Record<string, number> };
    } | null;
    sim_version: number | null;
    terrain: string | null;
    landmark: LandmarkKind | null;
  }>(
    `select b.id, r.name as region_name, ak.name as attacker_name, ak.player_id as attacker_player,
            dk.name as defender_name, b.result, b.effect, b.log->'summary' as summary,
            b.sim_version, r.terrain, l.kind as landmark
     from battles b
       join regions r on r.id = b.region_id
       left join season_landmarks l on l.region_id = r.id
       join kingdoms ak on ak.id = b.attacker_kingdom_id
       left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.season_id = $1 and b.kind = 'march' and b.fought_at > $2 and b.fought_at <= $3
     order by b.fought_at, b.id`,
    [seasonId, iso(from), iso(to)],
  );
  return rows.map((r): BattleFact => {
    const lost = (s: { lost?: number | Record<string, number> } | undefined): number => {
      if (!s?.lost) return 0;
      if (typeof s.lost === 'number') return s.lost;
      return Object.values(s.lost).reduce((a, n) => a + (Number(n) || 0), 0);
    };
    return {
      battleId: r.id,
      regionName: r.region_name,
      attackerName: r.attacker_name,
      source: { playerId: r.attacker_player, landmark: r.landmark },
      defenderName: r.defender_name,
      attackerWon: r.result === 'attacker',
      occupied: r.effect?.occupied === true,
      casualties: lost(r.summary?.attacker) + lost(r.summary?.defender),
      // Combat V6 battles (sim_version 10 legacy or 11 Hex primary) also tell the field and what the core rule did.
      ...(r.sim_version === 10 || r.sim_version === 11
        ? {
            terrain: v6BattleTerrain(r.terrain) as JournalBattle['terrain'] & string,
            ...(r.effect?.core ? { core: true } : {}),
            ...(r.effect?.lootShielded ? { lootShielded: true } : {}),
          }
        : {}),
    };
  });
}

/** Combat V6: marches that found the region empty (no battle row; the attacker's inbox card has no battleId). */
async function gatherWalkovers(
  tx: Queryable,
  seasonId: string,
  from: UtcMillis,
  to: UtcMillis,
): Promise<JournalWalkover[]> {
  const rows = await tx.query<{
    region: string;
    attacker: string;
    opponent: string | null;
    landmark: LandmarkKind | null;
  }>(
    `select i.data->>'regionName' as region, k.name as attacker, i.data->>'opponentName' as opponent,
       l.kind as landmark
     from inbox_items i join kingdoms k on k.id = i.kingdom_id
       left join season_landmarks l on l.region_id::text = i.data->>'regionId'
     where k.season_id = $1 and i.kind = 'battle' and i.data->>'battleId' is null and i.data->>'role' = 'attacker'
       and i.created_at > $2 and i.created_at <= $3
     order by i.created_at, i.id`,
    [seasonId, iso(from), iso(to)],
  );
  return rows.map((r) => ({
    regionName: r.region,
    attackerName: r.attacker,
    defenderName: r.opponent && r.opponent !== 'قطاع الطرق' ? r.opponent : null,
    ...(r.landmark ? { landmark: r.landmark } : {}),
  }));
}

/** Landmark seasons: the castle powers announced in the window, from the news cards the others got. */
async function gatherCastlePowers(tx: Queryable, seasonId: string, from: UtcMillis, to: UtcMillis) {
  return tx.query<{ name: string; power: CastlePower }>(
    `select name, power from (
       select distinct on (i.ref) i.data->>'byName' as name, i.data->>'power' as power, i.created_at
       from inbox_items i join kingdoms k on k.id = i.kingdom_id
       where k.season_id = $1 and i.kind = 'landmark' and i.data->>'event' = 'power'
         and i.created_at > $2 and i.created_at <= $3
       order by i.ref) p order by created_at`,
    [seasonId, iso(from), iso(to)],
  );
}

/** What opened in the window; with the castle, every defensive and full alliance still standing. */
async function gatherEra(
  tx: Queryable,
  seasonId: string,
  config: unknown,
  from: UtcMillis,
  to: UtcMillis,
): Promise<JournalData['era'] | null> {
  const plan = eraPlanFrom(config);
  const opened = plan ? eraOpenings(plan).filter((o) => o.at > from && o.at <= to) : [];
  if (!opened.length) return null;
  const alliances = opened.some((o) => o.kind === 'castle')
    ? await tx.query<{ a: string; b: string }>(
        `select a.name as a, b.name as b from treaties t
           join kingdoms a on a.id = t.proposer_id join kingdoms b on b.id = t.recipient_id
         where t.season_id = $1 and t.status = 'active' and t.kind <> 'nonAggression'
           and (t.ends_at is null or t.ends_at > $2) order by t.accepted_at, t.id`,
        [seasonId, iso(to)],
      )
    : null;
  return { opened: opened.map((o) => o.kind), ...(alliances ? { alliances } : {}) };
}

/** Combat V6: objective points each kingdom earned in the window, highest first. */
async function gatherObjectives(tx: Queryable, seasonId: string, from: UtcMillis, to: UtcMillis) {
  return tx.query<{ name: string; points: number }>(
    `select k.name, sum(e.points)::int as points from score_events e join kingdoms k on k.id = e.kingdom_id
     where e.season_id = $1 and e.awarded_at > $2 and e.awarded_at <= $3
     group by k.name order by points desc, k.name`,
    [seasonId, iso(from), iso(to)],
  );
}

export async function gatherRanking(tx: Queryable, seasonId: string, to: UtcMillis) {
  const rows = await tx.query<{
    id: string;
    name: string;
    regions: number;
    rich: number;
    wins: number;
  }>(
    // The first later capture records the owner at the cutoff, even in a legacy season that overran.
    `with later_captures as (
       select distinct on (region_id) region_id, defender_kingdom_id
       from battles where season_id = $1 and kind = 'march' and fought_at > $2
         and effect->>'occupied' = 'true'
       order by region_id, fought_at, created_at, id
     ), ownership as (
       select case when b.region_id is null then r.owner_kingdom_id else b.defender_kingdom_id end as owner_id,
              r.richness
       from regions r left join later_captures b on b.region_id = r.id where r.season_id = $1
     )
     select k.id, k.name,
       (select count(*)::int from ownership r where r.owner_id = k.id) as regions,
       (select count(*)::int from ownership r where r.owner_id = k.id and r.richness = 'rich') as rich,
       (select count(*)::int from battles b where b.season_id = $1 and b.kind = 'march' and b.fought_at <= $2
          and ((b.attacker_kingdom_id = k.id and b.result = 'attacker')
            or (b.defender_kingdom_id = k.id and b.result = 'defender'))) as wins
     from kingdoms k where k.season_id = $1`,
    [seasonId, iso(to)],
  );
  const scoreRows = rows.map((r) => ({
    kingdomId: r.id,
    name: r.name,
    regions: r.regions,
    richRegions: r.rich,
    battlesWon: r.wins,
  }));
  // Combat V6: land 10 x sqrt + independent capital + the objective ledger; no points per battle won.
  if (await seasonIsCombatV6(tx, seasonId)) {
    const ledger = await ledgerTotals(tx, seasonId, to);
    return rankScoresV6(scoreRows.map((r) => ({ ...r, ledgerPoints: ledger.get(r.kingdomId) ?? 0 })));
  }
  return rankJournalScores(scoreRows);
}

/** Worker handler for `daily_journal`. */
export async function completeJournal(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = typeof payload.seasonId === 'string' ? payload.seasonId : null;
  if (!seasonId) throw new Error('daily_journal: payload has no seasonId');
  const [season] = await tx.query<Parameters<typeof seasonDecree>[0] & { status: string }>(
    'select id, status, config, map_seed, starts_at, ends_at, decrees_from from seasons where id = $1 for no key update',
    [seasonId],
  );
  if (!season || season.status !== 'active' || !season.starts_at) return;
  if (season.ends_at && firesAt >= season.ends_at.getTime()) return;

  const speed = daySpeed(seasonSettingsFrom(season.config));
  const start = season.starts_at.getTime();
  const clash = clashClockFrom(season.starts_at, season.ends_at, season.config, speed);
  const day = clash ? clashDayKey(firesAt, clash) : journalDayKey(speed, start, firesAt);
  const [exists] = await tx.query(
    'select 1 from chronicle_entries where season_id = $1 and kind = $2 and day = $3',
    [seasonId, JOURNAL_KIND, day],
  );
  if (!exists) {
    let campaigns: string[] = [];
    if (clash) {
      // One season transaction and lock, so a retried journal can never publish a partial clash.
      const armies = await tx.query<{ id: string; arrives_at: Date; leg_id: string | null }>(
        `select id, arrives_at, leg_id from armies where season_id = $1 and status = 'marching' and arrives_at <= $2
         order by arrives_at, departs_at, created_at, id`,
        [seasonId, iso(firesAt)],
      );
      if (armies.some((a) => a.arrives_at.getTime() < firesAt))
        throw new Error('daily_clash: missed an earlier clash; refusing later formation resolution');
      await settleProtectionAtClash(tx, seasonId, firesAt);
      const guardRemaining = new Map<string, number>();
      for (const army of armies)
        await completeArrival(
          tx,
          { armyId: army.id, legId: army.leg_id },
          army.arrives_at.getTime(),
          guardRemaining,
        );
      await endClashAid(tx, seasonId, firesAt);
      campaigns = await completeCampaigns(tx, seasonId, firesAt);
    }
    const windowFrom = clash ? previousClashAt(firesAt, clash) : firesAt - journalWindowMs(speed);
    const facts = await gatherBattles(tx, seasonId, windowFrom, firesAt);
    const v6 = await seasonIsCombatV6(tx, seasonId);
    const walkovers = v6 ? await gatherWalkovers(tx, seasonId, windowFrom, firesAt) : [];
    const objectives = v6 ? await gatherObjectives(tx, seasonId, windowFrom, firesAt) : [];
    const castlePowers = await gatherCastlePowers(tx, seasonId, windowFrom, firesAt);
    const era = await gatherEra(tx, seasonId, season.config, windowFrom, firesAt);
    const top = topBattles(facts, JOURNAL_TOP_ITEMS);
    const battles: JournalBattle[] = [];
    for (const f of top) {
      const { source, ...rest } = f;
      battles.push({ ...rest, token: await shareToken(tx, f.battleId, source.playerId) });
    }
    const changes: JournalRegionChange[] = facts
      .filter((f) => f.attackerWon && f.occupied)
      .map((f) => ({
        regionName: f.regionName,
        fromName: f.defenderName,
        toName: f.attackerName,
        ...(f.source.landmark ? { landmark: f.source.landmark } : {}),
      }));
    const { hero, flop } = dayHeroes(facts);
    const data: JournalData = {
      dayNumber:
        Math.floor((Date.parse(day) - Date.parse(cairoDayKey(season.starts_at.getTime()))) / DAY_MS) + 1,
      ...(await gatherPolitics(tx, season, firesAt)),
      battles,
      campaigns,
      battleTotal: facts.length,
      changes,
      ranking: await gatherRanking(tx, seasonId, firesAt),
      ...(walkovers.length ? { walkovers } : {}),
      ...(objectives.length ? { objectives } : {}),
      ...(castlePowers.length ? { castlePowers } : {}),
      ...(era ? { era } : {}),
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
    // An era opens at the same moment with a push of its own: one message is enough.
    for (const m of era ? [] : members)
      await enqueuePush(tx, m.player_id, {
        kind: 'journal',
        title: 'جرنال الممالك طلع',
        body: text,
        url: '/?journal=1',
      });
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

async function gatherPolitics(
  tx: Queryable,
  season: Parameters<typeof seasonDecree>[0],
  at: UtcMillis,
): Promise<Pick<JournalData, 'shielded' | 'pacts' | 'betrayals' | 'tomorrowDecree'>> {
  const shielded = await tx.query<{ name: string }>(
    'select name from kingdoms where season_id = $1 and shield_until > $2 order by name',
    [season.id, iso(at)],
  );
  const rows = await tx.query<{
    id: string;
    a: string;
    b: string;
    accepted: boolean;
    betrayed: boolean;
    proposer_betrayed: boolean;
  }>(
    `select t.id, a.name as a, b.name as b,
       coalesce(not t.acceptance_published and t.accepted_at <= $2, false) as accepted,
       coalesce(not t.betrayal_published and t.betrayed_at <= $2, false) as betrayed,
       t.betrayer_id = a.id as proposer_betrayed
     from treaties t join kingdoms a on a.id = t.proposer_id join kingdoms b on b.id = t.recipient_id
     where t.season_id = $1 and (not t.acceptance_published and t.accepted_at <= $2
       or not t.betrayal_published and t.betrayed_at <= $2)
     order by t.accepted_at, t.id`,
    [season.id, iso(at)],
  );
  if (rows.length)
    await tx.query(
      `update treaties set acceptance_published = acceptance_published or id = any($1::uuid[]),
        betrayal_published = betrayal_published or id = any($2::uuid[])
       where id = any($1::uuid[]) or id = any($2::uuid[])`,
      [rows.filter((p) => p.accepted).map((p) => p.id), rows.filter((p) => p.betrayed).map((p) => p.id)],
    );
  const { day, total } = seasonDecree(season, at);
  return {
    shielded: shielded.map((k) => k.name),
    pacts: rows.filter((p) => p.accepted).map(({ a, b }) => ({ a, b })),
    betrayals: rows
      .filter((p) => p.betrayed)
      .map(({ a, b, proposer_betrayed }) =>
        proposer_betrayed ? { attacker: a, victim: b } : { attacker: b, victim: a },
      ),
    ...(season.decrees_from && at >= season.decrees_from.getTime() && day < total
      ? { tomorrowDecree: decreeForDay(season.map_seed, day + 1) }
      : {}),
  };
}

export interface JournalEntryView extends JournalData {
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
  const rows = await db.query<{
    id: string;
    day: string;
    data: JournalData;
    published_at: Date;
    body: string;
  }>(
    `select c.id, c.day, c.data, c.published_at, c.body from chronicle_entries c
     join seasons s on s.id = c.season_id
     where c.season_id = $1 and (c.kind = $3 or (c.kind = $2 and c.published_at < s.ends_at))
     order by c.published_at desc limit $4`,
    [seasonId, JOURNAL_KIND, FINAL_JOURNAL_KIND, limit],
  );
  return rows.map((r) => ({
    ...r.data,
    id: r.id,
    day: r.day,
    dayNumber: r.data.dayNumber,
    publishedAt: r.published_at.getTime(),
    text: r.data.finalStandings ? r.body : formatGroupJournal(r.data, appUrl),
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
