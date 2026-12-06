/**
 * Combat V4 hidden navigation grid: shortest first step on the formation grid (8 neighbours, Chebyshev board,
 * diagonal steps cost more time). Pure and deterministic: neighbours expand in a fixed order and ties keep the
 * first route found.
 */

export interface SimV4NavGrid {
  readonly width: number;
  readonly rows: number;
  /** True when a squad may not enter (x, y) right now (off-board cells are handled here). */
  readonly blocked: (x: number, y: number) => boolean;
  /** Optional extra entry cost (e.g. wading delay in river water) so dry paths win ties and shortcuts. */
  readonly extraCost?: (x: number, y: number) => number;
}

/** Fixed expansion order: orthogonal first, then diagonals. */
export const NAV_NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * First step of the cheapest route from (fx, fy) to any cell where `isGoal` holds (Dijkstra; the start cell
 * counts only when it is already a goal, then null is returned). Null when no goal is reachable.
 */
export function firstStepTowards(
  grid: SimV4NavGrid,
  fx: number,
  fy: number,
  isGoal: (x: number, y: number) => boolean,
  orthCost: number,
  diagCost: number,
): { x: number; y: number } | null {
  const { width, rows } = grid;
  const n = width * rows;
  const INF = Number.MAX_SAFE_INTEGER;
  const dist = new Array<number>(n).fill(INF);
  const first = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  const start = fy * width + fx;
  if (isGoal(fx, fy)) return null;
  dist[start] = 0;
  for (;;) {
    let u = -1;
    let best = INF;
    for (let i = 0; i < n; i++) {
      const d = dist[i] as number;
      if (!done[i] && d < best) {
        best = d;
        u = i;
      }
    }
    if (u < 0) return null;
    done[u] = true;
    const ux = u % width;
    const uy = (u - ux) / width;
    if (u !== start && isGoal(ux, uy)) {
      const f = first[u] as number;
      return { x: f % width, y: (f - (f % width)) / width };
    }
    for (const [dx, dy] of NAV_NEIGHBOURS) {
      const vx = ux + dx;
      const vy = uy + dy;
      if (vx < 0 || vx >= width || vy < 0 || vy >= rows) continue;
      if (grid.blocked(vx, vy)) continue;
      const v = vy * width + vx;
      if (done[v]) continue;
      const nd =
        best +
        (dx !== 0 && dy !== 0 ? diagCost : orthCost) +
        (grid.extraCost ? grid.extraCost(vx, vy) : 0);
      if (nd < (dist[v] as number)) {
        dist[v] = nd;
        first[v] = u === start ? v : (first[u] as number);
      }
    }
  }
}
