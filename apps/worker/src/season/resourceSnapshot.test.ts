import { expect, it } from 'vitest';
import { resourceSnapshot } from './resourceSnapshot.ts';

it('reports surplus without treating it as production and still catches negative storage', () => {
  const gold = { amount: 2352, cap: 2333, ratePerHour: 100, updatedAt: 0 };
  const hour = 3_600_000;
  expect(resourceSnapshot(gold, hour)).toEqual({ cur: 2352, cap: 2333, violation: null });
  expect(resourceSnapshot({ ...gold, amount: 2300 }, hour).cur).toBe(2333);
  expect(resourceSnapshot({ ...gold, ratePerHour: -10 }, hour).cur).toBe(2342);
  expect(resourceSnapshot({ ...gold, amount: -1 }, hour).violation).toContain('negative');
});
