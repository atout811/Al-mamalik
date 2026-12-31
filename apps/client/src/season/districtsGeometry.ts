/**
 * "Districts" geometry: one of the finished drawings (`DistrictLayout`), turned over the way the season drew it. Rivers
 * part the districts, and the castle stands on an island in the lake where they meet. Every border, coast and tap goes
 * through the same bend, so they always agree.
 */
import { Delaunay } from 'd3-delaunay';
import { DISTRICTS_MAP, districtLayout, type MapDistricts } from '@mamalik/shared';
import {
  bender,
  centroid,
  pointInPolygon,
  type Bridge,
  type Pt,
  type SeasonGeometry,
} from './mapGeometry.ts';

const { lake: LAKE, isle: ISLE } = DISTRICTS_MAP;
/** World units between the points of a drawn line. */
const FINE = 13;
/** Size and direction of the bend that keeps borders from being straight. */
const BEND = { step: 165, turn: 1.3 };

/** A bridge's foot stands this far inland (on the castle's side of the shore when it leads there). */
const FOOT = 6;
/** The point `d` units behind `p`, seen from `q`. */
const beyond = (p: Pt, q: Pt, d: number): Pt => {
  const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
  return [p[0] + ((p[0] - q[0]) / l) * d, p[1] + ((p[1] - q[1]) / l) * d];
};

/** The part of `subject` inside the convex ring `cell` (first point repeated at the end). */
function clip(subject: readonly Pt[], cell: readonly Pt[], inside: Pt): Pt[] {
  let out = [...subject];
  for (let i = 0; i + 1 < cell.length; i++) {
    const [a, b] = [cell[i] as Pt, cell[i + 1] as Pt];
    const side = (p: Pt) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const sign = Math.sign(side(inside));
    const next: Pt[] = [];
    out.forEach((p, k) => {
      const q = out[(k + 1) % out.length] as Pt;
      const [dp, dq] = [side(p) * sign, side(q) * sign];
      if (dp >= 0) next.push(p);
      if (dp >= 0 !== dq >= 0) {
        const t = dp / (dp - dq);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    out = next;
  }
  return out;
}

const fine = (ring: readonly Pt[]): Pt[] =>
  ring.flatMap((a, k) => {
    const b = ring[(k + 1) % ring.length] as Pt;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / FINE));
    return Array.from({ length: n }, (_, s): Pt => [
      a[0] + ((b[0] - a[0]) * s) / n,
      a[1] + ((b[1] - a[1]) * s) / n,
    ]);
  });

export function buildDistrictsGeometry(
  regions: readonly { readonly id: string }[],
  plan: MapDistricts<string>,
): SeasonGeometry {
  const layout = districtLayout(plan.players);
  const { size } = layout;
  const c = size / 2;
  const [fx, fy] = plan.flip;
  const turned = ([x, y]: readonly [number, number]): Pt => [fx ? size - x : x, fy ? size - y : y];
  // Turned over once, a ring runs the other way round; keep them all running the same way.
  const ring = (line: readonly (readonly [number, number])[]) => {
    const out = line.map(turned);
    return fx === fy ? out : out.reverse();
  };
  const { bend, unbend } = bender(BEND.step, BEND.turn);
  const world = ([x, y]: Pt): Pt => {
    const b = bend([x - c, y - c]);
    return [b[0] + c, b[1] + c];
  };
  const flat = ([x, y]: Pt): Pt => {
    const b = unbend([x - c, y - c]);
    return [b[0] + c, b[1] + c];
  };
  const pond = ({ x, y }: { x: number; y: number }): Pt[] =>
    Array.from({ length: 160 }, (_, k) => {
      const a = (k / 160) * Math.PI * 2;
      const f = 1 + 0.02 * Math.sin(3 * a + 1);
      return [c + Math.cos(a) * x * f, c + Math.sin(a) * y * f];
    });
  const inLake = ([x, y]: Pt, k = 1) => Math.hypot((x - c) / (LAKE.x * k), (y - c) / (LAKE.y * k)) < 1;
  const lakeTurn = ([x, y]: Pt) => Math.atan2((y - c) / LAKE.y, (x - c) / LAKE.x);
  /** A land beside the lake ends at its shore: walk along the rim instead of through the water. */
  const dry = (cell: readonly Pt[]): Pt[] => {
    const first = cell.findIndex((p, k) => !inLake(p) && inLake(cell[(k + 1) % cell.length] as Pt));
    if (first < 0) return [...cell];
    const from = [...cell.slice(first), ...cell.slice(0, first)];
    const out: Pt[] = [];
    for (let k = 0; k < from.length; k++) {
      const p = from[k] as Pt;
      if (!inLake(p)) {
        out.push(p);
        continue;
      }
      let end = k;
      while (end < from.length && inLake(from[end] as Pt)) end++;
      const a = lakeTurn(from[k - 1] as Pt);
      let t = lakeTurn(from[end % from.length] as Pt) - a;
      if (t > Math.PI) t -= Math.PI * 2;
      if (t < -Math.PI) t += Math.PI * 2;
      const n = Math.max(2, Math.ceil(Math.abs(t) / 0.07));
      for (let j = 0; j <= n; j++)
        out.push([c + Math.cos(a + (t * j) / n) * LAKE.x, c + Math.sin(a + (t * j) / n) * LAKE.y]);
      k = end - 1;
    }
    return out;
  };

  const index = new Map(regions.map((r, i) => [r.id, i]));
  /** Region index of each point of the drawing, the castle last. */
  const own = plan.regions.map((id) => index.get(id) ?? -1);
  const castle = index.get(plan.castle) ?? -1;
  const oneLand = layout.outlines.length === 1;
  const cells: Pt[][] = regions.map(() => []);
  const centres: Pt[] = regions.map(() => [c, c]);
  const put = (at: number, cell: readonly Pt[], centre: Pt) => {
    if (at < 0) return;
    cells[at] = cell.map(world);
    centres[at] = world(centre);
  };
  let from = 0;
  const districts = layout.outlines.map((line, d) => {
    const outline = ring(line);
    const start = from;
    from += layout.counts[d] ?? 0;
    const points = layout.points.slice(start, from).map(turned);
    const delaunay = Delaunay.from(points);
    const voronoi = delaunay.voronoi([-size, -size, 2 * size, 2 * size]);
    points.forEach((p, i) => {
      const cut = fine(clip(outline, voronoi.cellPolygon(i) ?? [], p));
      const cell = oneLand ? dry(cut) : cut;
      put(own[start + i] ?? -1, cell, centroid(cell) ?? p);
    });
    const mid: Pt = [
      points.reduce((s, p) => s + p[0], 0) / points.length,
      points.reduce((s, p) => s + p[1], 0) / points.length,
    ];
    return { outline, mid, find: (x: number, y: number) => own[start + delaunay.find(x, y)] ?? null };
  });
  put(castle, pond(ISLE), [c, c + 6]);

  const all = layout.outlines.flat();
  const wide = (k: 0 | 1) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k]));
  const centre = world([c, c]);
  return {
    size,
    centre,
    coastAt: () => wide(1) / 2,
    coasts: [
      ...districts.map(({ outline, mid }) => ({ line: fine(outline).map(world), centre: world(mid) })),
      ...(oneLand ? [{ line: pond(LAKE).reverse().map(world), centre, inward: true as const }] : []),
      { line: pond(ISLE).map(world), centre },
    ],
    centres,
    cells,
    regionAt: (x, y) => {
      const p = flat([x, y]);
      // The whole lake is the castle's, up to the feet of its bridges.
      if (inLake(p, 1.02)) return castle;
      return districts.find((d) => pointInPolygon(p, d.outline))?.find(p[0], p[1]) ?? null;
    },
    land: { w: wide(0) * 1.02, h: wide(1) * 1.02 },
    kingdoms: true,
    garden: { lake: { centre, rx: LAKE.x, ry: LAKE.y } },
    bridges: layout.bridges.map((b): Bridge => {
      const [from, to] = [turned(b.from), turned(b.to)];
      const toCastle = own[b.b] === castle;
      return {
        a: own[b.a] ?? -1,
        b: own[b.b] ?? -1,
        from: world(beyond(from, to, toCastle ? -FOOT : FOOT)),
        to: world(toCastle ? to : beyond(to, from, FOOT)),
      };
    }),
  };
}
