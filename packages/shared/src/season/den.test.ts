import { expect, it } from 'vitest';
import { denView, seasonHasDens } from './den.ts';

it('is a rule of the season that chose it', () => {
  expect([seasonHasDens({ den: true }), seasonHasDens({ assault: true }), seasonHasDens(null)]).toEqual([
    true,
    false,
    false,
  ]);
});

it('builds the den of a land anew every day, and grows it with the kingdom', () => {
  const now = Date.UTC(2026, 11, 31, 10);
  const at = (day: number, lands = 0) => denView('a-land', 'normal', lands, now + day * 86_400_000);
  expect(at(0)).toEqual(at(0));
  const week = Array.from({ length: 8 }, (_, i) => JSON.stringify(at(i).shape));
  expect(new Set(week).size).toBe(8);
  expect(at(0, 10).size).toBeGreaterThan(at(0).size);
  expect(denView('a-land', null, 0, now).size).toBe(at(0).size);
});
