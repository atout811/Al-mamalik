import {
  cairoDayKey,
  citadelPointsAt,
  phaseAt,
  POINTS,
  STARTING_REGIONS_BESIDES_CAPITAL,
  scoreChanges,
  currentAmount,
  formatGroupJournal,
  formatKingdomJournal,
  JOURNAL_WINDOW_MS,
  nextJournalAt,
  RESOURCE_IDS,
  unitTotal,
  type BattleLog,
  type JournalBattle,
  type JournalData,
  type JournalKingdom,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { seasonScores } from './scores.ts';
import { enqueuePush } from './push.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const DAY_MS = 24 * 3_600_000;
const KIND = 'daily_journal';

/** Schedules the journal at `at`; the unique key makes scheduling the same moment twice a no-op. */
export async function scheduleJournal(tx: Queryable, seasonId: string, at: UtcMillis): Promise<void> {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'daily_journal', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
    [seasonId, JSON.stringify({ seasonId }), iso(at), `daily_journal:${seasonId}:${iso(at)}`],
  );
}

/** Collects what happened in (`at` − 24 h, `at`] for the whole season. */
export async function collectJournalData(
  tx: Queryable,
  seasonId: string,
  at: UtcMillis,
): Promise<JournalData> {
  const from = iso(at - JOURNAL_WINDOW_MS);
  const to = iso(at);

  const [season] = await tx.query<{ starts_at: Date; ends_at: Date; start_players: number | null }>(
    "select starts_at, ends_at, (config->>'startPlayers')::int as start_players from seasons where id = $1",
    [seasonId],
  );
  if (!season) throw new Error(`season ${seasonId} not found`);
  const dayNumber = Math.max(1, Math.floor((at - season.starts_at.getTime()) / DAY_MS) + 1);

  const battleRows = await tx.query<{
    attacker_id: string;
    defender_id: string | null;
    attacker_name: string;
    defender_name: string | null;
    region_name: string;
    result: string;
    captured: boolean;
    outcome: JournalBattle['outcome'];
    log: BattleLog;
  }>(
    `select b.attacker_kingdom_id as attacker_id, b.defender_kingdom_id as defender_id,
            a.name as attacker_name, d.name as defender_name, r.name as region_name,
            b.result, b.captured, b.outcome, b.log
     from battles b
     join kingdoms a on a.id = b.attacker_kingdom_id
     left join kingdoms d on d.id = b.defender_kingdom_id
     join regions r on r.id = b.region_id
     where b.status = 'done' and b.season_id = $1 and b.fought_at > $2 and b.fought_at <= $3
     order by b.fought_at, b.id`,
    [seasonId, from, to],
  );
  const battles: JournalBattle[] = battleRows.map((b) => ({
    regionName: b.region_name,
    attackerName: b.attacker_name,
    defenderName: b.defender_name,
    attackerWon: b.result === 'attacker_won',
    captured: b.captured,
    outcome: b.outcome ?? null,
    casualties:
      unitTotal(cleanUnits(b.log.attackerBefore)) -
      unitTotal(cleanUnits(b.log.attackerAfter)) +
      (unitTotal(cleanUnits(b.log.defenderBefore)) - unitTotal(cleanUnits(b.log.defenderAfter))),
  }));

  const kingdomRows = await tx.query<KingdomRow>(
    `select k.*, s.name as season_name, s.status as season_status, s.starts_at, s.ends_at
     from kingdoms k join seasons s on s.id = k.season_id where k.season_id = $1 order by k.created_at, k.id`,
    [seasonId],
  );

  const pactRows = await tx.query<{
    a_id: string;
    b_id: string;
    a_name: string;
    b_name: string;
    ends_at: Date;
  }>(
    `select t.proposer_id as a_id, t.recipient_id as b_id, a.name as a_name, b.name as b_name, t.ends_at
     from treaties t join kingdoms a on a.id = t.proposer_id join kingdoms b on b.id = t.recipient_id
     where t.season_id = $1 and t.status = 'active' and t.ends_at > $2 and t.ends_at <= $3
     order by t.ends_at, t.id`,
    [seasonId, to, iso(at + DAY_MS)],
  );
  const pacts = pactRows.map((p) => ({
    aId: p.a_id,
    bId: p.b_id,
    aName: p.a_name,
    bName: p.b_name,
    endsAt: p.ends_at.getTime(),
    today: cairoDayKey(p.ends_at.getTime()) === cairoDayKey(at),
  }));
  const kingdoms: JournalKingdom[] = [];
  for (const row of kingdomRows) {
    const [regions] = await tx.query<{ n: number }>(
      'select count(*)::int as n from regions where owner_kingdom_id = $1',
      [row.id],
    );
    const built = await tx.query<{ building_type: string; target_level: number }>(
      `select building_type, target_level from build_queue
       where kingdom_id = $1 and status = 'done' and completes_at > $2 and completes_at <= $3
       order by completes_at, id`,
      [row.id, from, to],
    );
    const trained = await tx.query<{ unit_type: string; count: number }>(
      `select unit_type, sum(count)::int as count from training_queue
       where kingdom_id = $1 and status = 'done' and completes_at > $2 and completes_at <= $3
       group by unit_type order by unit_type`,
      [row.id, from, to],
    );
    const incoming = await tx.query<{ from_name: string; arrives_at: Date }>(
      `select fk.name as from_name, a.arrives_at
       from armies a
       join regions r on r.id = a.target_region_id
       join kingdoms fk on fk.id = a.kingdom_id
       where a.status = 'marching' and not a.is_returning and r.owner_kingdom_id = $1 and a.kingdom_id <> $1 and a.arrives_at > $2
       order by a.arrives_at`,
      [row.id, to],
    );

    const state = resourcesFromRow(row);
    const resources: Record<string, number> = {};
    for (const r of RESOURCE_IDS) resources[r] = currentAmount(state[r], at);

    kingdoms.push({
      id: row.id,
      name: row.name,
      regions: regions?.n ?? 0,
      resources,
      built: built.map((b) => ({ type: b.building_type, level: b.target_level })),
      trained: trained.map((t) => ({ unit: t.unit_type, count: t.count })),
      incoming: incoming.map((i) => ({ fromName: i.from_name, arrivesAt: i.arrives_at.getTime() })),
      pactsEnding: pacts
        .filter((p) => p.aId === row.id || p.bId === row.id)
        .map(({ aName, bName, endsAt, today }) => ({ aName, bName, endsAt, today })),
      battlesWon: battleRows.filter(
        (b) =>
          (b.attacker_id === row.id && b.result === 'attacker_won') ||
          (b.defender_id === row.id && b.result === 'defender_won'),
      ).length,
      battlesLost: battleRows.filter(
        (b) =>
          (b.attacker_id === row.id && b.result === 'defender_won') ||
          (b.defender_id === row.id && b.result === 'attacker_won'),
      ).length,
    });
  }
  const ranking = await seasonScores(tx, seasonId, at);
  const [previous] = await tx.query<{ data: JournalData }>(
    'select data from chronicle_entries where season_id = $1 and kind = $2 and published_at < $3 order by published_at desc limit 1',
    [seasonId, KIND, to],
  );
  const pointsChanges = Object.fromEntries(
    ranking.map((entry) => {
      const baseline = previous?.data.ranking?.find((r) => r.kingdomId === entry.kingdomId)?.breakdown;
      const wins = kingdoms.find((k) => k.id === entry.kingdomId)?.battlesWon ?? 0;
      const start =
        previous && !previous.data.ranking
          ? { ...entry.breakdown, battles: entry.breakdown.battles - wins * POINTS.battleWon }
          : {
              capital: POINTS.independentCapital,
              vassals: 0,
              ordinary: STARTING_REGIONS_BESIDES_CAPITAL * POINTS.ordinaryRegion,
              rare: 0,
              battles: 0,
              citadel: 0,
            };
      return [entry.kingdomId, scoreChanges(entry.breakdown, baseline ?? start)];
    }),
  );
  const politics = await tx.query<{ body: string }>(
    `select body from politics_journal_lines where season_id = $1 and happened_at >= $2 and happened_at < $3
     order by happened_at, id`,
    [seasonId, from, to],
  );
  const settled = await tx.query<{ kingdom: string; region: string }>(
    `select k.name as kingdom, r.name as region from settlements s
     join kingdoms k on k.id = s.kingdom_id join regions r on r.id = s.region_id
     where s.season_id = $1 and s.status = 'done' and s.done_at >= $2 and s.done_at < $3
     order by s.done_at, s.id`,
    [seasonId, from, to],
  );
  const phase = phaseAt(season.starts_at.getTime(), season.ends_at.getTime(), at);
  const [citadel] = await tx.query<{ owner_name: string | null }>(
    `select k.name as owner_name from regions r left join kingdoms k on k.id = r.owner_kingdom_id
     where r.season_id = $1 and r.terrain = 'great_citadel'`,
    [seasonId],
  );
  return {
    dayNumber,
    playerCount: season.start_players ?? kingdoms.length,
    battles,
    kingdoms,
    ranking,
    lateGame: {
      phaseIndex: phase.index,
      phaseNameAr: phase.nameAr,
      citadelOpen: phase.citadelOpen,
      citadelOwnerName: citadel?.owner_name ?? null,
      citadelPointsPerHour: citadelPointsAt(season.starts_at.getTime(), season.ends_at.getTime(), at + 1),
    },
    pointsChanges,
    politics: politics.map((line) => line.body),
    settlements: settled.map(({ kingdom, region }) => `${kingdom} استوطن ${region}`),
    pactsEnding: pacts.map(({ aName, bName, endsAt, today }) => ({ aName, bName, endsAt, today })),
  };
}

/**
 * Event handler for `daily_journal`. Idempotent: the entry is unique per season and Cairo day, so a retry
 * inserts nothing and sends no second push. It always schedules the next 09:00 (also a no-op when repeated),
 * until the season's end.
 */
export async function dailyJournal(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = String(payload['seasonId']);
  const [season] = await tx.query<{ status: string; ends_at: Date }>(
    'select status, ends_at from seasons where id = $1',
    [seasonId],
  );
  if (!season) return;

  const data = await collectJournalData(tx, seasonId, firesAt);
  const inserted = await tx.query<{ id: string }>(
    `insert into chronicle_entries (season_id, kind, day, body, data, published_at)
     values ($1, $2, $3, $4, $5::jsonb, $6) on conflict (season_id, kind, day) do nothing returning id`,
    [seasonId, KIND, cairoDayKey(firesAt), formatGroupJournal(data), JSON.stringify(data), iso(firesAt)],
  );

  if (inserted.length > 0) {
    const players = await tx.query<{ player_id: string }>(
      'select player_id from kingdoms where season_id = $1',
      [seasonId],
    );
    for (const p of players) {
      await enqueuePush(tx, p.player_id, {
        title: 'جرنال الممالك',
        body: `جرنال اليوم ${data.dayNumber} طلع. شوف إمبارح حصل إيه.`,
        url: '/',
      });
    }
  }

  const next = nextJournalAt(firesAt);
  if (season.status !== 'ended' && next < season.ends_at.getTime()) await scheduleJournal(tx, seasonId, next);
}

export interface JournalView {
  id: string;
  day: string;
  dayNumber: number;
  publishedAt: number;
  /** Ready to paste into WhatsApp. */
  groupText: string;
  /** This player's own summary; null if they had no kingdom yet when it was written. */
  myText: string | null;
}

/** The latest journals of a season for a member of it (others get 404). Private data is cut down to the viewer's own. */
export async function listJournals(
  db: Queryable,
  userId: string,
  seasonId: string,
  limit = 7,
): Promise<JournalView[]> {
  const [member] = await db.query<{ id: string }>(
    'select id from kingdoms where season_id = $1 and player_id = $2',
    [seasonId, userId],
  );
  if (!member) throw new ApiError(404, 'not_found');

  const rows = await db.query<{
    id: string;
    day: string;
    body: string;
    data: JournalData;
    published_at: Date;
  }>(
    `select id, day, body, data, published_at from chronicle_entries
     where season_id = $1 and kind = $2 order by published_at desc limit $3`,
    [seasonId, KIND, limit],
  );
  return rows.map((r) => {
    const mine = r.data.kingdoms.find((k) => k.id === member.id);
    return {
      id: r.id,
      day: r.day,
      dayNumber: r.data.dayNumber,
      publishedAt: r.published_at.getTime(),
      groupText: r.data.ranking ? r.body : formatGroupJournal(r.data),
      myText: mine ? formatKingdomJournal(r.data, mine) : null,
    };
  });
}
