import { expect, it } from 'vitest';
import { nearer, percentOf, savedFor } from './goal.ts';

const have = { food: 100, wood: 1000, stone: 0, iron: 50, gold: 0 };
const cost = { food: 200, iron: 200 };

it('counts only what the goal needs', () => {
  expect(savedFor(cost, have)).toBeCloseTo(150 / 400);
  expect(savedFor({}, have)).toBe(1);
  expect(nearer(cost, have, { iron: 500 })).toBeCloseTo(150 / 400);
  expect(nearer(cost, have, { wood: 500 })).toBe(0);
});

it('is not at a hundred before everything is there', () => {
  expect(percentOf(0.999)).toBe(99);
  expect(percentOf(1)).toBe(100);
});
