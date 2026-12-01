/**
 * Pure geometry for the season map (step 3): world size from the region count, region centres, Voronoi
 * territories clipped to a round island with a gently wavy coast, and the region under a point. The server's
 * roads are the Delaunay graph of the same centres, so borders and roads always agree.
 */
import { Delaunay } from 'd3-delaunay';

export type Pt = [number, number];

/** World units between neighbouring region centres; the world grows with the map so regions keep this size. */
export const REGION_SPACING = 160;
/** The generator's land disk radius in 0..1 drawing space (MAPGEN.layout.drawRadius). */
const DRAW_RADIUS = 0.46;
const WOBBLE = [
  [3, 0.7, 0.018],
  [5, 2.1, 0.012],
  [11, 0.3, 0.006],
] as const;

export interface SeasonGeometry {
  /** World is a square of this many units. */
  readonly size: number;
  readonly centre: Pt;
  /** Coast radius at an angle. */
  readonly coastAt: (angle: number) => number;
  readonly coast: readonly Pt[];
  readonly centres: readonly Pt[];
  readonly cells: readonly (readonly Pt[])[];
  /** Index of the region whose territory holds the point, or null at sea. */
  readonly regionAt: (x: number, y: number) => number | null;
}

/** World size for a map of `count` regions: keeps neighbouring centres about REGION_SPACING apart. */
export function worldSize(count: number): number {
  // Regions fill a disk of radius DRAW_RADIUS·size; spacing ≈ that radius · 1.07 · sqrt(π / count).
  return Math.round(REGION_SPACING / (DRAW_RADIUS * 1.07 * Math.sqrt(Math.PI / Math.max(1, count))));
}

export function buildSeasonGeometry(points: readonly { x: number; y: number }[]): SeasonGeometry {
  const size = worldSize(points.length);
  const c = size / 2;
  const base = size * DRAW_RADIUS;
  const coastAt = (a: number) =>
    base * (1 + WOBBLE.reduce((s, [f, p, amp]) => s + amp * Math.sin(f * a + p), 0));
  const centres: Pt[] = points.map((p) => [p.x * size, p.y * size]);
  const delaunay = Delaunay.from(centres);
  const voronoi = delaunay.voronoi([0, 0, size, size]);
  const clamp = ([x, y]: Pt): Pt => {
    const d = Math.hypot(x - c, y - c);
    const r = coastAt(Math.atan2(y - c, x - c));
    return d <= r ? [x, y] : [c + ((x - c) * r) / d, c + ((y - c) * r) / d];
  };
  const step = size / 140;
  const cells = centres.map((_, i) => {
    const poly = voronoi.cellPolygon(i) ?? [];
    const out: Pt[] = [];
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, ay] = poly[k] as Pt;
      const [bx, by] = poly[k + 1] as Pt;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
      for (let s = 0; s < n; s++) out.push(clamp([ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n]));
    }
    return out;
  });
  const coast: Pt[] = [];
  for (let k = 0; k < 240; k++) {
    const a = (k / 240) * Math.PI * 2;
    const r = coastAt(a);
    coast.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
  }
  return {
    size,
    centre: [c, c],
    coastAt,
    coast,
    centres,
    cells,
    regionAt: (x, y) =>
      centres.length && Math.hypot(x - c, y - c) <= coastAt(Math.atan2(y - c, x - c))
        ? delaunay.find(x, y)
        : null,
  };
}

/** Pull a polygon towards a point (borders drawn just inside the territory). */
export function inset(poly: readonly Pt[], centre: Pt, factor: number): Pt[] {
  return poly.map(([x, y]) => [centre[0] + (x - centre[0]) * factor, centre[1] + (y - centre[1]) * factor]);
}

export function pointInPolygon([x, y]: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as Pt;
    const [xj, yj] = poly[j] as Pt;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from the centre to the nearest edge of its territory (how much room the region has). */
export function innerRadius(cell: readonly Pt[], centre: Pt): number {
  let best = Infinity;
  for (let i = 0; i < cell.length; i++) {
    const a = cell[i] as Pt;
    const b = cell[(i + 1) % cell.length] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((centre[0] - a[0]) * dx + (centre[1] - a[1]) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(centre[0] - (a[0] + t * dx), centre[1] - (a[1] + t * dy)));
  }
  return best;
}

// ------------------------------------------------------------------ screen labels

export interface LabelBox {
  /** Anchor in screen px (the capital's flag foot). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLabel {
  /** Centre of the chip in screen px. */
  x: number;
  y: number;
  /** Fell back to the short form (could not fit the full chip anywhere). */
  compact: boolean;
}

/**
 * Greedy chip placement for the far zoom: each label tries below its anchor, then above, then the sides;
 * the first spot that overlaps no placed chip and stays inside the view wins. Labels that find none use
 * their compact size (`compactW`) at the first spot that fits, or below as a last resort. Order matters:
 * earlier labels (yours first) get the best spots.
 */
export function placeLabels(
  labels: readonly (LabelBox & { compactW: number })[],
  view: { w: number; h: number; top: number; bottom: number },
  gap = 4,
  lift = 30,
): PlacedLabel[] {
  const placed: { l: number; r: number; t: number; b: number }[] = [];
  const fits = (x: number, y: number, w: number, h: number) => {
    const box = { l: x - w / 2 - gap, r: x + w / 2 + gap, t: y - h / 2 - gap, b: y + h / 2 + gap };
    if (box.l < 0 || box.r > view.w || box.t < view.top || box.b > view.h - view.bottom) return null;
    return placed.some((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t) ? null : box;
  };
  return labels.map((lab) => {
    const spots = (w: number): [number, number][] => [
      [lab.x, lab.y + lab.h / 2 + 6],
      [lab.x, lab.y - lift - lab.h / 2],
      [lab.x - w / 2 - 14, lab.y - 6],
      [lab.x + w / 2 + 14, lab.y - 6],
    ];
    for (const [compact, w] of [
      [false, lab.w],
      [true, lab.compactW],
    ] as const) {
      for (const [x, y] of spots(w)) {
        const box = fits(x, y, w, lab.h);
        if (box) {
          placed.push(box);
          return { x, y, compact };
        }
      }
    }
    const [x, y] = spots(lab.compactW)[0] as [number, number];
    return { x: Math.min(view.w - lab.compactW / 2, Math.max(lab.compactW / 2, x)), y, compact: true };
  });
}
