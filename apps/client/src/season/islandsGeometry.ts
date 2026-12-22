/**
 * Prototype "islands and bridges" geometry: every island is a small kingdoms map with its own coast and warp, the
 * castle has an island with a cape towards each of them, and a bridge joins the two nearest shores of a sea road.
 */
import { Delaunay } from 'd3-delaunay';
import { castleCoast, isleCoast, isleLayout, islePoints, type MapIslands } from '@mamalik/shared';
import { bender, centroid, landCells, type Bridge, type Pt, type SeasonGeometry } from './mapGeometry.ts';

/** World units per island radius: the tightest region keeps about 46 units from its building to its edge. */
const ISLE_UNITS = 460;
/**
 * Warp phases by island size, one for each island in turn: the ones that leave the tightest region the most room
 * (found by trying 126 phases against four coasts each).
 */
const WARPS: Readonly<Record<number, readonly number[]>> = {
  4: [2.05, 2.3, 5.35, 1.95],
  5: [2.9, 6.1, 3.6, 1.6],
  6: [4.55, 2.75, 5.05, 4.45],
};

interface Land {
  /** Region index of each cell. */
  readonly regions: readonly number[];
  readonly cells: readonly (readonly Pt[])[];
  readonly line: readonly Pt[];
  readonly centre: Pt;
  readonly at: (x: number, y: number) => number | null;
}

const turnBy = ([x, y]: Pt, a: number): Pt => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
];
const gap = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ring = (n: number, r: (a: number) => number): Pt[] =>
  Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    return [Math.cos(a) * r(a), Math.sin(a) * r(a)];
  });

export function buildIslandsGeometry(
  regions: readonly { readonly id: string }[],
  islands: MapIslands<string>,
): SeasonGeometry {
  const size = Math.round(islands.span * ISLE_UNITS);
  const c = size / 2;
  const index = new Map(regions.map((r, i) => [r.id, i]));
  const place = (x: number, y: number): Pt => [c + x * ISLE_UNITS, c + y * ISLE_UNITS];

  const lands = islands.isles.map((isle, k): Land => {
    const m = isle.players;
    const unit = islePoints(m);
    const own = isle.regions.map((id) => index.get(id) ?? -1);
    const scale = ISLE_UNITS * isleLayout(m).scale;
    const centre = place(isle.x, isle.y);
    const step = Math.sqrt(Math.PI / unit.length);
    const { bend, unbend } = bender(step, WARPS[m]?.[k % 4] ?? 0);
    const world = (p: Pt): Pt => {
      const [x, y] = turnBy(bend(p), isle.turn);
      return [centre[0] + x * scale, centre[1] + y * scale];
    };
    const shore = (a: number) =>
      isleCoast(m, a) * (0.97 + 0.018 * Math.sin(7 * a + k) + 0.011 * Math.sin(17 * a + 2 * k));
    const delaunay = Delaunay.from(unit);
    return {
      regions: own,
      cells: landCells(delaunay, unit, shore, world, step),
      line: ring(300, shore).map(world),
      centre,
      at: (x, y) => {
        const p = unbend(turnBy([(x - centre[0]) / scale, (y - centre[1]) / scale], -isle.turn));
        return Math.hypot(...p) <= shore(Math.atan2(p[1], p[0]))
          ? (own[delaunay.find(p[0], p[1])] ?? null)
          : null;
      },
    };
  });

  const { castle } = islands;
  const middle = place(castle.x, castle.y);
  const shore = (a: number) =>
    castleCoast(castle.r, castle.arms, a) * (1 + 0.025 * Math.sin(5 * a + 1) + 0.012 * Math.sin(13 * a));
  const line = ring(220, shore).map((p): Pt => [
    middle[0] + p[0] * ISLE_UNITS,
    middle[1] + p[1] * ISLE_UNITS,
  ]);
  const keep = index.get(castle.region) ?? -1;
  lands.push({
    regions: [keep],
    cells: [line],
    line,
    centre: middle,
    at: (x, y) => {
      const [u, v] = [(x - middle[0]) / ISLE_UNITS, (y - middle[1]) / ISLE_UNITS];
      return Math.hypot(u, v) <= shore(Math.atan2(v, u)) ? keep : null;
    },
  });

  const cells: (readonly Pt[])[] = regions.map(() => []);
  const centres: Pt[] = regions.map(() => [0, 0]);
  const landOf = new Map<number, Land>();
  for (const land of lands)
    land.regions.forEach((r, i) => {
      const cell = land.cells[i] ?? [];
      cells[r] = cell;
      // The castle stands in the middle of its island, not pulled towards a cape.
      centres[r] = r === keep ? middle : (centroid(cell) ?? land.centre);
      landOf.set(r, land);
    });

  /** The part of a region's outline that is coast. */
  const beach = (r: number) => {
    const coast = landOf.get(r)?.line ?? [];
    return (cells[r] ?? []).filter((p) => coast.some((q) => gap(p, q) < 7));
  };
  /** Does the straight way from a building to a point on its shore stay on its own land? */
  const direct = (r: number, p: Pt) => {
    const [x, y] = centres[r] as Pt;
    return [0.2, 0.4, 0.6, 0.8, 0.92].every(
      (t) => landOf.get(r)?.at(x + (p[0] - x) * t, y + (p[1] - y) * t) === r,
    );
  };
  const bridges = islands.bridges.map(([ia, ib]): Bridge => {
    const [a, b] = [index.get(ia) ?? -1, index.get(ib) ?? -1];
    const [near, far] = [beach(a).filter((p) => direct(a, p)), beach(b).filter((p) => direct(b, p))];
    let best = { from: centres[a] as Pt, to: centres[b] as Pt };
    let cost = Infinity;
    for (const p of near)
      for (const q of far) {
        // Short, and straight on from one building to the other rather than from a corner of the land.
        const way = 2 * gap(p, q) + gap(centres[a] as Pt, p) + gap(q, centres[b] as Pt);
        if (way < cost) {
          cost = way;
          best = { from: p, to: q };
        }
      }
    return { a, b, ...best };
  });

  const xs = lands.flatMap((l) => l.line.map((p) => Math.abs(p[0] - c)));
  const ys = lands.flatMap((l) => l.line.map((p) => Math.abs(p[1] - c)));
  const reach = Math.max(...xs, ...ys);
  return {
    size,
    centre: middle,
    coastAt: () => reach,
    coasts: lands.map(({ line, centre }) => ({ line, centre })),
    centres,
    cells,
    regionAt: (x, y) => {
      for (const land of lands) {
        const at = land.at(x, y);
        if (at !== null) return at;
      }
      return null;
    },
    land: { w: 2 * Math.max(...xs), h: 2 * Math.max(...ys) },
    kingdoms: true,
    bridges,
  };
}
