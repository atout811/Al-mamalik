/**
 * Pixel-edged map lines (owner decision 2026-12-15: borders look like the pack's pixel art, not smooth vector
 * strokes). A polyline is turned into the grid cells it crosses, 4-connected, so a band of square blocks has
 * no gaps and its diagonals step like pixel art.
 */
import type { Pt } from './mapGeometry.ts';

/** Top-left corners of the `grid`-sized cells a polyline passes through, in order, without repeats. */
export function pixelCells(pts: readonly Pt[], grid: number, closed: boolean): Pt[] {
  const out: Pt[] = [];
  const seen = new Set<string>();
  const add = (cx: number, cy: number) => {
    const key = `${cx},${cy}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([cx * grid, cy * grid]);
  };
  const path = closed && pts.length > 2 ? [...pts, pts[0] as Pt] : pts;
  for (let i = 0; i < path.length; i++) {
    const p = path[i] as Pt;
    const cx = Math.floor(p[0] / grid);
    const cy = Math.floor(p[1] / grid);
    if (i === 0) {
      add(cx, cy);
      continue;
    }
    const q = path[i - 1] as Pt;
    // Walk from the previous cell to this one, one axis step at a time (4-connected Bresenham).
    let x = Math.floor(q[0] / grid);
    let y = Math.floor(q[1] / grid);
    const dx = Math.abs(cx - x);
    const dy = Math.abs(cy - y);
    const sx = cx > x ? 1 : -1;
    const sy = cy > y ? 1 : -1;
    let err = dx - dy;
    while (x !== cx || y !== cy) {
      // Never step an axis that is already done, so the walk always ends on (cx, cy).
      if (y === cy || (x !== cx && 2 * err > -dy)) {
        err -= dy;
        x += sx;
      } else {
        err += dx;
        y += sy;
      }
      add(x, y);
    }
  }
  return out;
}
