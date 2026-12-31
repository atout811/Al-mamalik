import { describe, expect, it } from 'vitest';
import { ERA1_STARTER_UNITS } from '../config/eras.ts';
import { resolveSeasonEra, unitsAtSeasonTime } from './eras.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('3-Era season pacing (2026-12-20)', () => {
  it.each([7, 14, 21])('gates only new %i-day seasons at the exact opening instant', (days) => {
    const startsAt = 123456;
    const season = { startsAt, endsAt: startsAt + days * DAY_MS };
    const live = { ...season, arabianDawn: true };
    const unlock = startsAt + (days / 7) * 2 * DAY_MS;
    expect(unitsAtSeasonTime(season, startsAt)).toHaveLength(7);
    expect(unitsAtSeasonTime(live, unlock - 1)).toEqual(ERA1_STARTER_UNITS);
    expect(unitsAtSeasonTime(live, unlock)).toHaveLength(7);
  });

  it('scales cleanly across 7d, 14d, and 21d seasons', () => {
    // 7-day default: D1-2 Era 1, D3-5 Era 2, D6-7 Era 3
    expect(resolveSeasonEra(0, 7 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(1.9 * DAY_MS, 7 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(2 * DAY_MS, 7 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(4.9 * DAY_MS, 7 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(5 * DAY_MS, 7 * DAY_MS).era.id).toBe(3);

    // 21-day season: D1-6 Era 1, D7-14 Era 2, D15-21 Era 3
    expect(resolveSeasonEra(5.9 * DAY_MS, 21 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(6 * DAY_MS, 21 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(15 * DAY_MS, 21 * DAY_MS).era.id).toBe(3);
  });
});
