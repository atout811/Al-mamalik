/**
 * Combat V6 objective scoring (owner decision 2026-12-19). Every awarded objective is a row in `score_events`
 * (unique per player, slot and game day), so points are auditable and a retried event or battle never pays twice.
 * The live score = land (10 x sqrt) + independent capital + this ledger (see `rankingV6`).
 */
import {
  landmarkPay,
  SCORE_V6,
  daySpeed,
  nextScoreReadAt,
  objectivePoints,
  objectiveSlot,
  leaderOfV6,
  runawayLeader,
  rankScoresV6,
  landPointsV6,
  todayObjectivesV6,
  treatyKeepPoints,
  type ScoreV6View,
  sameScoreDay,
  scoreDay,
  seasonSettingsFrom,
  type ObjectiveKind,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { seasonEraPlan } from './eras.ts';
import { readLandmarks, seasonUsesLandmarks } from './landmarks.ts';

export const DAILY_SCORE_EVENT = 'daily_score';
const iso = (t: UtcMillis) => new Date(t).toISOString();

export async function scoreClock(q: Queryable, seasonId: string) {
  const [s] = await q.query<{
    starts_at: Date | null;
    ends_at: Date | null;
    config: unknown;
    status: string;
  }>('select starts_at, ends_at, config, status from seasons where id = $1', [seasonId]);
  if (!s?.starts_at) return null;
  return {
    speed: daySpeed(seasonSettingsFrom(s.config)),
    startsAt: s.starts_at.getTime(),
    endsAt: s.ends_at?.getTime() ?? null,
    active: s.status === 'active',
  };
}

/** Pays one objective unless this player already has that slot today. True when it was paid. */
export async function awardObjective(
  q: Queryable,
  a: {
    seasonId: string;
    kingdomId: string;
    kind: ObjectiveKind;
    at: UtcMillis;
    ref?: string | null;
    vsLeader?: boolean;
    /** Instead of the objective's own points (landmarks). */
    points?: number;
    /** Instead of the objective's own daily slot (the first era's lands). */
    slot?: string;
  },
): Promise<boolean> {
  const clock = await scoreClock(q, a.seasonId);
  if (!clock) return false;
  const day = scoreDay(clock.speed, clock.startsAt, a.at);
  const rows = await q.query<{ id: string }>(
    `insert into score_events (season_id, player_id, kingdom_id, kind, slot, cairo_day, points, ref, awarded_at)
     select k.season_id, k.player_id, k.id, $3, $4, $5, $6, $7, $8 from kingdoms k
     where k.id = $2 and k.season_id = $1
     on conflict (season_id, player_id, slot, cairo_day) do nothing returning id`,
    [
      a.seasonId,
      a.kingdomId,
      a.kind,
      a.slot ?? objectiveSlot(a.kind),
      day.key,
      a.points ?? objectivePoints(a.kind, a.vsLeader ?? false),
      a.ref ?? null,
      iso(a.at),
    ],
  );
  return rows.length > 0;
}

/** Ledger points per kingdom awarded up to `to`. */
export async function ledgerTotals(
  q: Queryable,
  seasonId: string,
  to: UtcMillis,
): Promise<Map<string, number>> {
  const rows = await q.query<{ kingdom_id: string; total: number }>(
    `select kingdom_id, sum(points)::int as total from score_events
     where season_id = $1 and awarded_at <= $2 group by kingdom_id`,
    [seasonId, iso(to)],
  );
  return new Map(rows.map((r) => [r.kingdom_id, r.total]));
}

/** The V6 standing right now (regions as owned now): used for the rank checks at battle time. */
export async function rankingV6(q: Queryable, seasonId: string, at: UtcMillis) {
  const rows = await q.query<{ id: string; name: string; regions: number; rich: number }>(
    `select k.id, k.name,
       (select count(*)::int from regions r where r.owner_kingdom_id = k.id) as regions,
       (select count(*)::int from regions r where r.owner_kingdom_id = k.id and r.richness = 'rich'
          and r.start_slot is null) as rich
     from kingdoms k where k.season_id = $1`,
    [seasonId],
  );
  const ledger = await ledgerTotals(q, seasonId, at);
  return rankScoresV6(
    rows.map((r) => ({
      kingdomId: r.id,
      name: r.name,
      regions: r.regions,
      richRegions: r.rich,
      battlesWon: 0,
      ledgerPoints: ledger.get(r.id) ?? 0,
    })),
  );
}

/**
 * Objectives a finished battle between two players can pay. `ranks` is the standing taken BEFORE the battle's
 * effects (so an occupation cannot change who counted as "above").
 */
export async function awardBattleObjectives(
  q: Queryable,
  b: {
    seasonId: string;
    battleId: string | null;
    attackerId: string;
    defenderId: string | null;
    attackerWon: boolean;
    at: UtcMillis;
    ranks: Awaited<ReturnType<typeof rankingV6>>;
  },
): Promise<void> {
  if (!b.defenderId) return; // bandit land: no objective
  const ref = b.battleId;
  if (b.attackerWon) {
    const att = b.ranks.find((r) => r.kingdomId === b.attackerId);
    const def = b.ranks.find((r) => r.kingdomId === b.defenderId);
    if (att && def && def.rank < att.rank) {
      const vsLeader = leaderOfV6(b.ranks)?.kingdomId === b.defenderId;
      await awardObjective(q, {
        seasonId: b.seasonId,
        kingdomId: b.attackerId,
        kind: 'ranked_win',
        at: b.at,
        ref,
        vsLeader,
      });
    }
    if (await isBetrayalWin(q, b.seasonId, b.attackerId, b.defenderId, b.at, b.battleId))
      await awardObjective(q, {
        seasonId: b.seasonId,
        kingdomId: b.attackerId,
        kind: 'betrayal_win',
        at: b.at,
        ref,
      });
  } else {
    await awardObjective(q, { seasonId: b.seasonId, kingdomId: b.defenderId, kind: 'repel', at: b.at, ref });
  }
}

/**
 * A betrayal wins when the betrayer's first battle against the ex-partner after breaking the pact is a victory
 * (same definition as the season-end "Fox" check in seasonEnd.ts). Needs a treaty marked `betrayed` by the attacker.
 */
async function isBetrayalWin(
  q: Queryable,
  seasonId: string,
  attackerId: string,
  defenderId: string,
  at: UtcMillis,
  battleId: string | null,
): Promise<boolean> {
  const [t] = await q.query<{ betrayed_at: Date }>(
    `select betrayed_at from treaties
     where season_id = $1 and status = 'betrayed' and betrayer_id = $2
       and (proposer_id = $3 or recipient_id = $3) and betrayed_at <= $4
     order by betrayed_at desc limit 1`,
    [seasonId, attackerId, defenderId, iso(at)],
  );
  if (!t) return false;
  const [earlier] = await q.query(
    `select 1 from battles where season_id = $1 and kind = 'march' and fought_at >= $2
       and id is distinct from $5 and defender_kingdom_id is not null
       and ((attacker_kingdom_id = $3 and defender_kingdom_id = $4) or (attacker_kingdom_id = $4 and defender_kingdom_id = $3))
     limit 1`,
    [seasonId, iso(t.betrayed_at.getTime()), attackerId, defenderId, battleId],
  );
  return !earlier;
}

/** Schedules the next reading (idempotent key per season, phase and game day). */
export async function scheduleScoreRead(
  q: Queryable,
  seasonId: string,
  phase: 'hold' | 'treaty',
  after: UtcMillis,
): Promise<void> {
  const clock = await scoreClock(q, seasonId);
  if (!clock || !clock.active) return;
  const next = nextScoreReadAt(phase, clock.speed, clock.startsAt, after);
  if (clock.endsAt !== null && next.at >= clock.endsAt) return;
  await q.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
    [
      seasonId,
      DAILY_SCORE_EVENT,
      JSON.stringify({ seasonId, phase }),
      iso(next.at),
      `${DAILY_SCORE_EVENT}:${seasonId}:${phase}:${next.day.key}`,
    ],
  );
}

/** Both daily readings of a V6 season, started at the season start. */
export async function startScoreReads(q: Queryable, seasonId: string, now: UtcMillis): Promise<void> {
  await scheduleScoreRead(q, seasonId, 'hold', now);
  await scheduleScoreRead(q, seasonId, 'treaty', now);
}

/** Pays the landmark reading at `at`; `nextAt` null = the season's last one. No-op without landmarks. */
export async function awardLandmarks(
  q: Queryable,
  seasonId: string,
  at: UtcMillis,
  nextAt: UtcMillis | null,
): Promise<void> {
  const awards = await readLandmarks(q, seasonId, at, nextAt);
  if (!awards.length) return;
  // A season ending later the same game day pays that day once, at its end (the double reading).
  const clock = await scoreClock(q, seasonId);
  if (nextAt !== null && clock?.endsAt && sameScoreDay(clock.speed, clock.startsAt, at, clock.endsAt)) return;
  // The standing before tonight's points: they cannot change who counts as the leader.
  const leader = runawayLeader(await rankingV6(q, seasonId, at))?.kingdomId;
  for (const a of awards)
    await awardObjective(q, {
      seasonId,
      kingdomId: a.kingdomId,
      kind: 'key_hold',
      at,
      ref: a.regionId,
      points: landmarkPay(a.points, a.kingdomId === leader),
    });
}

/** Worker handler for `daily_score`: the 22:00 key-site hold and the end-of-day pact check. Idempotent. */
export async function completeScoreRead(
  q: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = typeof payload.seasonId === 'string' ? payload.seasonId : null;
  const phase = payload.phase === 'treaty' ? 'treaty' : payload.phase === 'hold' ? 'hold' : null;
  if (!seasonId || !phase) throw new Error('daily_score: bad payload');
  const clock = await scoreClock(q, seasonId);
  if (!clock || !clock.active || (clock.endsAt !== null && firesAt >= clock.endsAt)) return;

  if (phase === 'hold' && (await seasonUsesLandmarks(q, seasonId))) {
    const next = nextScoreReadAt('hold', clock.speed, clock.startsAt, firesAt).at;
    await awardLandmarks(q, seasonId, firesAt, Math.min(next, clock.endsAt ?? next));
  } else if (phase === 'hold') {
    const holders = await q.query<{ owner: string; region_id: string }>(
      `select distinct on (r.owner_kingdom_id) r.owner_kingdom_id as owner, r.id as region_id
       from regions r
       where r.season_id = $1 and r.owner_kingdom_id is not null
         and (r.terrain = 'great_citadel'
           or (not (coalesce(r.core_of_kingdom_id = r.owner_kingdom_id, false)
                    or exists (select 1 from kingdoms c where c.capital_region_id = r.id))
               and exists (select 1 from region_sites s where s.region_id = r.id and s.stars >= 3)))
       order by r.owner_kingdom_id, r.id`,
      [seasonId],
    );
    for (const h of holders)
      await awardObjective(q, {
        seasonId,
        kingdomId: h.owner,
        kind: 'key_hold',
        at: firesAt,
        ref: h.region_id,
      });
  } else {
    const minMs = (SCORE_V6.treatyMinActiveHours * 3_600_000) / clock.speed;
    const plan = await seasonEraPlan(q, seasonId);
    const pacts = await q.query<{ id: string; kind: string; proposer_id: string; recipient_id: string }>(
      `select id, kind, proposer_id, recipient_id from treaties
       where season_id = $1 and status = 'active' and accepted_at <= $2 and (ends_at is null or ends_at >= $3)
       order by kind = 'nonAggression', id`, // one slot a day: the pact that pays most goes first
      [seasonId, iso(firesAt - minMs), iso(firesAt)],
    );
    for (const p of pacts)
      for (const k of [p.proposer_id, p.recipient_id])
        await awardObjective(q, {
          seasonId,
          kingdomId: k,
          kind: 'treaty_keep',
          at: firesAt,
          ref: p.id,
          points: treatyKeepPoints(p.kind, plan, firesAt),
        });
  }
  await scheduleScoreRead(q, seasonId, phase, firesAt);
}

/** The V6 score as the client shows it: breakdown, today's four objective slots and the leaderboard. */
export async function scoreViewV6(
  q: Queryable,
  seasonId: string,
  kingdomId: string,
  ranking: readonly { kingdomId: string; name: string; regions: number; points: number; rank: number }[],
  now: UtcMillis,
): Promise<ScoreV6View | null> {
  const me = ranking.find((r) => r.kingdomId === kingdomId);
  const clock = await scoreClock(q, seasonId);
  if (!me || !clock) return null;
  const day = scoreDay(clock.speed, clock.startsAt, now);
  const rows = await q.query<{ slot: string; points: number }>(
    'select slot, points from score_events where season_id = $1 and kingdom_id = $2 and cairo_day = $3',
    [seasonId, kingdomId, day.key],
  );
  const land = landPointsV6(me.regions);
  const ledger = me.points - land - SCORE_V6.independentCapital;
  return {
    points: me.points,
    regions: me.regions,
    land,
    capital: SCORE_V6.independentCapital,
    ledger,
    today: todayObjectivesV6(rows),
    board: ranking.map((r) => ({
      rank: r.rank,
      name: r.name,
      points: r.points,
      mine: r.kingdomId === kingdomId,
    })),
  };
}
