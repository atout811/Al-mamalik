import { GAME_TIME_ZONE, SEASON_END_LOCAL_HOUR, SEASON_LENGTH_DAYS } from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addLocalDays, fromLocal, toLocal } from './zoned.ts';

/**
 * When a season starting at `startsAt` ends: on its last day (the start day is day 1) at
 * SEASON_END_LOCAL_HOUR, game time. GDD: "day 21 at 10 pm".
 */
export function seasonEndsAt(
  startsAt: UtcMillis,
  lengthDays: number = SEASON_LENGTH_DAYS,
  timeZone: string = GAME_TIME_ZONE,
): UtcMillis {
  if (!Number.isInteger(lengthDays) || lengthDays < 1) {
    throw new RangeError(`seasonEndsAt: lengthDays must be a positive integer, got ${lengthDays}`);
  }
  const lastDay = addLocalDays(toLocal(startsAt, timeZone), lengthDays - 1);
  const endsAt = fromLocal({ ...lastDay, hour: SEASON_END_LOCAL_HOUR, minute: 0 }, timeZone);
  if (endsAt <= startsAt) throw new RangeError('seasonEndsAt: season would end before it starts');
  return endsAt;
}
