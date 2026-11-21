import {
  BLACKSMITH,
  blacksmithPermille,
  CATCH_UP,
  CITADEL,
  citadelPointsAt,
  firstCitadelTick,
  nextCitadelTick,
  phaseAt,
  phaseStarts,
  SEASON_PHASES,
  type LateGameView,
  type ScoreRow,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { enqueuePush } from './push.ts';
import { seasonScores } from './scores.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/** The hourly citadel event. The unique key makes scheduling the same hour twice a no-op. */
async function scheduleCitadelTick(tx: Queryable, seasonId: string, at: UtcMillis): Promise<void> {
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'citadel_tick', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
    [seasonId, JSON.stringify({ seasonId }), iso(at), `citadel_tick:${seasonId}:${iso(at)}`],
  );
}

/** At season creation: the two phase changes and the first citadel hour. */
export async function scheduleLateGame(
  tx: Queryable,
  seasonId: string,
  startsAt: UtcMillis,
  endsAt: UtcMillis,
): Promise<void> {
  const starts = phaseStarts(startsAt, endsAt);
  for (const index of [2, 3]) {
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'season_phase', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
      [
        seasonId,
        JSON.stringify({ seasonId, index }),
        iso(starts[index - 1] as number),
        `season_phase:${seasonId}:${index}`,
      ],
    );
  }
  await scheduleCitadelTick(tx, seasonId, firstCitadelTick(startsAt, endsAt));
}

interface SeasonTimes {
  status: string;
  startsAt: UtcMillis;
  endsAt: UtcMillis;
}

async function seasonTimes(tx: Queryable, seasonId: string): Promise<SeasonTimes | null> {
  const [s] = await tx.query<{ status: string; starts_at: Date; ends_at: Date }>(
    'select status, starts_at, ends_at from seasons where id = $1',
    [seasonId],
  );
  return s ? { status: s.status, startsAt: s.starts_at.getTime(), endsAt: s.ends_at.getTime() } : null;
}

/**
 * Event `citadel_tick`: pays the hour to whoever holds the Great Citadel when it fires (1 point, 2 in the
 * last 3 days), then books the next hour until the season ends. Idempotent: the hour is the primary key.
 */
export async function citadelTick(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = String(payload['seasonId']);
  const season = await seasonTimes(tx, seasonId);
  if (!season || season.status === 'ended') return;
  const points = citadelPointsAt(season.startsAt, season.endsAt, firesAt);
  if (points > 0) {
    const [citadel] = await tx.query<{ owner: string | null }>(
      `select owner_kingdom_id as owner from regions where season_id = $1 and terrain = 'great_citadel'`,
      [seasonId],
    );
    if (citadel?.owner)
      await tx.query(
        `insert into citadel_hours (season_id, hour_at, kingdom_id, points) values ($1, $2, $3, $4)
         on conflict (season_id, hour_at) do nothing`,
        [seasonId, iso(firesAt), citadel.owner, points],
      );
  }
  const next = nextCitadelTick(firesAt);
  if (next <= season.endsAt) await scheduleCitadelTick(tx, seasonId, next);
}

/** Journal line + push to everyone when a phase opens. Idempotent through the unique event key. */
export async function seasonPhase(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = String(payload['seasonId']);
  const index = Number(payload['index']);
  const def = SEASON_PHASES[index - 1];
  if (!def) return;
  const body = `🏰 بدأت مرحلة ${def.nameAr} (${index} من ${SEASON_PHASES.length}): ${def.opensAr}`;
  const [seen] = await tx.query('select 1 from politics_journal_lines where season_id = $1 and body = $2', [
    seasonId,
    body,
  ]);
  if (seen) return;
  await tx.query('insert into politics_journal_lines (season_id, happened_at, body) values ($1, $2, $3)', [
    seasonId,
    iso(firesAt),
    body,
  ]);
  const players = await tx.query<{ player_id: string }>(
    'select player_id from kingdoms where season_id = $1',
    [seasonId],
  );
  for (const p of players)
    await enqueuePush(tx, p.player_id, { title: `مرحلة ${def.nameAr}`, body: def.opensAr, url: '/' });
}

/** A journal line when the Great Citadel changes hands. */
export async function citadelFell(
  tx: Queryable,
  seasonId: string,
  attackerName: string,
  defenderName: string | null,
  at: UtcMillis,
): Promise<void> {
  await tx.query('insert into politics_journal_lines (season_id, happened_at, body) values ($1, $2, $3)', [
    seasonId,
    iso(at),
    `👑 مملكة ${attackerName} اخدت القلعة الكبرى${defenderName ? ` من مملكة ${defenderName}` : ''}، ومن دلوقتي النقط بتتحسب ليها كل ساعة.`,
  ]);
}

/** Bonuses a kingdom has right now. */
export interface KingdomBonuses {
  catchUp: boolean;
  leader: boolean;
  buildTimeFactor: number;
  trainCostFactor: number;
}

export function bonusesOf(row: Pick<ScoreRow, 'catchUp' | 'leader'> | undefined): KingdomBonuses {
  return {
    catchUp: !!row?.catchUp,
    leader: !!row?.leader,
    buildTimeFactor: row?.catchUp ? CATCH_UP.buildTimeFactor : 1,
    trainCostFactor: row?.catchUp ? CATCH_UP.trainCostFactor : 1,
  };
}

export async function kingdomBonuses(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  at: UtcMillis,
): Promise<KingdomBonuses> {
  const scores = await seasonScores(tx, seasonId, at);
  return bonusesOf(scores.find((s) => s.kingdomId === kingdomId));
}

/** True when `kingdomId` is the #1 kingdom right now (a win against it earns the bounty). */
export async function isLeader(
  tx: Queryable,
  seasonId: string,
  kingdomId: string | null,
  at: UtcMillis,
): Promise<boolean> {
  if (!kingdomId) return false;
  return (await seasonScores(tx, seasonId, at)).some((s) => s.kingdomId === kingdomId && s.leader);
}

/** Strength of a kingdom's troops in permille, from its blacksmith. */
export async function strengthOf(tx: Queryable, kingdomId: string | null): Promise<number> {
  if (!kingdomId) return 1000;
  const [row] = await tx.query<{ level: number }>(
    `select coalesce(max(level), 0)::int as level from buildings where kingdom_id = $1 and type = 'blacksmith'`,
    [kingdomId],
  );
  return blacksmithPermille(row?.level ?? 0);
}

export function lateGameView(
  startsAt: UtcMillis,
  endsAt: UtcMillis,
  now: UtcMillis,
  citadel: {
    regionId: string;
    ownerKingdomId: string | null;
    ownerName: string | null;
    troops: number;
  } | null,
  leaderBounty: number,
): LateGameView {
  const phase = phaseAt(startsAt, endsAt, now);
  return {
    phase,
    citadel: citadel
      ? {
          ...citadel,
          open: phase.citadelOpen,
          opensAt: phaseStarts(startsAt, endsAt)[1] as number,
          pointsPerHour: citadelPointsAt(startsAt, endsAt, now + 1),
        }
      : null,
    catchUp: { buildTimeFactor: CATCH_UP.buildTimeFactor, trainCostFactor: CATCH_UP.trainCostFactor },
    leaderBountyMultiplier: leaderBounty,
    blacksmith: { strengthPermillePerLevel: BLACKSMITH.strengthPermillePerLevel },
    citadelRules: {
      garrisonDecayPerDay: CITADEL.garrisonDecayPerDay,
      garrisonFloorShare: CITADEL.garrisonFloorShare,
    },
  };
}
