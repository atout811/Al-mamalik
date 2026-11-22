import { CITADEL, SEASON_PHASES, type SeasonPhaseDef, type SeasonPhaseId } from '../config/lateGame.ts';
import { GAME_TIME_ZONE } from '../config/season.ts';
import { toLocal } from '../time/zoned.ts';
import { POINTS } from '../config/points.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';

const DAY_MS = 24 * MS_PER_HOUR;

/** Whole days a season spans (21 for a season that ends on day 21 at 22:00, whatever hour it starts). */
export function seasonLengthDays(startsAt: UtcMillis, endsAt: UtcMillis): number {
  const day = (at: UtcMillis) => {
    const { year, month, day } = toLocal(at, GAME_TIME_ZONE);
    return Date.UTC(year, month - 1, day);
  };
  return Math.max(1, (day(endsAt) - day(startsAt)) / DAY_MS + 1);
}

/** When each phase opens: the first at the start, the others at whole days (day 8 and day 15 of 21). */
export function phaseStarts(startsAt: UtcMillis, endsAt: UtcMillis): UtcMillis[] {
  const days = seasonLengthDays(startsAt, endsAt);
  return SEASON_PHASES.map((p) => {
    const wholeDays = p.id === 'contest' ? Math.floor : Math.round;
    return startsAt + wholeDays(days * p.startsAtShare) * DAY_MS;
  });
}

export interface PhaseView extends SeasonPhaseDef {
  /** 1, 2 or 3. */
  readonly index: number;
  readonly opensAt: UtcMillis;
  /** When the next phase opens, or null in the last one. */
  readonly nextAt: UtcMillis | null;
  readonly nextId: SeasonPhaseId | null;
  /** Season day, 1-based. */
  readonly day: number;
  readonly citadelOpen: boolean;
}

export function phaseAt(startsAt: UtcMillis, endsAt: UtcMillis, now: UtcMillis): PhaseView {
  const starts = phaseStarts(startsAt, endsAt);
  let index = 0;
  starts.forEach((t, i) => {
    if (now >= t) index = i;
  });
  const def = SEASON_PHASES[index] as SeasonPhaseDef;
  const next = SEASON_PHASES[index + 1];
  return {
    ...def,
    index: index + 1,
    opensAt: starts[index] as number,
    nextAt: next ? (starts[index + 1] as number) : null,
    nextId: next?.id ?? null,
    day: Math.max(1, Math.floor((now - startsAt) / DAY_MS) + 1),
    citadelOpen: index >= 1,
  };
}

export const citadelOpensAt = (startsAt: UtcMillis, endsAt: UtcMillis): UtcMillis =>
  phaseStarts(startsAt, endsAt)[1] as number;

/** Points the holder of the Great Citadel earns for the hour ending at `at` (GDD: 1, then 2 in the last 3 days). */
export function citadelPointsAt(startsAt: UtcMillis, endsAt: UtcMillis, at: UtcMillis): number {
  if (at <= citadelOpensAt(startsAt, endsAt) || at > endsAt) return 0;
  return at > endsAt - POINTS.citadelLateDays * DAY_MS ? POINTS.citadelHourLate : POINTS.citadelHour;
}

/** The first hourly tick, and the one after `at`. Ticks fall on whole hours after the citadel opens. */
export const firstCitadelTick = (startsAt: UtcMillis, endsAt: UtcMillis): UtcMillis =>
  citadelOpensAt(startsAt, endsAt) + CITADEL.tickHours * MS_PER_HOUR;
export const nextCitadelTick = (at: UtcMillis): UtcMillis => at + CITADEL.tickHours * MS_PER_HOUR;

/** Share of its starting garrison an unclaimed citadel still has: full until it opens, then weaker each day. */
export function citadelGarrisonShare(startsAt: UtcMillis, endsAt: UtcMillis, now: UtcMillis): number {
  const days = Math.floor((now - citadelOpensAt(startsAt, endsAt)) / DAY_MS) + 1;
  if (days <= 0) return 1;
  return Math.max(CITADEL.garrisonFloorShare, 1 - CITADEL.garrisonDecayPerDay * days);
}
