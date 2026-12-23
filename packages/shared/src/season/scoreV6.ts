import { ERA_RULES } from '../config/eras.ts';
import { LEADER_BOUNTY } from '../config/lateGame.ts';
import { SCORE_V6 } from '../config/points.ts';
import { GAME_TIME_ZONE } from '../config/season.ts';
import type { EraPlan } from './eras.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addLocalDays, fromLocal, toLocal } from '../time/zoned.ts';

/** Combat V6 season score: land (10 x sqrt) + independent capital + the daily objective ledger. */
export const OBJECTIVE_KINDS = [
  'ranked_win',
  'key_hold',
  'repel',
  'treaty_keep',
  'betrayal_win',
  'land_race',
] as const;
export type ObjectiveKind = (typeof OBJECTIVE_KINDS)[number];

/** Treaty keep and betrayal win share one slot, so a player never gets both on the same day. */
export const objectiveSlot = (kind: ObjectiveKind): string =>
  kind === 'treaty_keep' || kind === 'betrayal_win' ? 'treaty' : kind;

const BASE: Readonly<Record<ObjectiveKind, number>> = {
  ranked_win: SCORE_V6.objectives.rankedWin,
  key_hold: SCORE_V6.objectives.keyHold,
  repel: SCORE_V6.objectives.repel,
  treaty_keep: SCORE_V6.objectives.treatyKeep,
  betrayal_win: SCORE_V6.objectives.betrayalWin,
  land_race: ERA_RULES.landRace.points,
};

/** Points an objective is worth. Only a win over the #1 kingdom ("ranked_win") gets the leader x1.5. */
export function objectivePoints(kind: ObjectiveKind, vsLeader = false): number {
  const base = BASE[kind];
  return kind === 'ranked_win' && vsLeader ? Math.round(base * LEADER_BOUNTY.multiplier) : base;
}

/** A pact kept through the day: a defensive or full alliance pays more during the pact era. */
export const treatyKeepPoints = (kind: string, plan: EraPlan | null, at: UtcMillis): number =>
  plan && at >= plan.warAt && at < plan.castleAt && kind !== 'nonAggression'
    ? ERA_RULES.allianceKeepPoints
    : BASE.treaty_keep;

/** Land points: 10 x sqrt(regions held), rounded to a whole number. */
export const landPointsV6 = (regions: number): number =>
  Math.round(SCORE_V6.landFactor * Math.sqrt(Math.max(0, regions)));

/** Land + independent capital + ledger points. */
export const scorePointsV6 = (regions: number, ledgerPoints: number): number =>
  landPointsV6(regions) + SCORE_V6.independentCapital + ledgerPoints;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ScoreDay {
  /** Unique key of the game day: the Cairo date, or `gN` in a paced season (N = game day since the start). */
  readonly key: string;
  readonly startMs: UtcMillis;
  readonly endMs: UtcMillis;
}

/** The game day containing `t`. Speed 1 uses Cairo calendar days; a paced season uses days of 24h/speed from its start. */
export function scoreDay(speed: number, startsAt: UtcMillis, t: UtcMillis): ScoreDay {
  if (speed > 1) {
    const len = DAY_MS / speed;
    const k = Math.floor((t - startsAt) / len);
    return { key: `g${k}`, startMs: startsAt + k * len, endMs: startsAt + (k + 1) * len };
  }
  const l = toLocal(t, GAME_TIME_ZONE);
  const startMs = fromLocal({ ...l, hour: 0, minute: 0 }, GAME_TIME_ZONE);
  const next = addLocalDays(l, 1);
  const endMs = fromLocal({ ...next, hour: 0, minute: 0 }, GAME_TIME_ZONE);
  return {
    key: `${l.year}-${String(l.month).padStart(2, '0')}-${String(l.day).padStart(2, '0')}`,
    startMs,
    endMs,
  };
}

export const sameScoreDay = (speed: number, startsAt: UtcMillis, a: UtcMillis, b: UtcMillis): boolean =>
  scoreDay(speed, startsAt, a).key === scoreDay(speed, startsAt, b).key;

/** When the key-site hold is read: 22:00 Cairo (22/24 of a paced day). */
export function holdReadAt(day: ScoreDay): UtcMillis {
  return day.startMs + Math.round(((day.endMs - day.startMs) * SCORE_V6.holdHour) / 24);
}

/** When "kept a treaty through the day" is read: one minute (1/1440 of a day) before midnight. */
export function treatyReadAt(day: ScoreDay): UtcMillis {
  return day.endMs - Math.max(1000, Math.round((day.endMs - day.startMs) / 1440));
}

/** The first reading of `phase` strictly after `after`. */
export function nextScoreReadAt(
  phase: 'hold' | 'treaty',
  speed: number,
  startsAt: UtcMillis,
  after: UtcMillis,
): { at: UtcMillis; day: ScoreDay } {
  const read = phase === 'hold' ? holdReadAt : treatyReadAt;
  let day = scoreDay(speed, startsAt, after);
  if (read(day) <= after) day = scoreDay(speed, startsAt, day.endMs);
  return { at: read(day), day };
}

/**
 * Key mid-map sites for the 22:00 hold: the Great Citadel, and any other region with a 3-star resource site
 * (the "prize" nodes) that is not someone's protected core.
 */
export const isKeySite = (r: { terrain: string; maxStars: number; isCore: boolean }): boolean =>
  r.terrain === 'great_citadel' || (r.maxStars >= 3 && !r.isCore);

export interface ScoreRowV6Input {
  readonly kingdomId: string;
  readonly name: string;
  readonly regions: number;
  readonly richRegions: number;
  readonly battlesWon: number;
  readonly ledgerPoints: number;
}

/** Ranks V6 rows: points, then wins, then name. Equal points share a rank. */
export function rankScoresV6(rows: readonly ScoreRowV6Input[]) {
  const scored = rows.map(({ ledgerPoints, ...r }) => ({
    ...r,
    points: scorePointsV6(r.regions, ledgerPoints),
  }));
  scored.sort(
    (a, b) => b.points - a.points || b.battlesWon - a.battlesWon || a.name.localeCompare(b.name, 'ar'),
  );
  let rank = 0;
  let prevPoints = -1;
  return scored.map((r, i) => {
    if (r.points !== prevPoints) rank = i + 1;
    prevPoints = r.points;
    return { ...r, rank };
  });
}

/** The #1 kingdom is "the leader" only if someone is below it (day one, everyone level, has none). */
export const leaderOfV6 = <T extends { rank: number }>(rows: readonly T[]): T | null =>
  rows.some((o) => o.rank > 1) ? (rows.find((o) => o.rank === 1) ?? null) : null;

/** The kingdom alone in first place; null while first place is shared. */
export const soleLeaderV6 = <T extends { rank: number }>(rows: readonly T[]): T | null => {
  const first = rows.filter((r) => r.rank === 1);
  return first.length === 1 && rows.length > 1 ? (first[0] ?? null) : null;
};

/** The four daily objective slots, in display order. `treaty` is shared by a kept pact (5) and a betrayal win (10). */
export const OBJECTIVE_SLOTS = ['ranked_win', 'key_hold', 'repel', 'treaty'] as const;
export type ObjectiveSlot = (typeof OBJECTIVE_SLOTS)[number];

export interface ObjectiveSlotView {
  readonly slot: ObjectiveSlot;
  readonly done: boolean;
  /** Points earned today (done) or the base points still on offer (not done). */
  readonly points: number;
}

/** Today's four slots for one kingdom from its ledger rows of the day. */
export function todayObjectivesV6(
  rows: readonly { readonly slot: string; readonly points: number }[],
): ObjectiveSlotView[] {
  const base: Readonly<Record<ObjectiveSlot, number>> = {
    ranked_win: BASE.ranked_win,
    key_hold: BASE.key_hold,
    repel: BASE.repel,
    treaty: BASE.treaty_keep,
  };
  return OBJECTIVE_SLOTS.map((slot) => {
    const hit = rows.find((r) => r.slot === slot);
    return { slot, done: !!hit, points: hit ? hit.points : base[slot] };
  });
}

/** The V6 score of one kingdom, as the client shows it (score bar, season card, leaderboard). */
export interface ScoreV6View {
  readonly points: number;
  readonly regions: number;
  readonly land: number;
  readonly capital: number;
  readonly ledger: number;
  readonly today: readonly ObjectiveSlotView[];
  /** The leaderboard (everyone in the room), best first. */
  readonly board: readonly {
    readonly rank: number;
    readonly name: string;
    readonly points: number;
    readonly mine: boolean;
  }[];
}
