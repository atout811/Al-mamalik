import { describe, expect, it } from 'vitest';
import { redirectRoute } from './redirect.ts';
import type { MarchEdge, MarchRegion } from '../army/march.ts';
import { planDailyClash } from '../time/clash.ts';

const regions: MarchRegion[] = ['enemy', 'home', 'camp', 'target', 'foreign', 'isolated'].map((id) => ({
  id,
  terrain: 'plains',
}));
const roads: MarchEdge[] = [
  ['enemy', 'home'],
  ['home', 'camp'],
  ['camp', 'target'],
  ['enemy', 'foreign'],
  ['foreign', 'isolated'],
].map(([a = '', b = '']) => ({ a, b, crossesRiver: false }));
const owned = new Set(['home', 'camp']);
const pos = { from: 'enemy', to: 'home', progress: 0.3 };

describe('returning army routes', () => {
  it('continues from the exact current position to an owned region or a new hostile border', () => {
    expect(redirectRoute(regions, roads, owned, pos, 'camp')).toMatchObject({
      path: ['enemy', 'home', 'camp'],
      startFraction: 0.3,
      home: 'home',
    });
    expect(redirectRoute(regions, roads, owned, pos, 'target')?.path).toEqual([
      'enemy',
      'home',
      'camp',
      'target',
    ]);
  });

  it('reverses toward the hostile end on its existing road but refuses new foreign transit', () => {
    expect(redirectRoute(regions, roads, owned, pos, 'enemy')).toMatchObject({
      path: ['home', 'enemy'],
      startFraction: 0.7,
      home: 'home',
    });
    expect(redirectRoute(regions, roads, owned, pos, 'foreign')).toBeNull();
    expect(redirectRoute(regions, roads, owned, pos, 'isolated')).toBeNull();
  });

  it('starts at the junction if the current road has already ended during the truce', () => {
    const junction = { ...pos, progress: 1 };
    expect(redirectRoute(regions, roads, owned, junction, 'camp')).toMatchObject({
      path: ['home', 'camp'],
      startFraction: 0,
      home: 'home',
    });
    const terminal = redirectRoute(regions, roads, owned, { ...pos, progress: 1 - 1e-9 }, 'home');
    expect(terminal?.path).toEqual(['enemy', 'home']);
    expect(Math.fround(terminal?.startFraction ?? 1)).toBeLessThan(1);
  });

  it('defers a clash past the travel ETA and returns the morning after the actual clash', () => {
    const orderedAt = Date.UTC(2026, 11, 1, 15);
    const clock = { startsAt: orderedAt, speed: 1 };
    const first = planDailyClash(orderedAt, clock);
    const delayed = planDailyClash(orderedAt, clock, first.arrivesAt + 1);
    expect(planDailyClash(orderedAt, clock, first.arrivesAt)).toEqual(first);
    expect(delayed).toEqual({
      warnAt: orderedAt,
      arrivesAt: first.arrivesAt + 24 * 3600000,
      returnsAt: first.returnsAt + 24 * 3600000,
    });
  });
});
