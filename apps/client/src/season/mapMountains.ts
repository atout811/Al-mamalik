/**
 * Mountain regions on the season map: craggy stone peaks around the region's rim, lit from the upper left, with
 * the middle left open for the house, sites and slots and a gap (a pass) wherever a road goes through.
 * `planMountains` is pure; the peaks are painted once into the ground texture, so they cost nothing per frame.
 */
import { createRng } from '@mamalik/shared';
import { siteArcPositions } from './mapDeclutter.ts';
import { innerRadius, pointInPolygon, type Pt, type SeasonGeometry } from './mapGeometry.ts';
import { roadCurve } from './marchView.ts';
import { PixelLayer } from './pixelLayer.ts';

export interface Peak {
  /** Middle of the foot. */
  readonly x: number;
  readonly y: number;
  /** Radius of the foot. */
  readonly r: number;
  /** Height on screen. */
  readonly h: number;
}
export interface Mountain {
  readonly region: number;
  readonly peaks: readonly Peak[];
}
interface MountainRegion {
  readonly id: string;
  readonly terrain: string | null;
  readonly isCapital: boolean;
  readonly sites?: readonly unknown[] | null;
}

const PEAK = { min: 6, max: 21, steep: 1.3, gap: 0.62 };

/** Distance from a point to the outline of a polygon. */
function edgeDistance(p: Pt, poly: readonly Pt[]) {
  return innerRadius(poly, p);
}

export function planMountains(
  geo: SeasonGeometry,
  regions: readonly MountainRegion[],
  roads: readonly (readonly [string, string])[],
  siteStep: number,
): Mountain[] {
  const index = new Map(regions.map((r, i) => [r.id, i]));
  return regions.flatMap((region, i): Mountain[] => {
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (region.terrain !== 'mountain' || !cell || cell.length < 3 || !centre) return [];
    const [cx, cy] = centre;
    const rng = createRng(`${region.id}:peaks`);
    const passes = roads.flatMap(([a, b]) => {
      const ia = index.get(a);
      const ib = index.get(b);
      return ia === undefined || ib === undefined || (ia !== i && ib !== i)
        ? []
        : [roadCurve(geo.centres[ia] as Pt, geo.centres[ib] as Pt, `${a}|${b}`)];
    });
    const sites = siteArcPositions(
      centre,
      innerRadius(cell, centre),
      region.sites?.length ?? 0,
      region.isCapital,
      siteStep,
    );
    /** The widest foot that fits here without touching a road, a site, the house or the slots. */
    const fit = (p: Pt) => {
      let r = Math.min(PEAK.max, edgeDistance(p, cell) * 1.05);
      for (const road of passes)
        for (const q of road) r = Math.min(r, Math.hypot(q[0] - p[0], q[1] - p[1]) - 5);
      for (const [x, y] of sites) r = Math.min(r, Math.hypot(x - p[0], (y + 6 - p[1]) * 0.8) - 11);
      const dx = Math.max(0, Math.abs(p[0] - cx) - 48);
      const dy = p[1] > cy ? Math.max(0, p[1] - cy - 38) : Math.max(0, cy - p[1] - 24);
      return Math.min(r, Math.hypot(dx, dy) - 1);
    };
    const tried: Peak[] = [];
    for (let y = Math.min(...cell.map((p) => p[1])); y < Math.max(...cell.map((p) => p[1])); y += 5)
      for (let x = Math.min(...cell.map((p) => p[0])); x < Math.max(...cell.map((p) => p[0])); x += 5) {
        const p: Pt = [x + (rng.next() - 0.5) * 4, y + (rng.next() - 0.5) * 4];
        if (!pointInPolygon(p, cell)) continue;
        const r = fit(p);
        if (r < PEAK.min) continue;
        // The top stays inside the region, and below the slots on the south side.
        let h = r * PEAK.steep * (0.9 + rng.next() * 0.3);
        while (h > 4 && !pointInPolygon([p[0], p[1] - h], cell)) h -= 1;
        if (p[1] > cy && Math.abs(p[0] - cx) < 64) h = Math.min(h, p[1] - cy - 36);
        if (h > 5) tried.push({ x: p[0], y: p[1], r, h });
      }
    // Biggest first; smaller ones fill in beside them as foothills.
    tried.sort((a, b) => b.r * b.h - a.r * a.h || a.x - b.x);
    const peaks: Peak[] = [];
    for (const p of tried)
      if (peaks.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > (p.r + q.r) * PEAK.gap)) peaks.push(p);
    return [{ region: i, peaks: peaks.sort((a, b) => a.y - b.y) }];
  });
}

const STONE = ['#4d4a43', '#67635a', '#837e72', '#a09a8b', '#bdb7a5', '#d9d3bf'] as const;

const hash = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise = (x: number, y: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = x - xi;
  const v = y - yi;
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(hash(xi, yi), hash(xi + 1, yi), u), l(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};

/** Paint the peaks of every mountain region (world units; the caller has clipped to the land). */
export function paintMountains(
  ctx: CanvasRenderingContext2D,
  geo: SeasonGeometry,
  mountains: readonly Mountain[],
) {
  for (const m of mountains) {
    const cell = geo.cells[m.region] as readonly Pt[];
    ctx.save();
    ctx.beginPath();
    cell.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    const xs = cell.map((p) => p[0]);
    const ys = cell.map((p) => p[1]);
    // Both layers cover the cell; the clip above drops anything past its edge.
    const x0 = Math.floor(Math.min(...xs));
    const y0 = Math.floor(Math.min(...ys));
    const w = Math.ceil(Math.max(...xs)) - x0;
    const h = Math.ceil(Math.max(...ys)) - y0;
    // Loose stones and dry tufts on the open ground.
    const scree = new PixelLayer(x0, y0, w, h);
    const dot = scree.dot.bind(scree);
    const rng = createRng(`${m.region}:scree`);
    for (let k = 0; k < 46; k++) {
      const x = Math.min(...xs) + rng.next() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + rng.next() * (Math.max(...ys) - Math.min(...ys));
      if (k % 4 === 0) {
        dot('#7b7f4c', x, y - 3, 1, 3);
        dot('#8d9157', x + 2, y - 4, 1, 4);
        dot('#7b7f4c', x + 4, y - 2, 1, 2);
      } else {
        const w = 2 + (k % 3);
        dot(STONE[1], x, y, w, 2);
        dot(STONE[4], x, y - 1, w - 1, 1);
      }
    }
    scree.stamp(ctx);
    for (const p of m.peaks) {
      // Cast shadow to the lower right.
      ctx.fillStyle = 'rgba(58, 52, 42, 0.28)';
      ctx.beginPath();
      ctx.ellipse(p.x + p.r * 0.35, p.y + 1, p.r * 1.05, p.r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const crags = new PixelLayer(x0, y0, w, h);
    for (const p of m.peaks) paintPeak(crags, p);
    crags.stamp(ctx);
    ctx.restore();
  }
}

/** One crag: a ragged outline, a lit left face, a shaded right face split by a crooked ridge, a pale top. */
function paintPeak(layer: PixelLayer, p: Peak) {
  const seed = Math.round(p.x * 7 + p.y * 13);
  const top = Math.round(p.y - p.h);
  const foot = Math.round(p.y + p.r * 0.3);
  const rows = foot - top;
  const lean = (hash(seed, 1) - 0.5) * p.r * 0.3;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const y = top + row;
    // Steep near the top, spreading at the foot, rounded off in the last rows.
    const spread = p.r * (0.1 + 0.9 * t ** 1.05) * (t > 0.86 ? 1 - ((t - 0.86) / 0.14) ** 2 * 0.3 : 1);
    const step = Math.floor(row / 3);
    const left = Math.round(p.x + lean * (1 - t) - spread - hash(seed + 3, step) * 2.4);
    const right = Math.round(p.x + lean * (1 - t) + spread + hash(seed + 5, step) * 2.4);
    const ridge = p.x + lean * (1 - t) + (noise(seed, row / 5) - 0.35) * p.r * 0.55 * t;
    for (let x = left; x <= right; x++) {
      let shade: number;
      if (x === left || x === right || row === 0 || row === rows) shade = 0;
      else {
        const grain = noise((x + seed) / 3.5 + row / 4, row / 3.5);
        if (x < ridge) shade = grain > 0.66 ? 3 : 4;
        else shade = grain > 0.62 ? 1 : 2;
        // The crest catches the sun; gullies run down from it.
        if (x < ridge && x > ridge - 2) shade = 5;
        if (t < 0.3 && x < ridge + 1) shade = 5;
        if (t > 0.8 && x < ridge) shade = Math.min(shade, 3);
      }
      layer.dot(STONE[shade] as string, x, y);
    }
  }
}
