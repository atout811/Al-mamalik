import { Delaunay } from 'd3-delaunay';
import { createRng, marchProgress, type TerrainId } from '@mamalik/shared';
import type { MapRegion, MapView } from '../api.ts';
import { clamp01, mix, pigment, rulerPigments } from '../ui/sceneArt.ts';

export const NEUTRAL_COLOUR = pigment.ash;
export type MapConflict = 'contested' | 'siege';
export type Fog = { kind: 'visible' } | { kind: 'unseen' } | { kind: 'last-seen'; seenAt: number };
export type RegionSnapshot = Pick<
  MapRegion,
  'name' | 'terrain' | 'ownerKingdomId' | 'ownerName' | 'isCapital' | 'banditTroops' | 'sites' | 'fortLevel'
>;
export type RegionVision =
  | { kind: 'visible'; conflict?: MapConflict }
  | { kind: 'unseen' }
  | { kind: 'last-seen'; seenAt: number; snapshot: RegionSnapshot };

export interface March {
  id: string;
  ownerKingdomId: string;
  path: readonly string[];
  departsAt: number;
  arrivesAt: number;
  /** Size of the column, when known (my own armies). */
  troops?: number;
  startFraction?: number | undefined;
  ignoreTruce?: boolean;
}

/** Interpolation for the painted marker on an already published route. */
export function marchFraction(march: Pick<March, 'departsAt' | 'arrivesAt' | 'ignoreTruce'>, now: number) {
  const elapsed = march.arrivesAt - march.departsAt;
  if (march.ignoreTruce) return elapsed > 0 ? clamp01((now - march.departsAt) / elapsed) : 0;
  return marchProgress(march.departsAt, march.arrivesAt, now);
}

export interface MapVisualFeed extends MapView {
  vision?: Readonly<Record<string, RegionVision>>;
  marches?: readonly March[];
}

interface RegionLocation {
  id: string;
  x: number;
  y: number;
}
export type AtlasRegion = RegionLocation & {
  fog: Fog;
  detail: RegionSnapshot | null;
  conflict: MapConflict | null;
};

export function regionView(
  {
    id,
    x,
    y,
    name,
    terrain,
    ownerKingdomId,
    ownerName,
    isCapital,
    banditTroops,
    sites,
    fortLevel,
  }: MapRegion,
  vision?: RegionVision,
): AtlasRegion {
  const position = { id, x, y };
  if (vision?.kind === 'unseen')
    return { ...position, fog: { kind: 'unseen' }, detail: null, conflict: null };
  if (vision?.kind === 'last-seen') {
    return {
      ...position,
      fog: { kind: 'last-seen', seenAt: vision.seenAt },
      detail: vision.snapshot,
      conflict: null,
    };
  }
  return {
    ...position,
    fog: { kind: 'visible' },
    conflict: vision?.conflict ?? null,
    detail: {
      name,
      terrain,
      ownerKingdomId,
      ownerName,
      isCapital,
      banditTroops,
      ...(fortLevel ? { fortLevel } : {}),
      ...(sites ? { sites } : {}),
    },
  };
}

export function prepareAtlas(map: MapVisualFeed) {
  const regions = map.regions.map((r) =>
    regionView(r, map.vision ? (map.vision[r.id] ?? { kind: 'unseen' }) : undefined),
  );
  const colours = ownerColours(regions.flatMap((r) => (r.detail ? [r.detail] : [])));
  const visible = new Set(regions.filter((r) => r.fog.kind === 'visible').map((r) => r.id));
  const settlements = (map.settlements ?? []).filter((claim) => visible.has(claim.regionId));
  const graph = new Map<string, Set<string>>();
  for (const { a, b } of map.edges) {
    if (!graph.has(a)) graph.set(a, new Set());
    if (!graph.has(b)) graph.set(b, new Set());
    graph.get(a)?.add(b);
    graph.get(b)?.add(a);
  }
  const marches = (map.marches ?? []).filter(
    (march) =>
      Number.isFinite(march.departsAt) &&
      Number.isFinite(march.arrivesAt) &&
      march.arrivesAt > march.departsAt &&
      march.path.length > 1 &&
      march.path.every((id, i) => {
        const prev = march.path[i - 1];
        return visible.has(id) && (prev === undefined || graph.get(prev)?.has(id));
      }),
  );
  return {
    regions,
    colours,
    marches,
    settlements,
    visible,
    edges: map.edges,
    myKingdomId: map.myKingdomId,
    season: map.season,
  };
}

export type AtlasMap = ReturnType<typeof prepareAtlas>;

/** Stable across response order. Only current observations and supplied snapshots feed the palette. */
export function ownerColours(regions: readonly Pick<MapRegion, 'ownerKingdomId'>[]): Map<string, number> {
  const ids = [...new Set(regions.flatMap((r) => (r.ownerKingdomId ? [r.ownerKingdomId] : [])))].sort();
  return new Map(ids.map((id, i) => [id, rulerPigments[i % rulerPigments.length] ?? NEUTRAL_COLOUR]));
}

export function regionColour(
  region: Pick<MapRegion, 'ownerKingdomId'>,
  colours: ReadonlyMap<string, number>,
): number {
  return (region.ownerKingdomId && colours.get(region.ownerKingdomId)) || NEUTRAL_COLOUR;
}

/** Map 0..1 layout coordinates to pixels inside a square canvas with a margin. */
export function toPixels(region: Pick<MapRegion, 'x' | 'y'>, size: number, margin = 28) {
  const inner = size - margin * 2;
  return { x: margin + region.x * inner, y: margin + region.y * inner };
}

type TerrainBrush = 'fields' | 'trees' | 'hills' | 'water' | 'dunes' | 'scrub' | 'mine' | 'keep';
const terrainInk: Record<TerrainId, { fill: number; shade: number; brush: TerrainBrush }> = {
  plains: { fill: pigment.fieldWash, shade: pigment.olive, brush: 'fields' },
  forest: { fill: pigment.forestWash, shade: pigment.olive, brush: 'trees' },
  mountain: { fill: pigment.hillWash, shade: pigment.wood, brush: 'hills' },
  river: { fill: pigment.riverWash, shade: pigment.water, brush: 'water' },
  gold_mine: { fill: pigment.mineWash, shade: pigment.wood, brush: 'mine' },
  pasture: { fill: pigment.pastureWash, shade: pigment.olive, brush: 'scrub' },
  ruins: { fill: pigment.duneWash, shade: pigment.adobe, brush: 'dunes' },
  great_citadel: { fill: pigment.citadelWash, shade: pigment.wood, brush: 'keep' },
};

export function territoryStyle(region: AtlasRegion, colours: ReadonlyMap<string, number>) {
  if (!region.detail) return { fill: pigment.parchment, shade: pigment.ash, border: null, brush: null };
  const ink = terrainInk[region.detail.terrain];
  const border = region.detail.ownerKingdomId ? regionColour(region.detail, colours) : null;
  if (region.fog.kind === 'last-seen') {
    return {
      fill: mix(ink.fill, pigment.ash, 0.68),
      shade: mix(ink.shade, pigment.ash, 0.72),
      border: border === null ? null : mix(border, pigment.ash, 0.63),
      brush: ink.brush,
    };
  }
  return { ...ink, border };
}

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
  shrink = 0.78,
): Point[] {
  const rng = createRng(seed);
  const shrunk = inset(cell, centre, shrink);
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
