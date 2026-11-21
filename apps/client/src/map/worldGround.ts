/**
 * Pure planning for the Tiny Swords world map: which 32-unit cells are land, water, plateau or river,
 * which ground tile each cell uses, and where the decorations (trees, rocks, gold, sheep, clouds) go.
 * Nothing here touches Phaser, so it is unit-tested and the same for everyone (seeded).
 */
import { createRng, type TerrainId } from '@mamalik/shared';
import { factionForKingdom, type Faction } from '../ui/tsAssets.ts';
import { DECOR } from './mapTheme.ts';
import { pointInPolygon, scatter, inset, type AtlasMap, type MapGeometry, type Point } from './mapStyle.ts';

/** One ground cell in world units. The pack's 64 px tiles are drawn at 0.5, so a cell is 32 units. */
export const CELL = 32;
/** The map is a square of this many world units. */
export const WORLD = 1000;

export interface Grid {
  cols: number;
  rows: number;
  /** Land (not sea, not river). */
  land: boolean[];
  /** Raised plateau (mountains), a subset of land. */
  high: boolean[];
  /** Cell is a river or ford crossing: water inside the coast. */
  river: boolean[];
}

const idx = (g: Pick<Grid, 'cols'>, c: number, r: number) => r * g.cols + c;
export const cellAt = (g: Grid, c: number, r: number, layer: 'land' | 'high') =>
  c >= 0 && r >= 0 && c < g.cols && r < g.rows && g[layer][idx(g, c, r)] === true;

type Seg = readonly [Point, Point];
function distToSegment([px, py]: Point, [[ax, ay], [bx, by]]: Seg): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
const nearest = (p: Point, segs: readonly Seg[]) =>
  segs.reduce((m, s) => Math.min(m, distToSegment(p, s)), 1e9);

/** The river through a river region, as a polyline relative to its centre. */
export function riverLine([cx, cy]: Point): Point[] {
  return [
    [cx - 130, cy + 70],
    [cx - 70, cy + 16],
    [cx - 8, cy + 24],
    [cx + 34, cy - 16],
    [cx + 72, cy - 58],
    [cx + 130, cy - 86],
  ];
}

/** Roads between visible, neighbouring regions: straight lines from centre to centre. */
export function roadSegments(atlas: AtlasMap, geo: MapGeometry): Seg[] {
  const at = new Map(atlas.regions.map((r, i) => [r.id, i]));
  const out: Seg[] = [];
  for (const { a, b } of atlas.edges) {
    const ia = at.get(a);
    const ib = at.get(b);
    if (ia === undefined || ib === undefined) continue;
    if (atlas.regions[ia]?.fog.kind !== 'visible' || atlas.regions[ib]?.fog.kind !== 'visible') continue;
    const ca = geo.centres[ia];
    const cb = geo.centres[ib];
    if (ca && cb) out.push([ca, cb]);
  }
  return out;
}

export function buildGrid(atlas: AtlasMap, geo: MapGeometry, size: number): Grid {
  const cols = Math.ceil(size / CELL);
  const rows = cols;
  const land = new Array<boolean>(cols * rows).fill(false);
  const high = new Array<boolean>(cols * rows).fill(false);
  const river = new Array<boolean>(cols * rows).fill(false);
  const roads = roadSegments(atlas, geo);
  const mid = size / 2;
  const g: Grid = { cols, rows, land, high, river };
  const waterLines: Seg[] = [];
  atlas.regions.forEach((region, i) => {
    const c = geo.centres[i];
    if (c && region.detail?.terrain === 'river' && region.fog.kind === 'visible') {
      const line = riverLine(c);
      for (let k = 1; k < line.length; k++) waterLines.push([line[k - 1] as Point, line[k] as Point]);
    }
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p: Point = [c * CELL + CELL / 2, r * CELL + CELL / 2];
      if (Math.hypot(p[0] - mid, p[1] - mid) > geo.coastAt(Math.atan2(p[1] - mid, p[0] - mid))) continue;
      // The river is water, except at fords where a road crosses it.
      if (waterLines.length && nearest(p, waterLines) < 21 && nearest(p, roads) > 30) {
        river[idx(g, c, r)] = true;
        continue;
      }
      land[idx(g, c, r)] = true;
    }
  }
  // Plateaus: the inner part of mountain regions, trimmed so no lone cells are left.
  atlas.regions.forEach((region, i) => {
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || !centre || region.detail?.terrain !== 'mountain' || region.fog.kind === 'unseen') return;
    const inner = inset(cell, centre, 0.62);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p: Point = [c * CELL + CELL / 2, r * CELL + CELL / 2];
        if (land[idx(g, c, r)] && pointInPolygon(p, inner) && nearest(p, roads) > 26)
          high[idx(g, c, r)] = true;
      }
    }
  });
  for (let pass = 0; pass < 2; pass++) {
    const drop: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!high[idx(g, c, r)]) continue;
        const n = +cellAt(g, c - 1, r, 'high') + +cellAt(g, c + 1, r, 'high');
        const m = +cellAt(g, c, r - 1, 'high') + +cellAt(g, c, r + 1, 'high');
        if (n === 0 || m === 0) drop.push(idx(g, c, r));
      }
    }
    for (const d of drop) high[d] = false;
  }
  return g;
}

/** A tile in the pack's sheet: column and row (64 px tiles, 9 columns). */
export type TileRef = readonly [col: number, row: number];

function slice(near: boolean, far: boolean): 0 | 1 | 2 | 3 {
  // near = neighbour on the north / west side, far = south / east. 0 start, 1 middle, 2 end, 3 alone.
  if (!near && !far) return 3;
  if (!near) return 0;
  if (!far) return 2;
  return 1;
}

/**
 * Which tile a land cell uses. The pack's flat ground is a 3x3 set (corners, edges, centre) plus a single
 * column (col 3), a single row (row 3) and a lone tile (3,3). Plateau cells use the same layout 5 columns to
 * the right; their south edge uses row 3, and the cell below it shows the cliff wall (row 4).
 */
export function groundTile(g: Grid, c: number, r: number): TileRef | null {
  // A cliff face hangs under the plateau's south edge.
  if (cellAt(g, c, r - 1, 'high') && !cellAt(g, c, r, 'high')) {
    return [5 + slice(cellAt(g, c - 1, r - 1, 'high'), cellAt(g, c + 1, r - 1, 'high')), 4];
  }
  if (!cellAt(g, c, r, 'land')) return null;
  const layer = cellAt(g, c, r, 'high') ? 'high' : 'land';
  const x = slice(cellAt(g, c - 1, r, layer), cellAt(g, c + 1, r, layer));
  let y = slice(cellAt(g, c, r - 1, layer), cellAt(g, c, r + 1, layer));
  if (layer === 'high' && (y === 2 || y === 3)) y = 3; // south edge of a plateau
  return [(layer === 'high' ? 5 : 0) + x, y];
}

/** Does the cell touch the sea on one of its four sides? (foam goes there) */
export function isShore(g: Grid, c: number, r: number): boolean {
  if (!cellAt(g, c, r, 'land')) return false;
  return (
    !cellAt(g, c - 1, r, 'land') ||
    !cellAt(g, c + 1, r, 'land') ||
    !cellAt(g, c, r - 1, 'land') ||
    !cellAt(g, c, r + 1, 'land')
  );
}

// ------------------------------------------------------------------ decorations

export type DecorKind = 'tree' | 'bush' | 'rock' | 'stump' | 'gold' | 'goldstone' | 'sheep' | 'cloud';
export interface Decor {
  kind: DecorKind;
  /** Texture key (ts:...). */
  key: string;
  x: number;
  y: number;
  /** Animated sheet (loops) or still image. */
  animated: boolean;
}

const TERRAIN_COUNT: Record<TerrainId, number> = {
  plains: 7,
  forest: 16,
  mountain: 12,
  river: 7,
  gold_mine: 7,
  pasture: 8,
  ruins: 7,
  great_citadel: 5,
};

/** Seeded decorations for one visible region, kept off the centre, off roads, off water and off plateaus' edges. */
export function decorFor(
  regionId: string,
  terrain: TerrainId,
  cell: readonly Point[],
  centre: Point,
  g: Grid,
  roads: readonly Seg[],
): Decor[] {
  const rng = createRng(`${regionId}:decor`);
  const count = Math.max(2, Math.round(TERRAIN_COUNT[terrain] * DECOR.density));
  const spots = scatter(cell, centre, count, `${regionId}:decor`, 34, DECOR.inner);
  const out: Decor[] = [];
  for (const [x, y] of spots) {
    const c = Math.floor(x / CELL);
    const r = Math.floor(y / CELL);
    if (!cellAt(g, c, r, 'land') || nearest([x, y], roads) < 20) continue;
    const pick = (n: number) => 1 + Math.floor(rng.next() * n);
    switch (terrain) {
      case 'forest':
        out.push({ kind: 'tree', key: `ts:tree:${pick(4)}`, x, y, animated: true });
        break;
      case 'mountain':
        out.push({ kind: 'rock', key: `ts:rock:${pick(4)}`, x, y, animated: false });
        break;
      case 'gold_mine':
        out.push(
          rng.next() < 0.5
            ? { kind: 'goldstone', key: `ts:goldstone:${pick(6)}`, x, y, animated: false }
            : { kind: 'rock', key: `ts:rock:${pick(4)}`, x, y, animated: false },
        );
        break;
      case 'pasture':
        out.push(
          rng.next() < 0.6
            ? { kind: 'sheep', key: 'ts:sheep:graze', x, y, animated: true }
            : { kind: 'bush', key: `ts:bush:${pick(4)}`, x, y, animated: true },
        );
        break;
      case 'ruins':
        out.push(
          rng.next() < 0.5
            ? { kind: 'stump', key: `ts:stump:${pick(4)}`, x, y, animated: false }
            : { kind: 'rock', key: `ts:rock:${pick(4)}`, x, y, animated: false },
        );
        break;
      case 'river':
        out.push({ kind: 'bush', key: `ts:bush:${pick(4)}`, x, y, animated: true });
        break;
      default:
        out.push(
          rng.next() < 0.7
            ? { kind: 'bush', key: `ts:bush:${pick(4)}`, x, y, animated: true }
            : { kind: 'tree', key: `ts:tree:${pick(2) + 2}`, x, y, animated: true },
        );
    }
  }
  return out;
}

/** Cloud banks that cover a region the player cannot see. */
export function cloudsFor(regionId: string, cell: readonly Point[], centre: Point, count = 5): Decor[] {
  const spots = scatter(cell, centre, count, `${regionId}:cloud`, 40);
  const rng = createRng(`${regionId}:cloudkey`);
  return [[centre[0], centre[1]] as Point, ...spots].map(([x, y]) => ({
    kind: 'cloud' as const,
    key: `ts:cloud:${1 + Math.floor(rng.next() * 8)}`,
    x,
    y,
    animated: false,
  }));
}

/** Faction colour for every kingdom on the map: mine is blue, the others follow in id order. */
export function factionMap(atlas: Pick<AtlasMap, 'colours' | 'myKingdomId'>): Map<string, Faction> {
  const ids = [...atlas.colours.keys()].filter((id) => id !== atlas.myKingdomId);
  if (atlas.colours.has(atlas.myKingdomId)) ids.unshift(atlas.myKingdomId);
  return new Map(ids.map((id, i) => [id, factionForKingdom(i)]));
}
