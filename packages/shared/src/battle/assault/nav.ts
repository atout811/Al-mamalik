/* eslint-disable @typescript-eslint/no-non-null-assertion -- cells are looked up by their own number. */
/** The land as cells, and how a squad finds its way round whatever walls the owner put on them. Pure. */
export interface Point {
  readonly x: number;
  readonly y: number;
}
/** Seven cells across. The three rows in front are the attacker's; the owner builds on the eight behind them. */
export const GRID = { cols: 7, rows: 11, front: 3, wide: 100 / 7, tall: 12.5, from: 4.5 } as const;
export const CELLS = GRID.cols * GRID.rows;
const clamp = (v: number, a: number, z: number) => Math.max(a, Math.min(z, v));
export const colOf = (c: number): number => c % GRID.cols;
export const rowOf = (c: number): number => Math.floor(c / GRID.cols);
export const cell = (col: number, row: number): number => row * GRID.cols + col;
export const cellAt = (p: Point): number =>
  cell(
    clamp(Math.floor(p.x / GRID.wide), 0, GRID.cols - 1),
    clamp(Math.floor((p.y - GRID.from) / GRID.tall), 0, GRID.rows - 1),
  );
export const centre = (c: number): Point => ({
  x: (colOf(c) + 0.5) * GRID.wide,
  y: GRID.from + (rowOf(c) + 0.5) * GRID.tall,
});
/** Not `Math.hypot`: its last digit differs between browsers. */
export const dist = (a: Point, b: Point): number =>
  Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));

/** What it costs to go into each cell, in steps of ground: 0 is free, Infinity is never. */
export type Costs = readonly number[];

function* beside(costs: Costs, c: number, goal: number): Generator<[number, number]> {
  const x = colOf(c);
  const y = rowOf(c);
  const free = (q: number) => q === goal || costs[q] === 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= GRID.cols || y + dy < 0 || y + dy >= GRID.rows) continue;
      const q = cell(x + dx, y + dy);
      // No slipping between two corners.
      if (dx && dy && !(free(q) && free(cell(x + dx, y)) && free(cell(x, y + dy)))) continue;
      yield [q, dist({ x: 0, y: 0 }, { x: dx * GRID.wide, y: dy * GRID.tall })];
    }
}

/** How far every cell is from `goal`, walls counted by what they cost. */
export function fieldTo(goal: number, costs: Costs): number[] {
  const far = new Array<number>(CELLS).fill(Infinity);
  const done = new Array<boolean>(CELLS).fill(false);
  far[goal] = 0;
  for (;;) {
    let c = -1;
    for (let i = 0; i < CELLS; i++) if (!done[i] && far[i]! < (c < 0 ? Infinity : far[c]!)) c = i;
    if (c < 0) return far;
    done[c] = true;
    const enter = c === goal ? 0 : costs[c]!;
    for (const [q, step] of beside(costs, c, goal)) far[q] = Math.min(far[q]!, far[c]! + step + enter);
  }
}

/** The next cell on the way down to `goal`, or -1. */
export function nextCell(c: number, goal: number, far: readonly number[], costs: Costs): number {
  let best = -1;
  let least = Infinity;
  for (const [q, step] of beside(costs, c, goal)) {
    const n = far[q]! + step + (q === goal ? 0 : costs[q]!);
    if (n < least - 1e-9) {
      least = n;
      best = q;
    }
  }
  return best;
}

/** A squad can walk straight from `a` to `c`: no wall within `room` of the line. */
export function clear(a: Point, c: Point, costs: Costs, skip: number, room = 4): boolean {
  const d = dist(a, c);
  const n = Math.max(1, Math.ceil(d / 4));
  const ux = d > 0 ? ((c.y - a.y) / d) * room : 0;
  const uy = d > 0 ? ((a.x - c.x) / d) * room : 0;
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((c.x - a.x) * i) / n;
    const y = a.y + ((c.y - a.y) * i) / n;
    for (const k of [-1, 1]) {
      const q = cellAt({ x: x + ux * k, y: y + uy * k });
      if (q !== skip && costs[q] !== 0) return false;
    }
  }
  return true;
}
