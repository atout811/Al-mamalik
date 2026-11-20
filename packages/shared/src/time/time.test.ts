import { describe, expect, it } from 'vitest';
import { seasonEndsAt } from './season.ts';
import { addLocalDays, fromLocal, toLocal } from './zoned.ts';

const HOUR = 3_600_000;

describe('Cairo time', () => {
  it('is UTC+2 in winter', () => {
    expect(toLocal(Date.UTC(2026, 10, 20, 20, 0))).toMatchObject({
      year: 2026,
      month: 11,
      day: 20,
      hour: 22,
    });
    expect(fromLocal({ year: 2026, month: 11, day: 20, hour: 22, minute: 0 })).toBe(
      Date.UTC(2026, 10, 20, 20),
    );
  });

  it('is UTC+3 in summer (Egypt restored DST in 2023)', () => {
    expect(toLocal(Date.UTC(2026, 6, 1, 19, 0)).hour).toBe(22);
    expect(fromLocal({ year: 2026, month: 7, day: 1, hour: 22, minute: 0 })).toBe(Date.UTC(2026, 6, 1, 19));
  });

  it('round-trips minutes', () => {
    const t = Date.UTC(2026, 0, 15, 6, 37);
    expect(fromLocal(toLocal(t))).toBe(t);
  });

  it('crosses midnight in local time', () => {
    // 23:30 UTC on Nov 20 is 01:30 on Nov 21 in Cairo — inside the truce.
    expect(toLocal(Date.UTC(2026, 10, 20, 23, 30))).toMatchObject({ day: 21, hour: 1, minute: 30 });
  });

  it('works for other zones', () => {
    expect(toLocal(Date.UTC(2026, 10, 20, 12), 'UTC').hour).toBe(12);
  });

  it('addLocalDays rolls over months and years', () => {
    const d = { year: 2026, month: 12, day: 30, hour: 9, minute: 0 };
    expect(addLocalDays(d, 3)).toEqual({ year: 2027, month: 1, day: 2, hour: 9, minute: 0 });
  });
});

describe('seasonEndsAt', () => {
  it('a 21-day season ends on day 21 at 22:00 Cairo', () => {
    const start = Date.UTC(2026, 10, 23, 7, 0); // Mon 23 Nov, 09:00 Cairo
    expect(seasonEndsAt(start)).toBe(Date.UTC(2026, 11, 13, 20, 0)); // Sun 13 Dec, 22:00 Cairo
  });

  it('a one-week test season ends on day 7', () => {
    const start = Date.UTC(2026, 10, 23, 7, 0);
    expect(seasonEndsAt(start, 7)).toBe(Date.UTC(2026, 10, 29, 20, 0));
  });

  it('uses the local day, not the UTC day', () => {
    // 23:00 UTC on Nov 22 is already Nov 23 in Cairo, so that is day 1.
    const start = Date.UTC(2026, 10, 22, 23, 0);
    expect(seasonEndsAt(start, 1)).toBe(Date.UTC(2026, 10, 23, 20, 0));
  });

  it('rejects bad lengths and seasons that would end before they start', () => {
    expect(() => seasonEndsAt(0, 0)).toThrow(RangeError);
    expect(() => seasonEndsAt(0, 1.5)).toThrow(RangeError);
    // Starting at 23:00 Cairo with a 1-day season would end at 22:00 the same day.
    expect(() => seasonEndsAt(Date.UTC(2026, 10, 20, 21, 0), 1)).toThrow(RangeError);
    expect(seasonEndsAt(Date.UTC(2026, 10, 20, 7, 0), 1) - Date.UTC(2026, 10, 20, 7, 0)).toBe(13 * HOUR);
  });
});
