import { describe, expect, it, vi } from 'vitest';
import { mapTap } from './mapTap.ts';

const site = { regionId: 'forest', key: 'wood' };
const army = { regionId: 'forest' };

describe('map taps', () => {
  it('gives an own soldier priority over overlapping land and the site', () => {
    const hitSite = vi.fn(() => site);
    expect(mapTap('detail', army, 'forest', hitSite)).toEqual({ kind: 'army', army });
    expect(hitSite).not.toHaveBeenCalled();
  });

  it.each(['region', 'kingdom'] as const)('uses the polygon throughout the %s tier', (tier) => {
    const hitSite = vi.fn(() => site);
    expect(mapTap(tier, null, 'forest', hitSite)).toEqual({ kind: 'region', regionId: 'forest' });
    expect(mapTap(tier, null, null, hitSite)).toEqual({ kind: 'region', regionId: null });
    expect(hitSite).not.toHaveBeenCalled();
  });

  it('uses detail icons inside their own region and keeps nearby ground selectable', () => {
    expect(mapTap('detail', null, 'forest', () => site)).toEqual({ kind: 'site', site });
    expect(mapTap('detail', null, 'forest', () => null)).toEqual({ kind: 'region', regionId: 'forest' });
    expect(mapTap('detail', null, 'next', () => site)).toEqual({ kind: 'region', regionId: 'next' });
  });
});
