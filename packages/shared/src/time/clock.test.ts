import { describe, expect, it } from 'vitest';
import { journalDayKey, nextJournalAt, nextJournalAtFor } from '../journal/journal.ts';
import { planMarchTimes, returnArrival, stabilizingUntil } from '../march/march.ts';
import {
  addAwakeGameTime,
  NORMAL_CLOCK,
  realHoursMs,
  realRate,
  seasonCombatV2,
  seasonCombatV3,
  seasonCombatV4,
  seasonRealMs,
  seasonSettingsFrom,
  validateSeasonSettings,
} from './clock.ts';

const HOUR = 3_600_000;
const fast = { speed: 8, truce: false };
// 23:00 UTC = 01:00 Cairo in winter: the truce has just started.
const night = Date.UTC(2026, 11, 2, 23, 0);

describe('season clock', () => {
  it('reads stored settings and falls back to a normal season', () => {
    expect(seasonSettingsFrom({})).toEqual({ days: 21, speed: 1, truce: true });
    expect(seasonSettingsFrom(null)).toEqual({ days: 21, speed: 1, truce: true });
    expect(seasonSettingsFrom({ days: 7, speed: 8, truce: false })).toEqual({
      days: 7,
      speed: 8,
      truce: false,
    });
    expect(seasonSettingsFrom({ days: 0, speed: 3, truce: 'no' })).toEqual({
      days: 21,
      speed: 1,
      truce: true,
    });
  });

  it('validates what the owner sends', () => {
    expect(validateSeasonSettings({ days: 7, speed: 8, truce: false })).toBeNull();
    expect(
      validateSeasonSettings({ days: 7, speed: 8, truce: false, combatV2: true, combatV3: true }),
    ).toBeNull();
    expect(validateSeasonSettings({ days: 22 })).toBe('bad_days');
    expect(validateSeasonSettings({ days: 2.5 })).toBe('bad_days');
    expect(validateSeasonSettings({ speed: 3 })).toBe('bad_speed');
    expect(validateSeasonSettings({ combatV2: 'yes' })).toBe('bad_combat_v2');
    expect(validateSeasonSettings({ combatV3: 'yes' })).toBe('bad_combat_v3');
    expect(seasonCombatV2({ combatV2: true })).toBe(true);
    expect(seasonCombatV2({})).toBe(false);
    expect(seasonCombatV3({ combatV3: true })).toBe(true);
    expect(seasonCombatV3({})).toBe(false);
    expect(seasonCombatV4({ combatV4: true })).toBe(true);
    expect(seasonCombatV4({})).toBe(false);
  });

  it('scales durations and rates by the speed', () => {
    expect(realHoursMs(fast, 12)).toBe(1.5 * HOUR);
    expect(realRate(fast, 30)).toBe(240);
    expect(seasonRealMs({ days: 7, speed: 8, truce: false })).toBe(21 * HOUR);
  });

  it('stops for the truce only when it is on', () => {
    expect(addAwakeGameTime(NORMAL_CLOCK, night, HOUR)).toBe(night + 9 * HOUR);
    expect(addAwakeGameTime(fast, night, 8 * HOUR)).toBe(night + HOUR);
    expect(addAwakeGameTime({ speed: 8, truce: true }, night, 8 * HOUR)).toBe(night + 9 * HOUR);
  });

  it('a fast march takes an eighth of the time and walks through the night', () => {
    const normal = planMarchTimes(night - 6 * HOUR, 3.5, { levy: 10 });
    const quick = planMarchTimes(night, 3.5, { levy: 10 }, fast);
    expect(normal.arrivesAt - (night - 6 * HOUR)).toBe(3.5 * HOUR);
    expect(quick.arrivesAt - night).toBe((3.5 * HOUR) / 8);
    expect(quick.arrivesAt - quick.warnAt).toBe((3 * HOUR) / 8);
    expect(returnArrival(night, quick.arrivesAt, quick.arrivesAt, fast)).toBe(quick.arrivesAt * 2 - night);
    expect(stabilizingUntil(night, fast) - night).toBe(1.5 * HOUR);
  });

  it('a fast season publishes the journal every game day', () => {
    const start = Date.UTC(2026, 11, 2, 10, 0);
    expect(nextJournalAtFor(1, start, start)).toBe(nextJournalAt(start));
    expect(nextJournalAtFor(8, start, start)).toBe(start + 3 * HOUR);
    expect(nextJournalAtFor(8, start, start + 3 * HOUR)).toBe(start + 6 * HOUR);
    expect(journalDayKey(8, start, start + 3 * HOUR)).toBe('2026-12-03');
    expect(journalDayKey(8, start, start + 6 * HOUR)).toBe('2026-12-04');
  });
});

import { seasonDayInfo } from './clock.ts';

describe('seasonDayInfo', () => {
  const D = 86_400_000;
  it('a normal 21-day season counts real days', () => {
    const s = { startsAt: 0, endsAt: 21 * D };
    expect(seasonDayInfo(s, 0)).toEqual({ day: 1, total: 21 });
    expect(seasonDayInfo(s, 3.5 * D)).toEqual({ day: 4, total: 21 });
    expect(seasonDayInfo(s, 99 * D)).toEqual({ day: 21, total: 21 });
  });
  it('a fast 7-day ×8 season: total from length × speed, a game day passes every 3 real hours', () => {
    const s = { startsAt: 0, endsAt: (7 * D) / 8, clock: { speed: 8 } };
    expect(seasonDayInfo(s, 0)).toEqual({ day: 1, total: 7 });
    expect(seasonDayInfo(s, 6 * 3_600_000)).toEqual({ day: 3, total: 7 });
    expect(seasonDayInfo(s, -5)).toEqual({ day: 1, total: 7 });
  });
});
