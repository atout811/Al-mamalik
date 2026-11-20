import { Delaunay } from 'd3-delaunay';
import { createRng, type TerrainId } from '@mamalik/shared';
import type { MapRegion } from '../api.ts';

/**
 * Owner colours as manuscript pigments (vermilion, lapis, malachite, saffron…), kept apart in hue so
 * neighbours read differently. Index is stable per kingdom id within a map.
 */
const OWNER_COLOURS = [
  0xb5361f, 0x2b4c9b, 0x3f7f4f, 0xd98a1e, 0x6d3a7a, 0x1f8a8a, 0xa8436b, 0x2c2f6b, 0x7a8a2a, 0x8a4a22,
  0x4f97c2, 0xc8603a, 0x1f5e3b, 0x8e2f5f, 0x5a2a1a, 0x555555,
] as const;

export const NEUTRAL_COLOUR = 0x8a7a62;
/** Gold leaf: marks your own land. */
export const MY_RING_COLOUR = 0xf3d77e;
export const INK = 0x3b2414;
export const GOLD = 0xd9a93f;
export const NILE = 0x2a6f97;
export const LAND_COLOUR = 0xe9d7a6;

/** Colour per owning kingdom, assigned in sorted-id order so every viewer sees the same colours. */
export function ownerColours(regions: readonly MapRegion[]): Map<string, number> {
  const ids = [...new Set(regions.flatMap((r) => (r.ownerKingdomId ? [r.ownerKingdomId] : [])))].sort();
  return new Map(ids.map((id, i) => [id, OWNER_COLOURS[i % OWNER_COLOURS.length] as number]));
}

export function regionColour(region: MapRegion, colours: ReadonlyMap<string, number>): number {
  return (region.ownerKingdomId && colours.get(region.ownerKingdomId)) || NEUTRAL_COLOUR;
}

export const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Map 0..1 layout coordinates to pixels inside a square canvas with a margin. */
export function toPixels(
  region: Pick<MapRegion, 'x' | 'y'>,
  size: number,
  margin = 28,
): { x: number; y: number } {
  const inner = size - margin * 2;
  return { x: margin + region.x * inner, y: margin + region.y * inner };
}

/** Watercolour washes per terrain, painted over the parchment. */
export const TERRAIN_FILL: Readonly<Record<TerrainId, number>> = {
  plains: 0xe3cf8f,
  forest: 0xa3b77f,
  mountain: 0xc9b08a,
  river: 0x9ec4d3,
  gold_mine: 0xe8c463,
  pasture: 0xbccb8a,
  ruins: 0xcfb894,
  great_citadel: 0xe9c978,
};

export type Point = [number, number];

export interface MapGeometry {
  readonly size: number;
  /** Largest coast radius; every territory lies inside this circle. */
  readonly radius: number;
  /** Radius of the coast at an angle (the island is not a perfect circle). */
  readonly coastAt: (angle: number) => number;
  /** The coastline as a closed polygon. */
  readonly coast: readonly Point[];
  readonly centres: readonly Point[];
  /** One closed polygon per region (same index as the input), clipped to the coast. */
  readonly cells: readonly (readonly Point[])[];
  /** Index of the region whose territory contains the point, or null outside the island. */
  readonly regionAt: (x: number, y: number) => number | null;
}

const LAND = 0.42;
const WOBBLE = [
  [3, 0.7, 0.03],
  [5, 2.1, 0.022],
  [11, 0.3, 0.012],
] as const;
const MAX_WOBBLE = WOBBLE.reduce((s, [, , a]) => s + a, 0);

/**
 * Turns region positions into touching territories (a Voronoi diagram) clipped to a round island with
 * a wavy coast, like the round world maps of the old geographers.
 */
export function buildGeometry(regions: readonly Pick<MapRegion, 'x' | 'y'>[], size: number): MapGeometry {
  const margin = size * 0.12;
  const base = size * LAND;
  const cx = size / 2;
  const coastAt = (a: number) =>
    base * (1 + WOBBLE.reduce((s, [f, p, amp]) => s + amp * Math.sin(f * a + p), 0));
  const centres: Point[] = regions.map((r) => {
    const p = toPixels(r, size, margin);
    return [p.x, p.y];
  });
  const delaunay = Delaunay.from(centres as Point[]);
  const voronoi = delaunay.voronoi([0, 0, size, size]);

  const clamp = ([x, y]: Point): Point => {
    const d = Math.hypot(x - cx, y - cx);
    const r = coastAt(Math.atan2(y - cx, x - cx));
    return d <= r ? [x, y] : [cx + ((x - cx) * r) / d, cx + ((y - cx) * r) / d];
  };
  const step = size / 120;
  const cells = centres.map((_, i) => {
    const poly = voronoi.cellPolygon(i) ?? [];
    const out: Point[] = [];
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, ay] = poly[k] as Point;
      const [bx, by] = poly[k + 1] as Point;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
      for (let s = 0; s < steps; s++)
        out.push(clamp([ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps]));
    }
    return out;
  });
  const coast: Point[] = [];
  for (let k = 0; k < 360; k++) {
    const a = (k / 360) * Math.PI * 2;
    const r = coastAt(a);
    coast.push([cx + Math.cos(a) * r, cx + Math.sin(a) * r]);
  }

  return {
    size,
    radius: base * (1 + MAX_WOBBLE),
    coastAt,
    coast,
    centres,
    cells,
    regionAt: (x, y) =>
      centres.length > 0 && Math.hypot(x - cx, y - cx) <= coastAt(Math.atan2(y - cx, x - cx))
        ? delaunay.find(x, y)
        : null,
  };
}

/** Pull a polygon towards its centre so borders can be drawn inside the territory. */
export function inset(poly: readonly Point[], centre: Point, factor: number): Point[] {
  return poly.map(([x, y]) => [centre[0] + (x - centre[0]) * factor, centre[1] + (y - centre[1]) * factor]);
}

export function pointInPolygon([x, y]: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as Point;
    const [xj, yj] = poly[j] as Point;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Up to `count` decoration spots inside a territory, away from its centre (where the castle, banner
 * and name go). Same seed, same spots, so the map looks the same for everyone, every time.
 */
export function scatter(
  cell: readonly Point[],
  centre: Point,
  count: number,
  seed: string,
  keepOut: number,
): Point[] {
  const rng = createRng(seed);
  const shrunk = inset(cell, centre, 0.78);
  let reach = 0;
  for (const [x, y] of shrunk) reach = Math.max(reach, Math.hypot(x - centre[0], y - centre[1]));
  const out: Point[] = [];
  for (let tries = 0; tries < count * 20 && out.length < count; tries++) {
    const a = rng.next() * Math.PI * 2;
    const d = keepOut + rng.next() * Math.max(0, reach - keepOut);
    const p: Point = [centre[0] + Math.cos(a) * d, centre[1] + Math.sin(a) * d];
    if (!pointInPolygon(p, shrunk)) continue;
    if (out.some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < keepOut * 0.7)) continue;
    out.push(p);
  }
  // Draw back to front so lower items overlap higher ones.
  return out.sort((a, b) => a[1] - b[1]);
}

/** A small, stable wobble for hand-drawn ink lines. Same point, same wobble, from either side of a border. */
export function wobble([x, y]: Point, amount: number): Point {
  const n = (k: number) => {
    const v = Math.sin(Math.round(x * 10) * 12.9898 + Math.round(y * 10) * 78.233 + k) * 43758.5453;
    return v - Math.floor(v) - 0.5;
  };
  return [x + n(0) * amount, y + n(1) * amount];
}
