import { describe, expect, it } from 'vitest';
import type { MapRegion } from '../api.ts';
import { buildGeometry, inset, NEUTRAL_COLOUR, ownerColours, regionColour, toPixels } from './mapStyle.ts';

const region = (id: string, owner: string | null): MapRegion => ({
  id,
  name: id,
  terrain: 'plains',
  x: 0.5,
  y: 0.5,
  ownerKingdomId: owner,
  ownerName: owner,
  banditTroops: owner ? 0 : 10,
});

describe('mapStyle', () => {
  it('assigns the same colours whatever order the regions arrive in', () => {
    const a = [region('r1', 'k2'), region('r2', 'k1'), region('r3', null)];
    const b = [...a].reverse();
    expect(ownerColours(a)).toEqual(ownerColours(b));
    expect(ownerColours(a).size).toBe(2);
  });

  it('colours neutral regions grey and owned ones by owner', () => {
    const owned = region('r1', 'k1');
    const neutral = region('r2', null);
    const colours = ownerColours([owned, neutral]);
    expect(regionColour(neutral, colours)).toBe(NEUTRAL_COLOUR);
    expect(regionColour(owned, colours)).not.toBe(NEUTRAL_COLOUR);
  });

  it('maps 0..1 to pixels inside the margin', () => {
    expect(toPixels({ x: 0, y: 1 }, 400, 20)).toEqual({ x: 20, y: 380 });
    expect(toPixels({ x: 0.5, y: 0.5 }, 400, 20)).toEqual({ x: 200, y: 200 });
  });
});

describe('buildGeometry', () => {
  const regions = [0.2, 0.5, 0.8].flatMap((x) => [0.2, 0.5, 0.8].map((y) => ({ x, y })));

  it('gives every region a territory inside the world circle', () => {
    const g = buildGeometry(regions, 400);
    expect(g.cells).toHaveLength(regions.length);
    for (const cell of g.cells) {
      expect(cell.length).toBeGreaterThan(2);
      for (const [x, y] of cell) expect(Math.hypot(x - 200, y - 200)).toBeLessThanOrEqual(g.radius + 0.001);
    }
  });

  it('finds the region under a point, and nothing outside the island', () => {
    const g = buildGeometry(regions, 400);
    const centre = g.centres[4] as readonly [number, number];
    expect(g.regionAt(centre[0] + 1, centre[1] + 1)).toBe(4);
    expect(g.regionAt(1, 1)).toBeNull();
  });

  it('insets a polygon towards its centre', () => {
    expect(inset([[10, 0]], [0, 0], 0.5)).toEqual([[5, 0]]);
  });
});
