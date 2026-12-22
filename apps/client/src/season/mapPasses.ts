/** Where the land is crossed: the border two regions share, and the road through it. */
import type { Pt, SeasonGeometry } from './mapGeometry.ts';
import { roadCurve } from './marchView.ts';

const gap = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The border regions `a` and `b` share on the kingdoms map, in order from one end to the other. */
export function sharedBorder(geo: SeasonGeometry, a: number, b: number): Pt[] {
  const other = geo.cells[b] ?? [];
  const line = (geo.cells[a] ?? []).filter((p) => other.some((q) => gap(p, q) < 0.05));
  const first = line[0];
  if (!first) return [];
  // The outline may start in the middle of the border: order the points from one end.
  const end = line.reduce((m, p) => (gap(p, first) > gap(m, first) ? p : m), first);
  return line.sort((p, q) => gap(p, end) - gap(q, end));
}

/**
 * The road between two regions. On the kingdoms map it goes through the middle of the border they share, so it
 * never cuts across a third region or over a ridge.
 */
export function mapRoad(geo: SeasonGeometry, a: number, b: number, seed: string): Pt[] {
  const from = geo.centres[a] as Pt;
  const to = geo.centres[b] as Pt;
  const border = geo.kingdoms ? sharedBorder(geo, a, b) : [];
  const pass = border[border.length >> 1];
  if (!pass) return roadCurve(from, to, seed);
  // Two arcs that meet at the pass with one heading, so there is no corner there.
  const l = gap(from, to) || 1;
  const dir: Pt = [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
  const arc = (p: Pt, c: Pt, q: Pt, n: number): Pt[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const u = 1 - t;
      return [u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]];
    });
  const [d1, d2] = [gap(from, pass) * 0.45, gap(to, pass) * 0.45];
  return [
    ...arc(from, [pass[0] - dir[0] * d1, pass[1] - dir[1] * d1], pass, 10),
    ...arc(pass, [pass[0] + dir[0] * d2, pass[1] + dir[1] * d2], to, 10).slice(1),
  ];
}
