/**
 * Pure geometry for the season map (step 3): world size from the region count, region centres, Voronoi
 * territories clipped to a round island with a gently wavy coast, and the region under a point. The server's
 * roads are the Delaunay graph of the same centres, so borders and roads always agree.
 */
import { Delaunay } from 'd3-delaunay';
import { KINGDOMS_MAP, kingdomsCoast } from '@mamalik/shared';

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

export interface Coast {
  readonly line: readonly Pt[];
  /** A point inside, from which the whole outline can be seen. */
  readonly centre: Pt;
  /** The water is on the side of `centre` (the shore of the castle's lake). */
  readonly inward?: true;
}

/** A road over the sea between the shores of regions `a` and `b`. */
export interface Bridge {
  readonly a: number;
  readonly b: number;
  readonly from: Pt;
  readonly to: Pt;
}

export interface SeasonGeometry {
  /** World is a square of this many units. */
  readonly size: number;
  readonly centre: Pt;
  /** Coast radius at an angle. */
  readonly coastAt: (angle: number) => number;
  /** The outline of every land: one on most maps, one per island on the islands map. */
  readonly coasts: readonly Coast[];
  readonly centres: readonly Pt[];
  readonly cells: readonly (readonly Pt[])[];
  /** Index of the region whose territory holds the point, or null at sea. */
  readonly regionAt: (x: number, y: number) => number | null;
  /** Width and height of the land, for the far view. Absent on the round map (it fills the world square). */
  readonly land?: { readonly w: number; readonly h: number };
  /** Prototype "kingdoms" map: curved borders, headlands and bays, painted ridges. */
  readonly kingdoms?: true;
  /** Districts map: dressed as the royal garden (`gardenPlan.ts`). */
  readonly garden?: { readonly lake: { readonly centre: Pt; readonly rx: number; readonly ry: number } };
  /** On the islands and districts maps. */
  readonly bridges?: readonly Bridge[];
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
    coasts: [{ line: coast, centre: [c, c] }],
    centres,
    cells,
    regionAt: (x, y) =>
      centres.length && Math.hypot(x - c, y - c) <= coastAt(Math.atan2(y - c, x - c))
        ? delaunay.find(x, y)
        : null,
  };
}

/** Area centre of a polygon; null when it has no area. */
export function centroid(poly: readonly Pt[]): Pt | null {
  let a = 0;
  let x = 0;
  let y = 0;
  poly.forEach(([px, py], i) => {
    const [qx, qy] = poly[(i + 1) % poly.length] as Pt;
    const f = px * qy - qx * py;
    a += f;
    x += (px + qx) * f;
    y += (py + qy) * f;
  });
  return Math.abs(a) < 1 ? null : [x / (3 * a), y / (3 * a)];
}

/** Move a stretch of a cell's outline `d` units into the cell (cells run in one direction, `turn` = its sign). */
export function offsetInward(run: readonly Pt[], closed: boolean, turn: number, d: number): Pt[] {
  const n = run.length;
  return run.map(([x, y], i) => {
    // The direction over a few neighbours, so a corner is rounded instead of crossing itself.
    let dx = 0;
    let dy = 0;
    for (let k = 1; k <= 3; k++) {
      const a = run[closed ? (i - k + n) % n : Math.max(0, i - k)] as Pt;
      const b = run[closed ? (i + k) % n : Math.min(n - 1, i + k)] as Pt;
      dx += b[0] - a[0];
      dy += b[1] - a[1];
    }
    const l = Math.hypot(dx, dy) || 1;
    return [x - (dy / l) * d * turn, y + (dx / l) * d * turn];
  });
}

/** +1 or -1: which way round a polygon's points run. */
export const turnOf = (poly: readonly Pt[]): number =>
  Math.sign(
    poly.reduce((s, [x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length] as Pt;
      return s + x * v - u * y;
    }, 0),
  ) || 1;

/** One smooth warp for a land whose regions are `step` apart, and its inverse. Borders and taps both go through it. */
export function bender(step: number, turn: number) {
  // Two gentle waves, scaled to a region: small enough that the bend never folds over itself.
  const [k1, k2] = [(2 * Math.PI) / (1.35 * step), (2 * Math.PI) / (0.52 * step)];
  const [a1, a2] = [0.07 * step, 0.02 * step];
  const bend = ([x, y]: Pt): Pt => [
    x + a1 * Math.sin(k1 * y + turn * 3) + a2 * Math.sin(k2 * y + k1 * x + 1.7),
    y + a1 * Math.sin(k1 * x + turn * 5 + 2) + a2 * Math.sin(k2 * x - k1 * y + 4.1),
  ];
  const unbend = (q: Pt): Pt => {
    let p = q;
    for (let i = 0; i < 12; i++) {
      const b = bend(p);
      p = [p[0] + q[0] - b[0], p[1] + q[1] - b[1]];
    }
    return p;
  };
  return { bend, unbend };
}

/** Voronoi cells of `unit` cut by a coast (`shore` = its radius at an angle), as world outlines. */
export function landCells(
  delaunay: Delaunay<Pt>,
  unit: readonly Pt[],
  shore: (angle: number) => number,
  world: (p: Pt) => Pt,
  step: number,
): Pt[][] {
  const clamp = ([x, y]: Pt): Pt => {
    const d = Math.hypot(x, y);
    const r = shore(Math.atan2(y, x));
    return d <= r ? [x, y] : [(x * r) / d, (y * r) / d];
  };
  const voronoi = delaunay.voronoi([-1.2, -1.2, 1.2, 1.2]);
  return unit.map((_, i) => {
    const poly = voronoi.cellPolygon(i) ?? [];
    const out: Pt[] = [];
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, ay] = poly[k] as Pt;
      const [bx, by] = poly[k + 1] as Pt;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (step / 18)));
      for (let s = 0; s < n; s++) {
        const p: Pt = [ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n];
        const q = clamp(p);
        // An edge that runs out at sea lands on a neighbour's shore: that stretch is not this region's.
        if ((q[0] !== p[0] || q[1] !== p[1]) && delaunay.find(q[0], q[1]) !== i) continue;
        out.push(world(q));
      }
    }
    return out;
  });
}

/** Regions of the kingdoms map are drawn this much larger: a few big places instead of many small ones. */
const KINGDOMS_SPACING = 1.45;
/** Three wide wedges, or 15 and more narrow ones, leave thin regions: those worlds are larger, so every region keeps
 * room for its buildings and name. */
const kingdomsGrowth = (players: number): number =>
  players < 4 ? 1.3 : 1 + 0.025 * Math.max(0, players - 14);
/** Phones are tall: the land is this much narrower than it is high. */
const KINGDOMS_NARROW = 0.8;

/**
 * Prototype "kingdoms and passes" geometry. The same Voronoi land as the round map, cut by a coast with a headland
 * at every capital, then bent by one smooth warp. Borders, centres and taps go through the same warp, so two
 * neighbours still share exactly the same border points.
 */
export function buildKingdomsGeometry(
  points: readonly { x: number; y: number; isCapital?: boolean }[],
): SeasonGeometry {
  const players = (points.length - 1) / KINGDOMS_MAP.regionsPerPlayer;
  const size = Math.round(worldSize(points.length) * KINGDOMS_SPACING * kingdomsGrowth(players));
  const c = size / 2;
  const R = size * DRAW_RADIUS;
  const unit = points.map((p): Pt => [(p.x - 0.5) / DRAW_RADIUS, (p.y - 0.5) / DRAW_RADIUS]);
  const cap = unit[points.findIndex((p) => p.isCapital)] ?? [1, 0];
  const turn = Math.atan2(cap[1], cap[0]);
  const step = Math.sqrt(Math.PI / Math.max(1, points.length));
  const { bend, unbend } = bender(step, turn);
  const world = (p: Pt): Pt => {
    const [x, y] = bend(p);
    return [c + x * R * KINGDOMS_NARROW, c + y * R];
  };
  const shore = (a: number) =>
    kingdomsCoast(players, a - turn) * (0.97 + 0.02 * Math.sin(7 * a + turn) + 0.012 * Math.sin(17 * a + 2));
  const delaunay = Delaunay.from(unit);
  const cells = landCells(delaunay, unit, shore, world, step);
  const coast: Pt[] = [];
  for (let k = 0; k < 480; k++) {
    const a = (k / 480) * Math.PI * 2;
    coast.push(world([Math.cos(a) * shore(a), Math.sin(a) * shore(a)]));
  }
  const coastAt = (a: number) => {
    // The coast point nearest to this heading; 480 points keep it within half a degree.
    let best = R;
    let off = Infinity;
    for (const [x, y] of coast) {
      const d = Math.abs(
        Math.atan2(Math.sin(Math.atan2(y - c, x - c) - a), Math.cos(Math.atan2(y - c, x - c) - a)),
      );
      if (d < off) {
        off = d;
        best = Math.hypot(x - c, y - c);
      }
    }
    return best;
  };
  return {
    size,
    centre: [c, c],
    coastAt,
    coasts: [{ line: coast, centre: [c, c] }],
    // Buildings stand in the middle of the land as drawn, not on the point that generated it.
    centres: cells.map((cell, i) => centroid(cell) ?? world(unit[i] as Pt)),
    cells,
    regionAt: (x, y) => {
      const p = unbend([(x - c) / (R * KINGDOMS_NARROW), (y - c) / R]);
      return unit.length && Math.hypot(p[0], p[1]) <= shore(Math.atan2(p[1], p[0]))
        ? delaunay.find(p[0], p[1])
        : null;
    },
    land: { w: 2 * R * KINGDOMS_NARROW, h: 2 * R },
    kingdoms: true,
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

/** Tries to seat the names of a full room, with whole names and then with short ones. */
const ROUNDS = 8;

/** Spots in rows of one label height, outwards first (open sea), then over the land. */
function stepsFrom(lab: LabelBox, w: number, [cx, cy]: Pt): [number, number][] {
  const d = Math.hypot(lab.x - cx, lab.y - cy) || 1;
  const [ux, uy] = [(lab.x - cx) / d, (lab.y - cy) / d];
  const out: [number, number][] = [];
  for (let row = 1; row <= 6; row++)
    for (const side of [1, -1])
      for (const shift of [0, -0.3, 0.3, -0.6, 0.6]) {
        const reach = side * (12 + row * (lab.h / 2 + 4));
        out.push([lab.x + ux * (reach + side * Math.abs(ux) * w * 0.4) + shift * w, lab.y - 8 + uy * reach]);
      }
  return out;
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
  /** Many kingdoms: keep off every flag, and step away from or towards this point until there is room. */
  around: Pt | null = null,
  /** Screen boxes no chip may cover (the castle and the towers). */
  keep: readonly { l: number; r: number; t: number; b: number }[] = [],
): PlacedLabel[] {
  const placed = [
    ...keep,
    ...(around ? labels.map(({ x, y }) => ({ l: x - 5, r: x + 17, t: y - 24, b: y + 3 })) : []),
  ];
  const fits = (x: number, y: number, w: number, h: number) => {
    const box = { l: x - w / 2 - gap, r: x + w / 2 + gap, t: y - h / 2 - gap, b: y + h / 2 + gap };
    if (box.l < 0 || box.r > view.w || box.t < view.top || box.b > view.h - view.bottom) return null;
    return placed.some((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t) ? null : box;
  };
  const start = placed.length;
  const place = (lab: LabelBox & { compactW: number }, short = false): PlacedLabel => {
    const spots = (w: number): [number, number][] => [
      [lab.x, lab.y + lab.h / 2 + 6],
      [lab.x, lab.y - lift - lab.h / 2],
      [lab.x - w / 2 - 14, lab.y - 6],
      [lab.x + w / 2 + 14, lab.y - 6],
      ...(around ? stepsFrom(lab, w, around) : []),
    ];
    const sizes = [
      [false, lab.w],
      [true, lab.compactW],
    ] as const;
    // In a full room a short name beside its flag beats the whole name far from it.
    const near = around ? 14 : Infinity;
    const tries = sizes
      .slice(short ? 1 : 0)
      .map(([compact, w]) => ({ compact, w, at: spots(w).slice(0, near) }));
    for (const { compact, w, at } of tries) {
      for (const [x, y] of at) {
        const box = fits(x, y, w, lab.h);
        if (box) {
          placed.push(box);
          return { x, y, compact };
        }
      }
    }
    if (around) {
      // Nothing free beside the flag: the nearest free place on the screen, so no name ever covers another.
      let best: { x: number; y: number; box: NonNullable<ReturnType<typeof fits>> } | null = null;
      let least = Infinity;
      for (let y = view.top + lab.h; y < view.h - view.bottom; y += 8)
        for (let x = lab.compactW / 2 + gap; x < view.w; x += 8) {
          const d = Math.hypot(x - lab.x, y - lab.y);
          const box = d < least ? fits(x, y, lab.compactW, lab.h) : null;
          if (box) [least, best] = [d, { x, y, box }];
        }
      if (best) {
        placed.push(best.box);
        return { x: best.x, y: best.y, compact: true };
      }
    }
    const [x, y] = spots(lab.compactW)[0] as [number, number];
    return { x: Math.min(view.w - lab.compactW / 2, Math.max(lab.compactW / 2, x)), y, compact: true };
  };
  // None yet: zoomed out while the map was still being painted.
  if (!around || !labels.length) return labels.map((lab) => place(lab));
  // A full room: whoever ended up far from their flag chooses first next time. Keep the best of a few rounds.
  const first = labels.map((_, i) => i);
  let order = first;
  let best: PlacedLabel[] = [];
  let least = Infinity;
  for (let round = 0; round < 2 * ROUNDS; round++) {
    // The second half uses short names only: they win when whole names push someone off their land.
    if (round === ROUNDS) order = first;
    placed.length = start;
    const got: PlacedLabel[] = [];
    for (const i of order) got[i] = place(labels[i] as (typeof labels)[number], round >= ROUNDS);
    const away = got.map((p, i) => Math.hypot(p.x - (labels[i]?.x ?? 0), p.y - (labels[i]?.y ?? 0)));
    const cost = away.reduce((sum, d) => sum + d * d, 0) + got.filter((p) => p.compact).length * 600;
    if (cost < least) [least, best] = [cost, got];
    const worst = away.indexOf(Math.max(...away));
    order = [worst, ...order.filter((i) => i !== worst)];
  }
  return best;
}
