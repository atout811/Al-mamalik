/** Shortest way for a block of soldiers round other blocks, on a coarse grid. Pure and deterministic. */
export interface RouteBox {
  readonly x: number;
  readonly y: number;
  /** Half width and half depth, already grown by the walker's own half size. */
  readonly w: number;
  readonly d: number;
}

export interface RouteInput {
  readonly from: { readonly x: number; readonly y: number };
  readonly bounds: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
  readonly width: number;
  readonly height: number;
  readonly boxes: readonly RouteBox[];
  /** Price of stopping at a place (Infinity = not a goal). */
  readonly goal: (x: number, y: number) => number;
  /** -1 / 1: stay on that half of the field where possible. */
  readonly side?: number;
  readonly maxLength: number;
}

const CELL = 10;
const WRONG_SIDE = 2.5;
const CLEAR = 1.5;
const CLOSE = 8;

export function boxGap(x: number, y: number, b: RouteBox): number {
  return Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w), Math.max(0, Math.abs(y - b.y) - b.d));
}

export function findRoute(r: RouteInput): { x: number; y: number }[] | null {
  const gw = Math.floor(r.width / CELL);
  const gh = Math.floor(r.height / CELL);
  const at = (k: number) => ({ x: (k % gw) * CELL + CELL / 2, y: Math.floor(k / gw) * CELL + CELL / 2 });
  const cell = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.floor(v / CELL)));
  const open = (x: number, y: number) =>
    x >= r.bounds.x0 &&
    x <= r.bounds.x1 &&
    y >= r.bounds.y0 &&
    y <= r.bounds.y1 &&
    !r.boxes.some((b) => boxGap(x, y, b) < CLEAR);

  const start = cell(r.from.y, gh) * gw + cell(r.from.x, gw);
  const dist = new Float64Array(gw * gh).fill(Infinity);
  const from = new Int32Array(gw * gh).fill(-1);
  const done = new Uint8Array(gw * gh);
  const buckets: number[][] = [[start]];
  dist[start] = 0;
  let end = -1;
  let best = Infinity;
  for (let b = 0; b < buckets.length; b++) {
    const bucket = buckets[b];
    while (bucket?.length) {
      const k = bucket.pop() as number;
      if (done[k]) continue;
      done[k] = 1;
      const d = dist[k] as number;
      if (d >= best || d > r.maxLength) continue;
      const p = at(k);
      const total = d + r.goal(p.x, p.y);
      if (total < best) {
        best = total;
        end = k;
      }
      const cx = k % gw;
      const cy = Math.floor(k / gw);
      for (let ay = -1; ay <= 1; ay++) {
        for (let ax = -1; ax <= 1; ax++) {
          const nx = cx + ax;
          const ny = cy + ay;
          if ((!ax && !ay) || nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const q = ny * gw + nx;
          if (done[q]) continue;
          const to = at(q);
          const wrong = r.side && (to.x - r.width / 2) * r.side < 0 ? WRONG_SIDE : 1;
          const nd = d + Math.hypot(ax, ay) * CELL * wrong;
          if (nd >= (dist[q] as number) || !open(to.x, to.y)) continue;
          dist[q] = nd;
          from[q] = k;
          (buckets[Math.floor(nd / CELL)] ??= []).push(q);
        }
      }
    }
  }
  if (end < 0 || end === start) return null;
  const cells: { x: number; y: number }[] = [];
  for (let k = end; k !== start && k >= 0; k = from[k] as number) cells.unshift(at(k));
  // Walk straight to the farthest place in sight: following every cell makes the block turn at each step.
  const inSight = (a: { x: number; y: number }, b: { x: number; y: number }, first: boolean) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    // It may stand shoulder to shoulder with a friend, so the first steps are not checked.
    for (let s = first ? CLOSE : 0; s < length; s += CELL / 3)
      if (!open(a.x + ((b.x - a.x) * s) / length, a.y + ((b.y - a.y) * s) / length)) return false;
    return true;
  };
  const out: { x: number; y: number }[] = [];
  let here: { x: number; y: number } = r.from;
  for (let k = 0; k < cells.length;) {
    let far = cells.length - 1;
    while (far > k && !inSight(here, cells[far] as { x: number; y: number }, out.length === 0)) far--;
    here = cells[far] as { x: number; y: number };
    out.push(here);
    k = far + 1;
  }
  return out;
}
