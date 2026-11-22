/**
 * Capital builder 2.0 primitives: drawn walls make an enclosed area, roads link buildings to their
 * stockpile, and neighbours move popularity. Pure functions; the server validates and the client previews.
 */
import { CITY } from '../config/capitalCity.ts';
import type { Rect } from '../config/capitalSite.ts';
import { GRID } from './capitalGrid.ts';

export interface CityCell {
  readonly col: number;
  readonly row: number;
}

export const keyOf = (col: number, row: number): string => `${col},${row}`;
export const inGrid = (col: number, row: number): boolean =>
  Number.isInteger(col) && Number.isInteger(row) && col >= 0 && row >= 0 && col < GRID && row < GRID;

export function rectCells(r: Rect): string[] {
  const out: string[] = [];
  for (let row = r.row; row < r.row + r.h; row++)
    for (let col = r.col; col < r.col + r.w; col++) out.push(keyOf(col, row));
  return out;
}

export const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;

/** Empty cells between two rectangles in the larger direction; 0 when they touch or overlap. */
export function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, Math.max(a.col, b.col) - Math.min(a.col + a.w, b.col + b.w));
  const dy = Math.max(0, Math.max(a.row, b.row) - Math.min(a.row + a.h, b.row + b.h));
  return Math.max(dx, dy);
}

// ---------------------------------------------------------------------------------------------- walls

const WALL_KINDS: readonly string[] = CITY.walls.kinds;
export const isWallKind = (kind: string): boolean => WALL_KINDS.includes(kind);

/** Cells that hold a built wall line piece (wall, gate or tower). Moats and traps do not close anything. */
export function wallCells(pieces: readonly { kind: string; col: number; row: number }[]): Set<string> {
  const out = new Set<string>();
  for (const p of pieces) if (isWallKind(p.kind)) out.add(keyOf(p.col, p.row));
  return out;
}

const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Every cell the drawn walls enclose: not a wall cell and cannot be reached from outside the grid
 * without crossing a wall (4-way, so two walls touching at a corner still keep people out).
 */
export function enclosedCells(walls: ReadonlySet<string>): Set<string> {
  const outside = new Set<string>();
  const stack: [number, number][] = [];
  const visit = (col: number, row: number) => {
    const k = keyOf(col, row);
    if (walls.has(k) || outside.has(k)) return;
    outside.add(k);
    stack.push([col, row]);
  };
  for (let i = 0; i < GRID; i++) {
    visit(i, 0);
    visit(i, GRID - 1);
    visit(0, i);
    visit(GRID - 1, i);
  }
  while (stack.length) {
    const [c, r] = stack.pop() as [number, number];
    for (const [dc, dr] of STEPS) {
      const nc = c + dc;
      const nr = r + dr;
      if (inGrid(nc, nr)) visit(nc, nr);
    }
  }
  const inside = new Set<string>();
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const k = keyOf(col, row);
      if (!walls.has(k) && !outside.has(k)) inside.add(k);
    }
  }
  return inside;
}

/** The cell that decides whether a building is inside: the one under its centre. */
export const centreCell = (r: Rect): CityCell => ({
  col: r.col + Math.floor(r.w / 2),
  row: r.row + Math.floor(r.h / 2),
});

export function isEnclosed(r: Rect, enclosed: ReadonlySet<string>): boolean {
  const c = centreCell(r);
  return enclosed.has(keyOf(c.col, c.row));
}

// ---------------------------------------------------------------------------------------------- roads

/** True when a chain of road tiles runs from beside `a` to beside `b`. */
export function roadLinked(roads: ReadonlySet<string>, a: Rect, b: Rect): boolean {
  if (roads.size === 0) return false;
  const edge = (r: Rect): string[] => {
    const own = new Set(rectCells(r));
    const out = new Set<string>();
    for (const k of own) {
      const [c, rr] = k.split(',').map(Number) as [number, number];
      for (const [dc, dr] of STEPS) {
        const n = keyOf(c + dc, rr + dr);
        if (!own.has(n) && roads.has(n)) out.add(n);
      }
    }
    return [...out];
  };
  const start = edge(a);
  const goal = new Set(edge(b));
  if (start.length === 0 || goal.size === 0) return false;
  const seen = new Set(start);
  const stack = [...start];
  while (stack.length) {
    const k = stack.pop() as string;
    if (goal.has(k)) return true;
    const [c, r] = k.split(',').map(Number) as [number, number];
    for (const [dc, dr] of STEPS) {
      const n = keyOf(c + dc, r + dr);
      if (roads.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------- neighbours

export interface NeighbourSpot {
  readonly type: string;
  readonly rect: Rect;
  /** Built (level 1 or more). Only finished buildings count for the people. */
  readonly built: boolean;
}

export interface LayoutPopularity {
  /** Points added to the target popularity. */
  readonly total: number;
  /** Market (or the castle square) next to the houses. */
  readonly market: number;
  readonly source: 'market' | 'square' | null;
  /** Workshops crowding the houses. */
  readonly industry: number;
}

/** What where the buildings stand does to popularity. Pure: the same spots give the same answer. */
export function layoutPopularity(spots: readonly NeighbourSpot[]): LayoutPopularity {
  const n = CITY.neighbours;
  const houses = spots.find((s) => s.type === 'houses' && s.built);
  if (!houses) return { total: 0, market: 0, source: null, industry: 0 };
  const byMarket = spots.some(
    (s) => s.type === 'market' && s.built && rectGap(s.rect, houses.rect) <= n.marketReachCells,
  );
  const bySquare = spots.some(
    (s) => s.type === 'castle' && s.built && rectGap(s.rect, houses.rect) <= n.squareReachCells,
  );
  const market = byMarket || bySquare ? n.marketPopularity : 0;
  const source = byMarket ? 'market' : bySquare ? 'square' : null;
  const crowd = spots.filter(
    (s) =>
      s.built &&
      (n.industryTypes as readonly string[]).includes(s.type) &&
      rectGap(s.rect, houses.rect) <= n.industryTouchCells,
  ).length;
  const industry = Math.max(n.industryFloor, crowd * n.industryPopularity) + 0;
  return { total: market + industry, market, source, industry };
}

/** A granary close to the farm carries its food faster. */
export function granaryNearFarm(granary: Rect | undefined, farm: Rect): boolean {
  return !!granary && rectGap(granary, farm) <= CITY.neighbours.granaryFarmCells;
}

// ---------------------------------------------------------------------------------------------- chips

export interface PlacementChip {
  readonly id:
    | 'market'
    | 'square'
    | 'industry'
    | 'granary'
    | 'road'
    | 'inside'
    | 'outside'
    | 'water'
    | 'deposit'
    | 'stock';
  readonly tone: 'good' | 'bad' | 'info';
  readonly textAr: string;
}

/** The popularity change a candidate spot would cause, as chips. */
export function neighbourChips(type: string, rect: Rect, others: readonly NeighbourSpot[]): PlacementChip[] {
  const without = others.filter((s) => s.type !== type);
  const before = layoutPopularity(without);
  const after = layoutPopularity([...without, { type, rect, built: true }]);
  const out: PlacementChip[] = [];
  const market = after.market - before.market;
  const industry = after.industry - before.industry;
  if (market > 0) {
    const square = after.source === 'square';
    out.push({
      id: square ? 'square' : 'market',
      tone: 'good',
      textAr: `${square ? 'جنب الميدان' : 'جنب السوق'}: الرضا يزيد ${market}`,
    });
  }
  if (industry < 0) {
    out.push({
      id: 'industry',
      tone: 'bad',
      textAr: `${type === 'houses' ? 'جنب الورش' : 'جنب البيوت'}: الرضا ينقص ${-industry}`,
    });
  }
  return out;
}
