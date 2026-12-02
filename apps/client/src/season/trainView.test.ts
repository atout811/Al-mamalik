import { describe, expect, it } from 'vitest';
import type { KingdomEconomyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';
import {
  affordableCount,
  barracksLevel,
  counterOf,
  foodWarning,
  netWords,
  ownNeighbours,
  trainBlocker,
  trainSummary,
} from './trainView.ts';

const stock = (amount: number, rate = 0) => ({ amount, ratePerHour: rate, cap: 1000 });
const eco = (over: Partial<KingdomEconomyView> = {}): KingdomEconomyView => ({
  updatedAt: 0,
  stock: { food: stock(300), wood: stock(300), stone: stock(0), iron: stock(100), gold: stock(50) },
  queue: [],
  lanes: {
    main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
    capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
  },
  upkeep: { food: 0, gold: 0 },
  training: [],
  moves: [],
  ...over,
});
const region = (level: number): MapViewRegion =>
  ({
    id: 'r1',
    slots: [
      { building: 'barracks', level },
      { building: null, level: 0 },
    ],
  }) as MapViewRegion;

describe('train view', () => {
  it('reads the barracks level and the unit triangle', () => {
    expect(barracksLevel(region(2))).toBe(2);
    expect(barracksLevel({ id: 'x', slots: [] } as unknown as MapViewRegion)).toBe(0);
    expect(counterOf('spearman')).toEqual({ beats: 'swordsman', beatenBy: 'archer' });
    expect(counterOf('levy')).toEqual({ beats: null, beatenBy: null });
  });
  it('caps what you can afford by stock and batch size', () => {
    // spearman: food 30, wood 30, iron 5 → food/wood 10, iron 20
    expect(affordableCount(eco(), 1, 'spearman', 0)).toBe(10);
    expect(affordableCount(eco(), 1, 'levy', 0)).toBe(15); // wood 300/10=30, food 300/20=15
    expect(affordableCount(eco({ stock: { ...eco().stock, food: stock(3000) } }), 1, 'levy', 0)).toBe(20);
  });
  it('names what is short', () => {
    expect(trainSummary(eco(), 1, 'spearman', 20, 0).short.map((s) => s.id)).toEqual(['food', 'wood']);
  });
  it('explains refusals', () => {
    expect(trainBlocker(eco(), region(1), 'healer', 1)).toContain('مستوى');
    expect(trainBlocker(eco(), region(1), 'levy', 1)).toBeNull();
    expect(trainBlocker(eco(), region(1), 'levy', 99)).toContain('أقصى');
  });
  it('lists own neighbours only', () => {
    const map = {
      myKingdomId: 'k1',
      roads: [
        ['a', 'b'],
        ['c', 'a'],
      ],
      regions: [
        { id: 'a', ownerId: 'k1', name: 'أ' },
        { id: 'b', ownerId: 'k1', name: 'ب' },
        { id: 'c', ownerId: 'k2', name: 'ج' },
      ],
    } as unknown as SeasonMapView;
    expect(ownNeighbours(map, 'a')).toEqual([{ id: 'b', name: 'ب' }]);
  });
  it('warns when food is about to run out', () => {
    const draining = eco({
      stock: { ...eco().stock, food: stock(10, -10) },
      upkeep: { food: 20, gold: 0 },
    });
    expect(foodWarning(draining, 0)).toContain('هيخلص');
    expect(foodWarning(eco({ upkeep: { food: 5, gold: 0 } }), 0)).toBeNull();
    const empty = eco({ stock: { ...eco().stock, food: stock(0, -5) }, upkeep: { food: 5, gold: 0 } });
    expect(foodWarning(empty, 0)).toContain('خلص');
  });
  it('words a net rate', () => {
    expect(netWords(5)).toBe('زيادة ٥');
    expect(netWords(-3)).toBe('نقص ٣');
    expect(netWords(0)).toBe('صفر');
  });
});
