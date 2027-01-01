/** Where her parts are on the field, however she leans or lies. No drawing here. */
export interface Lying {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Degrees: 180 lies on her back. */
  readonly roll: number;
}
type Point = { x: number; y: number };

const turned = (p: Point, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
};

/** A place on her body, given in her own measure, on the field. */
export function placeOn(her: Lying, x: number, y: number): Point {
  const p = turned({ x, y }, her.roll);
  return { x: her.x + p.x * her.size, y: her.y + p.y * her.size };
}

/** Whether this place on the field is on her: body, legs or claws. */
export function onHer(her: Lying, p: Point): boolean {
  const d = turned({ x: (p.x - her.x) / her.size, y: (p.y - her.y) / her.size }, -her.roll);
  return Math.hypot(d.x / 104, (d.y - 4) / 74) <= 1 || Math.hypot(Math.abs(d.x) - 88, d.y - 74) <= 44;
}

interface Tail {
  readonly x: number;
  readonly y: number;
  readonly tip: Point;
  /** How straight it points down at the tip: 0 resting, 1 in the ground. */
  readonly strike: number;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Points of the tail from her back to the tip, as a cubic curve rising over her. */
function tailCurve(p: Tail, t: number): Point {
  const far = Math.hypot(p.tip.x - p.x, p.tip.y - p.y);
  const a = { x: p.x, y: p.y - 44 };
  const b = { x: p.x + 36 + p.strike * 60, y: p.y - 138 };
  const c = { x: p.tip.x + 10 + p.strike * 70, y: p.tip.y - 68 - p.strike * Math.min(110, far * 0.32) };
  return cubic(a, b, c, p.tip)(t);
}

/** `count` + 1 points at equal distances along the tail, so its plates never bunch up or part. */
export const tailPoints = (p: Tail, count: number): Point[] => spread((t) => tailCurve(p, t), count);

/** A cubic curve through its four points. */
export const cubic =
  (a: Point, b: Point, c: Point, d: Point) =>
  (t: number): Point => {
    const u = 1 - t;
    const at = (i: 'x' | 'y') => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i];
    return { x: at('x'), y: at('y') };
  };

/** How long the line through these points is. */
export const runOf = (points: readonly Point[]): number =>
  points.reduce((sum, p, i) => {
    const q = points[i - 1];
    return q ? sum + Math.hypot(p.x - q.x, p.y - q.y) : 0;
  }, 0);

/** `count` + 1 points at equal distances along any curve. */
export function spread(curve: (t: number) => Point, count: number): Point[] {
  const fine = Array.from({ length: 49 }, (_, i) => curve(i / 48));
  const run = [0];
  for (let i = 1; i < fine.length; i++) {
    const [a, b] = [fine[i - 1], fine[i]] as [Point, Point];
    run.push((run[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const all = run.at(-1) ?? 0;
  return Array.from({ length: count + 1 }, (_, k) => {
    const want = (all * k) / count;
    const i = Math.max(
      1,
      run.findIndex((r) => r >= want - 1e-6),
    );
    const [a, b] = [fine[i - 1], fine[i]] as [Point, Point];
    const from = run[i - 1] ?? 0;
    const t = Math.max(0, Math.min(1, (want - from) / Math.max(1e-6, (run[i] ?? 0) - from)));
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
  });
}
