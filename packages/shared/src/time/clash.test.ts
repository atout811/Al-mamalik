import { describe, expect, it } from 'vitest';
import { nextClashAt, planDailyClash } from './clash.ts';
import { fromLocal, toLocal } from './zoned.ts';

const hour = 3_600_000;
const local = (month: number, day: number, h: number, minute = 0) =>
  fromLocal({ year: 2026, month, day, hour: h, minute });
const normal = { startsAt: local(4, 1, 12), speed: 1 };

describe('daily clash calendar', () => {
  it('accepts exact cutoff, warns immediately and returns next morning', () => {
    const start = local(12, 4, 18);
    expect(planDailyClash(start, normal)).toEqual({
      warnAt: start,
      arrivesAt: local(12, 4, 21),
      returnsAt: local(12, 5, 9),
    });
    expect(planDailyClash(start + 1, normal).arrivesAt).toBe(local(12, 5, 21));
  });
  it('keeps 21:00 Cairo across the spring and autumn offset changes', () => {
    for (const [month, day] of [
      [4, 23],
      [4, 24],
      [10, 29],
      [10, 30],
    ] as const) {
      const t = local(month, day, 18);
      const p = planDailyClash(t, normal);
      expect(p.arrivesAt - t).toBe(3 * hour);
      expect(toLocal(p.returnsAt).hour).toBe(9);
    }
  });
  it('scales the cutoff, clash, return and next day together on a speed-8 clock', () => {
    const startsAt = local(12, 4, 12);
    const clock = { startsAt, speed: 8 };
    const cutoff = startsAt + (6 * hour) / 8;
    const clash = startsAt + (9 * hour) / 8;
    expect(planDailyClash(cutoff, clock)).toEqual({
      warnAt: cutoff,
      arrivesAt: clash,
      returnsAt: clash + (12 * hour) / 8,
    });
    expect(planDailyClash(cutoff + 1, clock).arrivesAt).toBe(clash + (24 * hour) / 8);
    expect(nextClashAt(clash, clock)).toBe(clash + (24 * hour) / 8);
  });
  it('returns the next clash strictly after the current one including year rollover', () => {
    const now = local(12, 31, 21);
    expect(nextClashAt(now - 1, normal)).toBe(now);
    const next = nextClashAt(now, normal);
    expect(toLocal(next)).toEqual({ year: 2027, month: 1, day: 1, hour: 21, minute: 0 });
  });
});
