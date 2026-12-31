/**
 * Pure helpers for the close-map declutter: zoom bands for names and detail badges, and the classification of
 * territory edges (which cell edges are a kingdom's outer border). No Phaser, no I/O.
 */
import type { Pt } from './mapGeometry.ts';

/** 0 below `from`, 1 at/above `full`, linear between: how visible the region names are at this zoom. */
export function nameAlpha(zoom: number, from: number, full: number): number {
  if (zoom <= from) return 0;
  if (zoom >= full) return 1;
  return (zoom - from) / (full - from);
}

/** Name chips grow a little with zoom (never smaller than `min` nor larger than `max`). */
export function nameScale(zoom: number, ref: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, zoom / ref));
}

/** Star badges and building level discs show only at the closest band, or on the picked region. */
export function detailVisible(zoom: number, detailZoom: number, onSelected: boolean): boolean {
  return zoom >= detailZoom || onSelected;
}

/**
 * Mid-zoom kingdom title opacity: visible between `closeZoom` and `nameZoomFrom` (while region names are hidden),
 * then crossfades cleanly out as region names fade in between `nameZoomFrom` and `nameZoomFull`.
 */
export function midKingdomAlpha(
  zoom: number,
  closeZoom: number,
  nameZoomFrom: number,
  nameZoomFull: number,
): number {
  if (zoom < closeZoom || zoom >= nameZoomFull) return 0;
  if (zoom <= nameZoomFrom) return 1;
  return 1 - (zoom - nameZoomFrom) / Math.max(1e-6, nameZoomFull - nameZoomFrom);
}

/**
 * Compute upper-arch world positions for a region's resource sites, clamped inside `room` and capped to an upper
 * arc so even 5 capital sites stay clear of the bottom slots and nameplate.
 */
export function siteArcPositions(
  [cx, cy]: Pt,
  room: number,
  count: number,
  capital: boolean,
  siteStep: number,
): Pt[] {
  if (count <= 0) return [];
  const maxR = capital ? 72 : 56;
  const minR = Math.min(room * 0.66, capital ? 50 : 40);
  const radius = Math.max(minR, Math.min(room * 0.78, maxR));
  const span = count > 1 ? Math.min(Math.PI * 1.12, (count - 1) * (siteStep / Math.max(1, radius))) : 0;
  const yBias = capital ? -10 : -4;
  const out: Pt[] = [];
  for (let k = 0; k < count; k++) {
    const a = -Math.PI / 2 + (count > 1 ? -span / 2 + (span * k) / (count - 1) : 0);
    out.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius + yBias]);
  }
  return out;
}

/** Where a region's sites stand; a capital's a little wider, clear of the larger building. */
export function siteSpots([cx, cy]: Pt, room: number, count: number, capital: boolean, step: number): Pt[] {
  return siteArcPositions([cx, cy], room, count, capital, step).map(([x, y]) =>
    capital ? [cx + (x - cx) * 1.1, y - (y < cy - 25 ? 10 : 0)] : [x, y],
  );
}

/** True when `pt` is at least `minDist` away from every point in `occupied`. */
export function isClearOfPoints([x, y]: Pt, occupied: readonly Pt[], minDist: number): boolean {
  const minSq = minDist * minDist;
  for (const [ox, oy] of occupied) {
    const dx = x - ox;
    const dy = y - oy;
    if (dx * dx + dy * dy < minSq) return false;
  }
  return true;
}

/** 'border': outer edge of a territory (different owner, neutral land, or coast). 'inner': same owner both sides. */
export type EdgeKind = 'border' | 'inner';

export interface EdgeRun {
  kind: EdgeKind;
  pts: Pt[];
  /** True when the run is the whole cell outline. */
  closed: boolean;
}

const key = ([x, y]: Pt) => `${Math.round(x * 100)},${Math.round(y * 100)}`;

/**
 * Per cell, split its outline into runs of equal kind. A cell edge is 'inner' only when another cell shares both
 * its end points and has the same (non-null) owner; everything else is 'border'. A null owner (neutral or unseen)
 * yields no runs: nothing is drawn for land nobody owns.
 */
export function territoryEdgeRuns(
  cells: readonly (readonly Pt[])[],
  owners: readonly (string | null)[],
): EdgeRun[][] {
  const at = new Map<string, Set<number>>();
  cells.forEach((cell, i) => {
    for (const p of cell) {
      const k = key(p);
      let s = at.get(k);
      if (!s) at.set(k, (s = new Set()));
      s.add(i);
    }
  });
  return cells.map((cell, i) => {
    const owner = owners[i] ?? null;
    const n = cell.length;
    if (owner === null || n < 3) return [];
    const kinds: EdgeKind[] = [];
    for (let k = 0; k < n; k++) {
      const a = at.get(key(cell[k] as Pt));
      const b = at.get(key(cell[(k + 1) % n] as Pt));
      let inner = false;
      if (a && b) {
        for (const j of a) {
          if (j !== i && b.has(j) && owners[j] === owner) inner = true;
        }
      }
      kinds.push(inner ? 'inner' : 'border');
    }
    if (kinds.every((x) => x === kinds[0])) {
      return [{ kind: kinds[0] as EdgeKind, pts: [...cell] as Pt[], closed: true }];
    }
    // Start at a kind change so no run wraps around the array end.
    let start = 0;
    while (kinds[start] === kinds[(start + n - 1) % n]) start++;
    const runs: EdgeRun[] = [];
    let cur: EdgeRun | null = null;
    for (let s = 0; s < n; s++) {
      const k = (start + s) % n;
      const kind = kinds[k] as EdgeKind;
      if (!cur || cur.kind !== kind) {
        cur = { kind, pts: [cell[k] as Pt], closed: false };
        runs.push(cur);
      }
      cur.pts.push(cell[(k + 1) % n] as Pt);
    }
    return runs;
  });
}
