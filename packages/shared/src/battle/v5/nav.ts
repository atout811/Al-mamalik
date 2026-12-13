/**
 * Combat V5 hidden navigation: A* on the fine grid (8 neighbours, binary heap, reusable typed arrays). Pure
 * and deterministic: neighbours expand in a fixed order and ties break on (f, h, cell index).
 */
import { NAV_NEIGHBOURS } from '../v4/nav.ts';

export interface NavQueryV5 {
  readonly fx: number;
  readonly fy: number;
  /** True when standing at (x, y) is good enough (the start cell itself never counts: null is returned then). */
  readonly isGoal: (x: number, y: number) => boolean;
  /** Heuristic anchor and the most Chebyshev distance from it that can still satisfy `isGoal`. */
  readonly hx: number;
  readonly hy: number;
  readonly hReach: number;
  readonly orthCost: number;
  readonly diagCost: number;
  readonly passable: (x: number, y: number) => boolean;
  readonly extraCost?: (x: number, y: number) => number;
  /** Give up (null) after expanding this many cells; default: the whole grid. */
  readonly maxNodes?: number;
}

export interface NavV5 {
  /** Cell indices (y * width + x) from the first step to the goal, or null (no route, or already there). */
  readonly find: (q: NavQueryV5) => number[] | null;
}

export function createNavV5(width: number, height: number): NavV5 {
  const n = width * height;
  const gScore = new Int32Array(n);
  const hScore = new Int32Array(n);
  const stamp = new Int32Array(n);
  const closed = new Int32Array(n);
  const parent = new Int32Array(n);
  let run = 0;
  // Heap entries carry their own scores, so an improved node is simply pushed again; stale entries are skipped.
  const hn: number[] = [];
  const hf: number[] = [];
  const hh: number[] = [];
  const lessAt = (af: number, ah: number, an: number, bi: number): boolean =>
    af !== (hf[bi] as number)
      ? af < (hf[bi] as number)
      : ah !== (hh[bi] as number)
        ? ah < (hh[bi] as number)
        : an < (hn[bi] as number);
  const push = (node: number, f: number, h: number): void => {
    let i = hn.length;
    hn.push(node);
    hf.push(f);
    hh.push(h);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!lessAt(f, h, node, p)) break;
      hn[i] = hn[p] as number;
      hf[i] = hf[p] as number;
      hh[i] = hh[p] as number;
      i = p;
    }
    hn[i] = node;
    hf[i] = f;
    hh[i] = h;
  };
  const pop = (): number => {
    const top = hn[0] as number;
    const ln = hn.pop() as number;
    const lf = hf.pop() as number;
    const lh = hh.pop() as number;
    const len = hn.length;
    if (len > 0) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= len) break;
        if (c + 1 < len && lessAt(hf[c + 1] as number, hh[c + 1] as number, hn[c + 1] as number, c)) c++;
        // child c is smaller than the last entry?
        const cf = hf[c] as number;
        const ch = hh[c] as number;
        const cn = hn[c] as number;
        const childLess = cf !== lf ? cf < lf : ch !== lh ? ch < lh : cn < ln;
        if (!childLess) break;
        hn[i] = cn;
        hf[i] = cf;
        hh[i] = ch;
        i = c;
      }
      hn[i] = ln;
      hf[i] = lf;
      hh[i] = lh;
    }
    return top;
  };

  const find = (q: NavQueryV5): number[] | null => {
    if (q.isGoal(q.fx, q.fy)) return null;
    run++;
    hn.length = 0;
    hf.length = 0;
    hh.length = 0;
    const start = q.fy * width + q.fx;
    const heur = (x: number, y: number): number => {
      const ex = Math.max(0, Math.abs(x - q.hx) - q.hReach);
      const ey = Math.max(0, Math.abs(y - q.hy) - q.hReach);
      const lo = Math.min(ex, ey);
      return lo * q.diagCost + (Math.max(ex, ey) - lo) * q.orthCost;
    };
    stamp[start] = run;
    gScore[start] = 0;
    hScore[start] = heur(q.fx, q.fy);
    parent[start] = -1;
    push(start, hScore[start] as number, hScore[start] as number);
    const cap = q.maxNodes ?? n;
    let expanded = 0;
    while (hn.length > 0) {
      const u = pop();
      if (closed[u] === run) continue;
      closed[u] = run;
      if (++expanded > cap) return null;
      const ux = u % width;
      const uy = (u - ux) / width;
      if (u !== start && q.isGoal(ux, uy)) {
        const path: number[] = [];
        for (let c = u; c !== start; c = parent[c] as number) path.push(c);
        return path.reverse();
      }
      for (const [dx, dy] of NAV_NEIGHBOURS) {
        const vx = ux + dx;
        const vy = uy + dy;
        if (vx < 0 || vx >= width || vy < 0 || vy >= height) continue;
        const v = vy * width + vx;
        if (closed[v] === run) continue;
        if (!q.passable(vx, vy)) continue;
        const ng =
          (gScore[u] as number) +
          (dx !== 0 && dy !== 0 ? q.diagCost : q.orthCost) +
          (q.extraCost ? q.extraCost(vx, vy) : 0);
        if (stamp[v] !== run || ng < (gScore[v] as number)) {
          stamp[v] = run;
          gScore[v] = ng;
          hScore[v] = heur(vx, vy);
          parent[v] = u;
          push(v, ng + (hScore[v] as number), hScore[v] as number);
        }
      }
    }
    return null;
  };
  return { find };
}
