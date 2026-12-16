import {
  GAME_TIME_ZONE,
  NIGHT_TRUCE,
  TRUCE_END_LOCAL_HOUR,
  TRUCE_START_LOCAL_HOUR,
} from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addLocalDays, fromLocal, toLocal } from './zoned.ts';

/** True during the night truce (01:00–09:00 game time): armies halt, production and building go on. */
export function isTruce(t: UtcMillis): boolean {
  const { hour } = toLocal(t, GAME_TIME_ZONE);
  return hour >= TRUCE_START_LOCAL_HOUR && hour < TRUCE_END_LOCAL_HOUR;
}

function atLocalHour(t: UtcMillis, dayOffset: number, hour: number): UtcMillis {
  const day = addLocalDays(toLocal(t, GAME_TIME_ZONE), dayOffset);
  return fromLocal({ ...day, hour, minute: 0 }, GAME_TIME_ZONE);
}

/** True from 02:00 to 09:00 Cairo, when players' attacks on each other wait (`NIGHT_TRUCE`). */
export function isNightTruce(t: UtcMillis): boolean {
  const { hour } = toLocal(t, GAME_TIME_ZONE);
  return hour >= NIGHT_TRUCE.startHour && hour < NIGHT_TRUCE.endHour;
}

/** The moment an attack on a player arriving at `t` is fought: `t`, or 09:00 when `t` is in the night truce. */
export const afterNightTruce = (t: UtcMillis): UtcMillis =>
  isNightTruce(t) ? atLocalHour(t, 0, NIGHT_TRUCE.endHour) : t;

/** When the truce that `t` falls in ends (today 09:00). Only meaningful while `isTruce(t)`. */
const truceEnd = (t: UtcMillis): UtcMillis => atLocalHour(t, 0, TRUCE_END_LOCAL_HOUR);

/** The next truce start strictly after `t` (which is not inside a truce). */
function nextTruceStart(t: UtcMillis): UtcMillis {
  const today = atLocalHour(t, 0, TRUCE_START_LOCAL_HOUR);
  return today > t ? today : atLocalHour(t, 1, TRUCE_START_LOCAL_HOUR);
}

/** Travel time elapsed between two UTC instants, excluding the night truce. */
export function awakeTimeBetween(start: UtcMillis, end: UtcMillis): number {
  let elapsed = 0;
  let at = start;
  while (at < end) {
    if (isTruce(at)) {
      at = truceEnd(at);
    } else {
      const until = Math.min(end, nextTruceStart(at));
      elapsed += until - at;
      at = until;
    }
  }
  return elapsed;
}

/** Hours of night truce between two instants (the part of a wait that is not travel). */
export function truceHoursBetween(start: UtcMillis, end: UtcMillis): number {
  if (end <= start) return 0;
  return (end - start - awakeTimeBetween(start, end)) / 3_600_000;
}

/**
 * When something that needs `durationMs` of "awake" time, starting at `start`, finishes. The clock stops
 * during the night truce, so an army still on the road at 01:00 waits and resumes at 09:00.
 */
export function addAwakeTime(start: UtcMillis, durationMs: number): UtcMillis {
  let t = start;
  let left = Math.max(0, durationMs);
  for (let guard = 0; guard < 1000; guard++) {
    if (isTruce(t)) t = truceEnd(t);
    const limit = nextTruceStart(t);
    if (t + left <= limit) return t + left;
    left -= limit - t;
    t = limit;
  }
  throw new Error('addAwakeTime: did not converge');
}
