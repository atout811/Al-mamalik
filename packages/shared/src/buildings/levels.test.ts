import { describe, expect, it } from 'vitest';
import { buildCost, buildSeconds, productionPerHour, productionRuleFor } from './levels.ts';

describe('buildCost', () => {
  it('level 1 is the base cost', () => {
    expect(buildCost('castle', 1)).toEqual({ wood: 200, stone: 200, gold: 100 });
  });

  it('grows per level and rounds to 5', () => {
    // 200 × 1.6 = 320; 100 × 1.6 = 160
    expect(buildCost('castle', 2)).toEqual({ wood: 320, stone: 320, gold: 160 });
    for (const amount of Object.values(buildCost('farm', 7))) expect(amount % 5).toBe(0);
  });

  it('rejects levels outside 1..maxLevel', () => {
    expect(() => buildCost('castle', 0)).toThrow(RangeError);
    expect(() => buildCost('castle', 11)).toThrow(RangeError);
    expect(() => buildCost('castle', 1.5)).toThrow(RangeError);
  });
});

describe('buildSeconds', () => {
  it('castle level 1 takes minutes and level 10 about 8 hours (GDD)', () => {
    expect(buildSeconds('castle', 1)).toBe(120);
    const l10Hours = buildSeconds('castle', 10) / 3600;
    expect(l10Hours).toBeGreaterThan(7.5);
    expect(l10Hours).toBeLessThan(8.5);
  });

  it('every level takes longer than the one before', () => {
    for (let l = 2; l <= 10; l++)
      expect(buildSeconds('farm', l)).toBeGreaterThan(buildSeconds('farm', l - 1));
  });
});

describe('production', () => {
  it('farms make food on plains and double on riverbanks', () => {
    const plains = productionPerHour('farm', 1, { terrain: 'plains', hasIron: false });
    const river = productionPerHour('farm', 1, { terrain: 'river', hasIron: false });
    expect(plains).toEqual({ resource: 'food', ratePerHour: 50 });
    expect(river?.ratePerHour).toBe(2 * (plains?.ratePerHour ?? 0));
  });

  it('a farm in a forest produces nothing', () => {
    expect(productionPerHour('farm', 3, { terrain: 'forest', hasIron: false })).toBeUndefined();
  });

  it('mines need iron on mountains but not on gold mines', () => {
    expect(productionRuleFor('mine', { terrain: 'mountain', hasIron: false })).toBeUndefined();
    expect(productionRuleFor('mine', { terrain: 'mountain', hasIron: true })?.resource).toBe('iron');
    expect(productionRuleFor('mine', { terrain: 'gold_mine', hasIron: false })?.resource).toBe('gold');
  });

  it('grows with level', () => {
    const site = { terrain: 'forest', hasIron: false } as const;
    expect(productionPerHour('woodcutter', 2, site)?.ratePerHour).toBeCloseTo(52, 10);
  });

  it('non-production buildings produce nothing', () => {
    expect(productionPerHour('barracks', 1, { terrain: 'plains', hasIron: false })).toBeUndefined();
  });
});
