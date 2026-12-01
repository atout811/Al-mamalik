import { expect, it } from 'vitest';
import { administration, banditLoot } from './expansion.ts';

it('adds the individual administration costs for regions beyond six', () => {
  expect(administration(5)).toEqual({ gold: 0, nextGold: 0 });
  expect(administration(6)).toEqual({ gold: 0, nextGold: 3 });
  expect(administration(7)).toEqual({ gold: 3, nextGold: 4 });
  expect(administration(9)).toEqual({ gold: 12, nextGold: 6 });
});

it('uses the map ring, gives ruins gold and combines the gold of an inner gold mine', () => {
  const land = { y: 0.5, hasIron: false };
  expect(banditLoot({ ...land, x: 0.86, terrain: 'river' })).toEqual({ food: 60 });
  expect(banditLoot({ ...land, x: 0.86, terrain: 'forest' })).toEqual({ wood: 120 });
  expect(banditLoot({ ...land, x: 0.75, terrain: 'pasture' })).toEqual({ horses: 200 });
  expect(banditLoot({ ...land, x: 0.635, terrain: 'mountain' })).toEqual({ stone: 300, gold: 100 });
  expect(banditLoot({ ...land, x: 0.635, terrain: 'gold_mine' })).toEqual({ gold: 400 });
  expect(banditLoot({ ...land, x: 0.635, terrain: 'ruins' })).toEqual({ gold: 400 });
});
