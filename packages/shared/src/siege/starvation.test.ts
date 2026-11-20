import { describe, expect, it } from 'vitest';
import { STARVATION } from '../config/siege.ts';
import { isTruce } from '../time/truce.ts';
import { applyFamine, planStarvation, siegeFoodPerHour } from './starvation.ts';

const HOUR = 3_600_000;
const DAY_START = Date.UTC(2026, 10, 23, 7); // 09:00 Cairo, awake

describe('starvation', () => {
  it('eats for the people plus every soldier', () => {
    expect(siegeFoodPerHour({})).toBe(STARVATION.baseFoodPerHour);
    expect(siegeFoodPerHour({ spearman: 10 })).toBe(STARVATION.baseFoodPerHour + 10);
  });

  it('famine starts when the stock runs out and ends famineHours later (awake time)', () => {
    const plan = planStarvation({ foodStock: 600, garrison: { spearman: 20 }, startedAt: DAY_START });
    expect(plan.hoursToFamine).toBe(20); // 600 / (10 + 20)
    expect(plan.foodOutAt).toBeGreaterThanOrEqual(DAY_START + 20 * HOUR);
    expect(plan.famineEndsAt).toBeGreaterThanOrEqual(plan.foodOutAt + STARVATION.famineHours * HOUR);
    expect(isTruce(plan.foodOutAt)).toBe(false);
    expect(isTruce(plan.famineEndsAt)).toBe(false);
  });

  it('truce hours stop the clock: a night in between pushes the end later than the plain sum', () => {
    const plan = planStarvation({ foodStock: 0, garrison: {}, startedAt: DAY_START, famineHours: 30 });
    expect(plan.hoursToFamine).toBe(STARVATION.minHoursToFamine);
    expect(plan.famineEndsAt - plan.foodOutAt).toBeGreaterThan(30 * HOUR);
  });

  it('is clamped: a huge stock does not last forever', () => {
    const plan = planStarvation({ foodStock: 1e9, garrison: {}, startedAt: DAY_START });
    expect(plan.hoursToFamine).toBe(STARVATION.maxHoursToFamine);
  });

  it('famine kills a share of every unit type, at least one', () => {
    expect(applyFamine({ spearman: 20, archer: 1 }, 25)).toEqual({ spearman: 15 });
    expect(applyFamine({}, 25)).toEqual({});
  });
});
