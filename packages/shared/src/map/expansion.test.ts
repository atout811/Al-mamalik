import { describe, expect, it } from 'vitest';
import { MIN_MARCH_HOURS } from '../config/season.ts';
import { isTruce } from '../time/truce.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import { administration, banditLoot, settlementCost, settlementPlan } from './expansion.ts';

const input = {
  target: { id: 'wild', terrain: 'mountain' as const, ownerKingdomId: null, banditTroops: 0 },
  ownedRegionIds: ['river-ford', 'hill'],
  edges: [
    { a: 'wild', b: 'river-ford', crossesRiver: true },
    { a: 'hill', b: 'wild', crossesRiver: false },
  ],
  availablePeople: 8,
  stock: { food: 100, wood: 80 },
  now: Date.UTC(2026, 10, 24, 0),
};

describe('settlement rules', () => {
  it('finds the faster neighbouring origin and uses elapsed time through truce', () => {
    const result = settlementPlan(input);
    expect(isTruce(input.now)).toBe(true);
    expect(result).toMatchObject({ error: null, originRegionId: 'hill' });
    expect(result.travelHours).toBeGreaterThanOrEqual(MIN_MARCH_HOURS);
    expect(result.arrivesAt).toBe(input.now + Math.round((3.5 / 0.75) * MS_PER_HOUR));
    expect(result.doneAt).toBe((result.arrivesAt ?? 0) + 2 * MS_PER_HOUR);
  });

  it('checks owner, bandits, borders, people and stock', () => {
    expect(settlementPlan({ ...input, target: { ...input.target, ownerKingdomId: 'rival' } }).error).toBe(
      'settle_not_empty',
    );
    expect(settlementPlan({ ...input, target: { ...input.target, banditTroops: 1 } }).error).toBe(
      'settle_not_empty',
    );
    expect(settlementPlan({ ...input, ownedRegionIds: [] }).error).toBe('settle_not_neighbor');
    expect(settlementPlan({ ...input, availablePeople: 7 }).error).toBe('not_enough_population');
    expect(settlementPlan({ ...input, stock: { food: 99, wood: 80 } }).error).toBe('not_enough_resources');
  });

  it('scales goods for each region beyond three and keeps crew size fixed', () => {
    expect(settlementCost(2)).toEqual({ food: 100, wood: 80 });
    expect(settlementCost(3)).toEqual({ food: 100, wood: 80 });
    expect(settlementCost(4)).toEqual({ food: 115, wood: 92 });
    expect(settlementCost(9)).toEqual({ food: 190, wood: 152 });
  });
});

it('adds the individual administration costs and popularity for regions beyond six', () => {
  expect(administration(5)).toEqual({ gold: 0, nextGold: 0, popularity: 0 });
  expect(administration(6)).toEqual({ gold: 0, nextGold: 3, popularity: 0 });
  expect(administration(7)).toEqual({ gold: 3, nextGold: 4, popularity: -2 });
  expect(administration(9)).toEqual({ gold: 12, nextGold: 6, popularity: -6 });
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
