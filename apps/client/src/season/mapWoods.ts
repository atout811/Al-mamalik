/**
 * The kingdoms map's woods and mist, painted in the same hand as its peaks (`mapRidges.ts`). The woods are baked
 * into the ground; the mist is one small soft texture that is painted again only when the fog changes.
 */
import type Phaser from 'phaser';
import { createRng } from '@mamalik/shared';
import { innerRadius, pointInPolygon, type Pt, type SeasonGeometry } from './mapGeometry.ts';
import { mapRoad } from './mapPasses.ts';

export interface Tree {
  x: number;
  y: number;
  r: number;
  /** A tall dark cypress instead of a round crown. */
  cypress: boolean;
}

const near = (p: Pt, line: readonly Pt[], d: number) =>
  line.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < d);

/** Trees in thick clumps along the edges of forest regions; the middle, the roads and the capitals stay open. */
export function planWoods(
  geo: SeasonGeometry,
  regions: readonly { readonly id: string; readonly terrain?: string | null }[],
  roads: readonly (readonly [string, string])[],
): Tree[] {
  const index = new Map(regions.map((r, i) => [r.id, i]));
  return regions.flatMap((r, i) => {
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (r.terrain !== 'forest' || !cell || cell.length < 3 || !centre) return [];
    const rng = createRng(`${r.id}:woods`);
    const paths = roads
      .filter((e) => e.includes(r.id))
      .map(([a, b]) => mapRoad(geo, index.get(a) ?? i, index.get(b) ?? i, `${a}|${b}`));
    const room = innerRadius(cell, centre);
    const xs = cell.map((p) => p[0]);
    const ys = cell.map((p) => p[1]);
    const trees: Tree[] = [];
    const step = 11;
    for (let y = Math.min(...ys); y < Math.max(...ys); y += step * 0.8)
      for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
        const p: Pt = [x + (rng.next() - 0.5) * 7, y + (rng.next() - 0.5) * 6];
        const [size, kind, keep] = [rng.next(), rng.next(), rng.next()];
        // Sites, a building and its name stand in the inner circle.
        if (Math.hypot(p[0] - centre[0], (p[1] - centre[1]) * 0.9) < Math.max(46, room * 0.98)) continue;
        if (keep > 0.86 || !pointInPolygon(p, cell) || near(p, cell, 8)) continue;
        if (paths.some((l) => near(p, l, 13))) continue;
        trees.push({ x: p[0], y: p[1], r: 6.5 + size * 3, cypress: kind < 0.22 });
      }
    return trees;
  });
}

/** Painted crowns: ink edge, deep green body, light from the upper left, one shared shadow below. */
export function paintWoods(ctx: CanvasRenderingContext2D, trees: readonly Tree[]) {
  ctx.save();
  ctx.fillStyle = 'rgba(24, 40, 20, 0.28)';
  for (const t of trees) {
    ctx.beginPath();
    ctx.ellipse(t.x + 2.5, t.y + 1.5, t.r * 1.05, t.r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const blob = (x: number, y: number, r: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const t of [...trees].sort((a, b) => a.y - b.y)) {
    const { x, y, r } = t;
    if (t.cypress) {
      const h = r * 2.9;
      const leaf = (k: number, colour: string, dx = 0) => {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.moveTo(x + dx, y - h * (0.5 + k * 0.5));
        ctx.quadraticCurveTo(x + dx + r * 0.95 * k, y - h * 0.32, x + dx, y + k);
        ctx.quadraticCurveTo(x + dx - r * 0.95 * k, y - h * 0.32, x + dx, y - h * (0.5 + k * 0.5));
        ctx.fill();
      };
      leaf(1.18, '#1d2a14');
      leaf(1, '#2f5a30');
      leaf(0.6, '#5d8a44', -r * 0.13);
      continue;
    }
    const cy = y - r * 0.85;
    const crown = (grow: number, colour: string) => {
      blob(x - r * 0.52, cy + r * 0.18, r * 0.62 + grow, colour);
      blob(x + r * 0.55, cy + r * 0.2, r * 0.58 + grow, colour);
      blob(x, cy - r * 0.28, r * 0.74 + grow, colour);
    };
    ctx.fillStyle = '#3a2210';
    ctx.fillRect(x - r * 0.14, cy + r * 0.4, r * 0.28, r * 0.55);
    crown(1.1, '#1d2a14');
    crown(0, '#3f6e33');
    blob(x - r * 0.2, cy - r * 0.42, r * 0.5, '#5f9142');
    blob(x - r * 0.62, cy + r * 0.04, r * 0.34, '#5f9142');
    blob(x - r * 0.32, cy - r * 0.58, r * 0.24, '#93b95a');
  }
  ctx.restore();
}

const MIST_KEY = 'season:mist';
const MIST_RES = 0.25;

/** One dark, soft mist over all the land nobody has seen, without region outlines. Null when all is seen. */
export function paintMist(
  scene: Phaser.Scene,
  geo: SeasonGeometry,
  unseen: readonly number[],
): Phaser.GameObjects.Image | null {
  if (!unseen.length) return null;
  const px = Math.ceil(geo.size * MIST_RES);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(MIST_RES, MIST_RES);
  const trace = (pts: readonly Pt[]) => {
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  ctx.fillStyle = '#2f4f4b';
  // Each pass is wider and lighter: the edge fades instead of following the border.
  for (const [blur, alpha] of [
    [0, 0.3],
    [3, 0.34],
    [7, 0.3],
  ] as const) {
    if (blur && 'filter' in ctx) ctx.filter = `blur(${blur}px)`;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (const i of unseen) trace(geo.cells[i] ?? []);
    ctx.fill();
  }
  if ('filter' in ctx) ctx.filter = 'none';
  ctx.globalAlpha = 1;
  // Mist lies on the land, not on the sea.
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  for (const { line } of geo.coasts) trace(line);
  ctx.fill();
  if (scene.textures.exists(MIST_KEY)) scene.textures.remove(MIST_KEY);
  scene.textures.addImage(MIST_KEY, canvas as unknown as HTMLImageElement);
  return scene.add
    .image(0, 0, MIST_KEY)
    .setOrigin(0, 0)
    .setScale(1 / MIST_RES)
    .setDepth(2);
}
