import { expect, it } from 'vitest';
import { scoutMix, scoutSaw } from './scoutMix.ts';

it('a scout tells the mix in words and a rounded total', () => {
  const mix = scoutMix({ archer: 58, shieldbearer: 29, hakim: 9 });
  expect(mix).toEqual({ total: 100, many: ['shieldbearer', 'archer'], some: [], few: ['hakim'] });
  expect(scoutSaw(mix, 'horse')).toBe(false);
  expect(scoutSaw(mix, 'back')).toBe(true);
  expect(scoutMix({ archer: 15, swordsman: 85 }).some).toEqual(['archer']);
  expect(scoutMix({}).total).toBe(0);
});
