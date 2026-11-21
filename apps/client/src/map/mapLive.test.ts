import { describe, expect, it } from 'vitest';
import { banditEstimate, producedResource, regionPoints, routePreview, suppliedRegions } from './mapLive.ts';

const r = (id: string, owner: string | null) => ({
  id,
  name: id,
  terrain: 'plains' as const,
  x: 0,
  y: 0,
  ownerKingdomId: owner,
  ownerName: owner,
  isCapital: false,
  hasIron: false,
  banditTroops: owner ? 0 : 20,
});
const map = {
  myKingdomId: 'me',
  regions: [r('cap', 'me'), r('a', 'me'), r('b', 'me'), r('n', null), r('far', 'me')],
  edges: [
    { a: 'cap', b: 'a', crossesRiver: false },
    { a: 'a', b: 'n', crossesRiver: false },
    { a: 'n', b: 'far', crossesRiver: false },
    { a: 'b', b: 'far', crossesRiver: false },
  ],
};

describe('map helpers', () => {
  it('supply line follows my own regions from the capital; a cut region is not supplied', () => {
    expect([...suppliedRegions(map, 'cap')].sort()).toEqual(['a', 'cap']);
  });
  it('production and points follow terrain', () => {
    expect(producedResource({ terrain: 'forest', hasIron: false })).toBe('wood');
    expect(producedResource({ terrain: 'mountain', hasIron: false })).toBe('stone');
    expect(regionPoints({ terrain: 'gold_mine', hasIron: false, isCapital: false })).toBe(40);
    expect(regionPoints({ terrain: 'plains', hasIron: false, isCapital: false })).toBe(20);
    expect(regionPoints({ terrain: 'great_citadel', hasIron: false, isCapital: false })).toBe(0);
  });
  it('bandit strength is a range around the truth', () => {
    expect(banditEstimate(0)).toBe('0');
    expect(banditEstimate(20)).toBe('20–24');
  });
  it('route preview lists what lies on the way', () => {
    const p = routePreview(map, 'cap', 'far', { spearman: 10 }, 0);
    expect(p?.path).toEqual(['cap', 'a', 'n', 'far']);
    expect(p?.stops.map((s) => s.hostile)).toEqual([false, true, false]);
    expect(p?.arrivesAt).toBeGreaterThan(0);
  });
  it('ends the preview at the first hostile fort and uses the preceding road', () => {
    const guarded = {
      ...map,
      regions: [
        { ...r('cap', 'me'), fortLevel: 1 },
        { ...r('a', 'me'), fortLevel: 1, x: 0.2 },
        { ...r('n', 'other'), fortLevel: 1, x: 0.5 },
        { ...r('far', 'other'), fortLevel: 1, x: 0.7 },
      ],
    };
    expect(routePreview(guarded, 'cap', 'far', { spearman: 10 }, 0)).toMatchObject({
      blockedAt: 'n',
      path: ['cap', 'a', 'n'],
      entrySide: 'W',
    });
    expect(routePreview(guarded, 'cap', 'n', { spearman: 10 }, 0)?.blockedAt).toBeNull();
  });
});
