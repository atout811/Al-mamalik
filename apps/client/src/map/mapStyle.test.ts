import { describe, expect, it } from 'vitest';
import type { MapRegion } from '../api.ts';
import {
  buildGeometry,
  inset,
  NEUTRAL_COLOUR,
  ownerColours,
  pointInPolygon,
  regionColour,
  scatter,
  toPixels,
  wobble,
  type Point,
} from './mapStyle.ts';

const region = (id: string, owner: string | null): MapRegion => ({
  id,
  name: id,
  terrain: 'plains',
  x: 0.5,
  y: 0.5,
  ownerKingdomId: owner,
  ownerName: owner,
  isCapital: false,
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

  it('keeps the wavy coast inside the stated radius', () => {
    const g = buildGeometry(regions, 400);
    for (const [x, y] of g.coast) expect(Math.hypot(x - 200, y - 200)).toBeLessThanOrEqual(g.radius + 0.001);
  });
});

describe('decoration helpers', () => {
  const square: Point[] = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ];

  it('tests points against a polygon', () => {
    expect(pointInPolygon([50, 50], square)).toBe(true);
    expect(pointInPolygon([150, 50], square)).toBe(false);
  });

  it('scatters the same spots for the same seed, inside the cell and away from the centre', () => {
    const a = scatter(square, [50, 50], 4, 'r1', 12);
    expect(a).toEqual(scatter(square, [50, 50], 4, 'r1', 12));
    expect(a.length).toBeGreaterThan(0);
    for (const p of a) {
      expect(pointInPolygon(p, square)).toBe(true);
      expect(Math.hypot(p[0] - 50, p[1] - 50)).toBeGreaterThanOrEqual(12);
    }
  });

  it('wobbles a point the same way every time, and only a little', () => {
    const p = wobble([12.3, 45.6], 2);
    expect(p).toEqual(wobble([12.3, 45.6], 2));
    expect(Math.abs(p[0] - 12.3)).toBeLessThanOrEqual(1);
  });
});
