import { describe, expect, it } from 'vitest';
import { MIN_STORAGE_CAP, STORAGE_HOURS } from '../config/resources.ts';
import {
  capForRate,
  changeCapacity,
  currentAmount,
  MS_PER_HOUR,
  settle,
  type ResourceState,
} from './currentAmount.ts';

const T0 = Date.UTC(2026, 10, 20, 12, 0, 0);
const hours = (h: number) => T0 + h * MS_PER_HOUR;

/** 100/h with a 12-hour cap of 1200, starting from 200. */
const base: ResourceState = { amount: 200, ratePerHour: 100, cap: 1200, updatedAt: T0 };

describe('currentAmount', () => {
  it('returns the stored amount when no time has passed', () => {
    expect(currentAmount(base, T0)).toBe(200);
  });

  it('grows linearly with elapsed time', () => {
    expect(currentAmount(base, hours(1))).toBe(300);
    expect(currentAmount(base, hours(2.5))).toBe(450);
  });

  it('handles sub-hour elapsed time without rounding', () => {
    expect(currentAmount(base, T0 + 60_000)).toBeCloseTo(200 + 100 / 60, 10);
  });

  it('reaches the cap exactly when the cap is due', () => {
    // 200 + 100 × 10h = 1200
    expect(currentAmount(base, hours(10))).toBe(1200);
  });

  it('stops at the cap and stays there', () => {
    expect(currentAmount(base, hours(10.5))).toBe(1200);
    expect(currentAmount(base, hours(48))).toBe(1200);
  });

  describe('the 12-hour storage rule', () => {
    it('an empty store fills in exactly STORAGE_HOURS when cap comes from capForRate', () => {
      const rate = 250;
      const empty: ResourceState = { amount: 0, ratePerHour: rate, cap: capForRate(rate), updatedAt: T0 };
      expect(STORAGE_HOURS).toBe(12);
      expect(currentAmount(empty, hours(11))).toBe(rate * 11);
      expect(currentAmount(empty, hours(12))).toBe(rate * 12);
      expect(currentAmount(empty, hours(13))).toBe(rate * 12);
    });

    it('opening the game twice a day loses nothing compared with opening it constantly', () => {
      const rate = 250;
      const start: ResourceState = { amount: 0, ratePerHour: rate, cap: capForRate(rate), updatedAt: T0 };
      // Player A settles every hour; player B only at 12h.
      let a = start;
      for (let h = 1; h <= 12; h++) a = settle(a, hours(h));
      const b = settle(start, hours(12));
      expect(a.amount).toBe(b.amount);
    });
  });

  it('treats `now` before `updatedAt` as no time passing', () => {
    expect(currentAmount(base, hours(-5))).toBe(200);
  });

  it('keeps stock that is already above the cap, without growing or trimming it', () => {
    const over: ResourceState = { ...base, amount: 1500 };
    expect(currentAmount(over, hours(3))).toBe(1500);
  });

  it('keeps stock exactly at the cap', () => {
    expect(currentAmount({ ...base, amount: 1200 }, hours(3))).toBe(1200);
  });

  it('does not change with a zero rate', () => {
    expect(currentAmount({ ...base, ratePerHour: 0 }, hours(100))).toBe(200);
  });

  it('drains with a negative rate and never goes below zero', () => {
    const upkeep: ResourceState = { ...base, ratePerHour: -50 };
    expect(currentAmount(upkeep, hours(2))).toBe(100);
    expect(currentAmount(upkeep, hours(4))).toBe(0);
    expect(currentAmount(upkeep, hours(40))).toBe(0);
  });

  it('drains stock that sits above the cap when the rate is negative', () => {
    const over: ResourceState = { ...base, amount: 1500, ratePerHour: -100 };
    expect(currentAmount(over, hours(2))).toBe(1300);
  });

  it('rejects non-finite input', () => {
    expect(() => currentAmount({ ...base, amount: Number.NaN }, T0)).toThrow(RangeError);
    expect(() => currentAmount({ ...base, ratePerHour: Infinity }, T0)).toThrow(RangeError);
    expect(() => currentAmount(base, Number.NaN)).toThrow(/now/);
  });

  it('is pure: the input state is not changed', () => {
    const copy = { ...base };
    currentAmount(base, hours(5));
    expect(base).toEqual(copy);
  });
});

describe('settle', () => {
  it('folds elapsed production into amount and moves updatedAt', () => {
    expect(settle(base, hours(3))).toEqual({ ...base, amount: 500, updatedAt: hours(3) });
  });

  it('gives the same result as one long wait when done in steps', () => {
    const stepped = settle(settle(settle(base, hours(1)), hours(4)), hours(7));
    expect(stepped.amount).toBe(currentAmount(base, hours(7)));
  });

  it('does not move updatedAt backwards', () => {
    expect(settle(base, hours(-1))).toEqual(base);
  });
});

it('trims stock on a cap shrink and preserves refund overflow while capacity is unchanged', () => {
  const stored = { ...base, amount: 1786, cap: 2000 };
  const shrunk = changeCapacity(stored, 1000);
  expect(shrunk).toMatchObject({ amount: 1000, cap: 1000 });
  expect(currentAmount(shrunk, hours(1))).toBe(1000);
  expect(changeCapacity({ ...shrunk, amount: 1100 }, 1000).amount).toBe(1100);
});

describe('capForRate', () => {
  it('is STORAGE_HOURS of production', () => {
    expect(capForRate(500)).toBe(500 * STORAGE_HOURS);
  });

  it('never goes below the floor', () => {
    expect(capForRate(10)).toBe(MIN_STORAGE_CAP);
    expect(capForRate(-20)).toBe(MIN_STORAGE_CAP);
    expect(capForRate(10, 3000)).toBe(3000);
  });
});
