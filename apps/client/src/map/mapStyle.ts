import { Delaunay } from 'd3-delaunay';
import type { TerrainId } from '@mamalik/shared';
import type { MapRegion } from '../api.ts';

/** Distinct, colour-blind-friendlier owner colours. Index is stable per kingdom id within a map. */
const OWNER_COLOURS = [
  0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x42d4f4, 0xf032e6, 0xbfef45, 0xfabed4, 0x469990,
  0xdcbeff, 0x9a6324, 0x800000, 0xaaffc3, 0x808000, 0x000075,
] as const;

export const NEUTRAL_COLOUR = 0x6b7280;
export const MY_RING_COLOUR = 0xfacc15;

/** Colour per owning kingdom, assigned in sorted-id order so every viewer sees the same colours. */
export function ownerColours(regions: readonly MapRegion[]): Map<string, number> {
  const ids = [...new Set(regions.flatMap((r) => (r.ownerKingdomId ? [r.ownerKingdomId] : [])))].sort();
  return new Map(ids.map((id, i) => [id, OWNER_COLOURS[i % OWNER_COLOURS.length] as number]));
}

export function regionColour(region: MapRegion, colours: ReadonlyMap<string, number>): number {
  return (region.ownerKingdomId && colours.get(region.ownerKingdomId)) || NEUTRAL_COLOUR;
}

/** Map 0..1 layout coordinates to pixels inside a square canvas with a margin. */
export function toPixels(
  region: Pick<MapRegion, 'x' | 'y'>,
  size: number,
  margin = 28,
): { x: number; y: number } {
  const inner = size - margin * 2;
  return { x: margin + region.x * inner, y: margin + region.y * inner };
}

export const SEA_COLOUR = 0x16425b;
export const BEACH_COLOUR = 0xe8d9a8;

/** Painted-map land colours per terrain. */
export const TERRAIN_FILL: Readonly<Record<TerrainId, number>> = {
  plains: 0xc3d17f,
  forest: 0x5b8c51,
  mountain: 0x9b968f,
  river: 0x7fc0dc,
  gold_mine: 0xe3bd52,
  pasture: 0xa6d68f,
  ruins: 0xb39772,
  great_citadel: 0xd4ab4f,
};

export const TERRAIN_ICON: Readonly<Record<TerrainId, string>> = {
  plains: '🌾',
  forest: '🌲',
  mountain: '⛰️',
  river: '🌊',
  gold_mine: '💰',
  pasture: '🐎',
  ruins: '🏚️',
  great_citadel: '🏰',
};

export type Point = [number, number];

export interface MapGeometry {
  /** World radius in pixels; everything is clipped to this circle. */
  readonly radius: number;
  readonly centres: readonly Point[];
  /** One closed polygon per region (same index as the input), clipped to the world circle. */
  readonly cells: readonly (readonly Point[])[];
  /** Index of the region whose territory contains the point, or null outside the world. */
  readonly regionAt: (x: number, y: number) => number | null;
}

/**
 * Turns region positions into touching territories (a Voronoi diagram) clipped to a round island,
 * so the map reads as land instead of dots.
 */
export function buildGeometry(regions: readonly Pick<MapRegion, 'x' | 'y'>[], size: number): MapGeometry {
  const margin = size * 0.08;
  const radius = size / 2 - 4;
  const cx = size / 2;
  const centres: Point[] = regions.map((r) => {
    const p = toPixels(r, size, margin);
    return [p.x, p.y];
  });
  const delaunay = Delaunay.from(centres as Point[]);
  const voronoi = delaunay.voronoi([0, 0, size, size]);

  const clamp = ([x, y]: Point): Point => {
    const d = Math.hypot(x - cx, y - cx);
    return d <= radius ? [x, y] : [cx + ((x - cx) * radius) / d, cx + ((y - cx) * radius) / d];
  };
  const cells = centres.map((_, i) => {
    const poly = voronoi.cellPolygon(i) ?? [];
    const out: Point[] = [];
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, ay] = poly[k] as Point;
      const [bx, by] = poly[k + 1] as Point;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
      for (let s = 0; s < steps; s++)
        out.push(clamp([ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps]));
    }
    return out;
  });

  return {
    radius,
    centres,
    cells,
    regionAt: (x, y) =>
      centres.length > 0 && Math.hypot(x - cx, y - cx) <= radius ? delaunay.find(x, y) : null,
  };
}

/** Pull a polygon towards its centre so borders can be drawn inside the territory. */
export function inset(poly: readonly Point[], centre: Point, factor: number): Point[] {
  return poly.map(([x, y]) => [centre[0] + (x - centre[0]) * factor, centre[1] + (y - centre[1]) * factor]);
}
