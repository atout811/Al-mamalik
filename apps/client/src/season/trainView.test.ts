import { describe, expect, it, vi } from 'vitest';
import type { KingdomEconomyView, MapViewRegion } from '@mamalik/shared';
import { setCombatV2, setCombatV3 } from '../rules.ts';
import { trainStripGeometry } from './trainCard.ts';
import {
  affordableCount,
  barracksLevel,
  counterOf,
  countersOf,
  foodWarning,
  netWords,
  trainBlocker,
  trainSummary,
} from './trainView.ts';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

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
    // spearman (2026-12-07, no gold): food 18, wood 15, iron 4 → food 16, wood 20, iron 25
    expect(affordableCount(eco(), 1, 'spearman', 0)).toBe(16);
    // levy: food 12, wood 6 → food 25, wood 50, then the batch size caps it
    expect(affordableCount(eco(), 1, 'levy', 0)).toBe(20);
    expect(affordableCount(eco({ stock: { ...eco().stock, food: stock(30) } }), 1, 'levy', 0)).toBe(2);
  });
  it('names what is short', () => {
    expect(trainSummary(eco(), 1, 'spearman', 25, 0).short.map((s) => s.id)).toEqual(['food', 'wood']);
    // Tier-1 units cost no gold since 2026-12-07, so an empty treasury does not block them.
    const noGold = eco({ stock: { ...eco().stock, gold: stock(0) } });
    expect(affordableCount(noGold, 1, 'spearman', 0)).toBe(16);
    expect(affordableCount(noGold, 1, 'levy', 0)).toBe(20);
  });
  it('explains refusals', () => {
    expect(trainBlocker(eco(), region(1), 'healer', 1)).toContain('مستوى');
    expect(trainBlocker(eco(), region(1), 'levy', 1)).toBeNull();
    expect(trainBlocker(eco(), region(1), 'levy', 99)).toContain('أقصى');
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

  it('exposes Combat V3 multi-counters and enforces ruleset availability in trainBlocker', () => {
    expect(countersOf('spearman', false)).toEqual({ beats: ['swordsman'], beatenBy: ['archer'] });
    expect(countersOf('spearman', true)).toEqual({ beats: ['swordsman', 'cavalry'], beatenBy: ['archer'] });
    expect(countersOf('cavalry', true)).toEqual({ beats: ['archer', 'catapult'], beatenBy: ['spearman'] });

    setCombatV2(false);
    setCombatV3(false);
    expect(trainBlocker(eco(), region(2), 'cavalry', 1)).toBe('مش متاح دلوقتي');
    setCombatV3(true);
    expect(trainBlocker(eco(), region(2), 'cavalry', 1)).toBeNull();
    setCombatV3(false);
  });

  it('keeps all 7 unit portrait tiles >= 44x44 px with zero overlap at w = 328 and 312 (360 px phones)', () => {
    for (const w of [312, 328]) {
      const tiles = trainStripGeometry(w, 7);
      expect(tiles).toHaveLength(7);
      for (const [i, r] of tiles.entries()) {
        expect(r.w).toBeGreaterThanOrEqual(44);
        expect(r.h).toBeGreaterThanOrEqual(44);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
        for (const other of tiles.slice(i + 1)) {
          expect(
            r.x + r.w <= other.x ||
              other.x + other.w <= r.x ||
              r.y + r.h <= other.y ||
              other.y + other.h <= r.y,
          ).toBe(true);
        }
      }
      const [t0, t1, , , t4] = tiles;
      expect(t0 && t1 && t4).toBeTruthy();
      if (t0 && t1 && t4) {
        expect(t0.x).toBeGreaterThan(t1.x);
        expect(t4.y).toBeGreaterThan(t0.y);
      }
    }
  });
});
