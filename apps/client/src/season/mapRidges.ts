/**
 * Prototype "kingdoms" map: mountain ridges along the borders no road crosses, and a smooth painted peak that
 * replaces the pixel crags there. Baked into the ground texture, so neither costs anything per frame.
 */
import { createRng } from '@mamalik/shared';
import type { Peak } from './mapMountains.ts';
import type { Pt, SeasonGeometry } from './mapGeometry.ts';

/** Peaks along each shared border in `walls` (region id pairs), a taller line with foothills beside it. */
export function planRidges(
  geo: SeasonGeometry,
  regions: readonly { readonly id: string }[],
  walls: readonly (readonly [string, string])[],
): Peak[] {
  const index = new Map(regions.map((r, i) => [r.id, i]));
  return walls.flatMap(([a, b]) => {
    const ca = geo.cells[index.get(a) ?? -1] ?? [];
    const cb = geo.cells[index.get(b) ?? -1] ?? [];
    const line = ca.filter((p) => cb.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05));
    if (line.length < 2) return [];
    const rng = createRng(`${a}|${b}:ridge`);
    // The outline may start in the middle of the border: order the points along it.
    const far = (from: Pt) =>
      line.reduce(
        (m, p) =>
          Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(m[0] - from[0], m[1] - from[1]) ? p : m,
        from,
      );
    const end = far(line[0] as Pt);
    const sorted = [...line].sort(
      (p, q) => Math.hypot(p[0] - end[0], p[1] - end[1]) - Math.hypot(q[0] - end[0], q[1] - end[1]),
    );
    const peaks: Peak[] = [];
    let last: Pt | null = null;
    for (const p of sorted) {
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 13) continue;
      last = p;
      const r = 12 + rng.next() * 5;
      peaks.push({ x: p[0] + (rng.next() - 0.5) * 5, y: p[1] + 5, r, h: r * (1.5 + rng.next() * 0.5) });
      const side = rng.next() < 0.5 ? -1 : 1;
      peaks.push({
        x: p[0] + side * (10 + rng.next() * 5),
        y: p[1] + 11,
        r: 7 + rng.next() * 3,
        h: 9 + rng.next() * 5,
      });
    }
    return peaks;
  });
}

/** Painted sandstone peaks: warm lit left face, cool shaded right face, soft foot, ink outline (art guide anchor). */
export function paintPeaks(ctx: CanvasRenderingContext2D, peaks: readonly Peak[]) {
  ctx.save();
  ctx.lineJoin = 'round';
  for (const p of peaks) {
    ctx.fillStyle = 'rgba(50, 34, 20, 0.2)';
    ctx.beginPath();
    ctx.ellipse(p.x + p.r * 0.4, p.y + 1, p.r * 1.15, p.r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of peaks) {
    const rng = createRng(`peak:${Math.round(p.x)}:${Math.round(p.y)}`);
    const j = (n: number) => (rng.next() - 0.5) * n * p.r;
    const top: Pt = [p.x + j(0.3), p.y - p.h];
    const l1: Pt = [p.x - p.r * 0.42 + j(0.14), p.y - p.h * 0.58];
    const l2: Pt = [p.x - p.r * 0.74 + j(0.1), p.y - p.h * 0.26];
    const r1: Pt = [p.x + p.r * 0.36 + j(0.14), p.y - p.h * 0.62];
    const r2: Pt = [p.x + p.r * 0.72 + j(0.1), p.y - p.h * 0.24];
    const left: Pt = [p.x - p.r, p.y + 1];
    const right: Pt = [p.x + p.r, p.y + 1];
    const ridge: Pt = [p.x + p.r * 0.12 + j(0.2), p.y - p.h * 0.5];
    const foot: Pt = [p.x - p.r * 0.05 + j(0.3), p.y + p.r * 0.24];
    const path = (...pts: Pt[]) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    };
    path(left, l2, l1, top, r1, r2, right, foot);
    ctx.strokeStyle = '#3a2210';
    ctx.lineWidth = Math.max(1.4, p.r * 0.14);
    ctx.stroke();
    const lit = ctx.createLinearGradient(0, p.y - p.h, 0, p.y);
    lit.addColorStop(0, '#fbe9c0');
    lit.addColorStop(0.45, '#dcb981');
    lit.addColorStop(1, '#a98a55');
    ctx.fillStyle = lit;
    ctx.fill();
    const dark = ctx.createLinearGradient(0, p.y - p.h, 0, p.y);
    dark.addColorStop(0, '#a87a58');
    dark.addColorStop(0.6, '#7d5a48');
    dark.addColorStop(1, '#6b6040');
    path(top, r1, r2, right, foot, ridge);
    ctx.fillStyle = dark;
    ctx.fill();
    // A gully on the lit side and a warm rim on the crest.
    ctx.strokeStyle = 'rgba(122, 84, 52, 0.55)';
    ctx.lineWidth = Math.max(0.7, p.r * 0.06);
    ctx.beginPath();
    ctx.moveTo((top[0] + l1[0]) / 2, (top[1] + l1[1]) / 2 + p.h * 0.12);
    ctx.lineTo(p.x - p.r * 0.4, p.y - p.h * 0.18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 246, 214, 0.9)';
    ctx.beginPath();
    ctx.moveTo(...l1);
    ctx.lineTo(...top);
    ctx.stroke();
  }
  ctx.restore();
}
