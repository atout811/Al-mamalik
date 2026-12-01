import {
  BLACKSMITH,
  blacksmithPermille,
  CATCH_UP,
  CITADEL,
  citadelPointsAt,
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

/** At season creation: the two phase changes. (The citadel hour was deleted in v2-cleanup.) */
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
