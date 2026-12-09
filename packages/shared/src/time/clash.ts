import { DAILY_CLASH } from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addLocalDays, fromLocal, toLocal } from './zoned.ts';

export interface ClashClock {
  readonly startsAt: UtcMillis;
  readonly speed: number;
}

/** Normal seasons use Cairo civil time. Accelerated seasons use a 24-hour virtual civil day anchored
 * to the Cairo wall clock at season start, with elapsed game time scaled by speed. */
function timeAxis(clock: ClashClock) {
  if (clock.speed === 1) return { toGame: (t: number) => t, toReal: (t: number) => t, zone: 'Africa/Cairo' };
  const l = toLocal(clock.startsAt);
  const anchor = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute) + (clock.startsAt % 60_000);
  return {
    toGame: (t: number) => anchor + (t - clock.startsAt) * clock.speed,
    toReal: (t: number) => clock.startsAt + Math.ceil((t - anchor) / clock.speed),
    zone: 'UTC',
  };
}

/** Order at exactly 18:00 is eligible; orders even a millisecond later wait for tomorrow. */
export function planDailyClash(orderedAt: UtcMillis, clock: ClashClock, earliestArrival = orderedAt) {
  const axis = timeAxis(clock);
  const gameNow = axis.toGame(orderedAt);
  const local = toLocal(gameNow, axis.zone);
  const cutoff = fromLocal({ ...local, hour: DAILY_CLASH.cutoffHour, minute: 0 }, axis.zone);
  let day = addLocalDays(local, gameNow <= cutoff ? 0 : 1);
  let clash = fromLocal({ ...day, hour: DAILY_CLASH.clashHour, minute: 0 }, axis.zone);
  if (axis.toReal(clash) < earliestArrival) {
    clash = axis.toGame(nextClashAt(earliestArrival - 1, clock));
    day = toLocal(clash, axis.zone);
  }
  return {
    warnAt: orderedAt,
    arrivesAt: axis.toReal(clash),
    returnsAt: axis.toReal(
      fromLocal({ ...addLocalDays(day, 1), hour: DAILY_CLASH.returnHour, minute: 0 }, axis.zone),
    ),
  };
}

/** Next clash strictly after an instant, independent of the order cutoff (for the journal scheduler). */
export function nextClashAt(after: UtcMillis, clock: ClashClock): UtcMillis {
  const axis = timeAxis(clock);
  const gameNow = axis.toGame(after);
  const local = { ...toLocal(gameNow, axis.zone), hour: DAILY_CLASH.clashHour, minute: 0 };
  const today = fromLocal(local, axis.zone);
  return axis.toReal(today > gameNow ? today : fromLocal(addLocalDays(local, 1), axis.zone));
}

/** Calendar day on which a clash occurs (including virtual days in accelerated seasons). */
export function clashDayKey(at: UtcMillis, clock: ClashClock): string {
  const axis = timeAxis(clock);
  const day = toLocal(axis.toGame(at), axis.zone);
  return `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
}

export function previousClashAt(at: UtcMillis, clock: ClashClock): UtcMillis {
  const axis = timeAxis(clock);
  const day = addLocalDays(toLocal(axis.toGame(at), axis.zone), -1);
  return axis.toReal(fromLocal({ ...day, hour: DAILY_CLASH.clashHour, minute: 0 }, axis.zone));
}
