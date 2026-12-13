/**
 * DEV-only ground and fort art for the Tiny Swords arena. These are presentation-only shapes:
 * they never add terrain to a replay, block a cell, or calculate battle outcomes.
 */
import type Phaser from 'phaser';
import type { LegacySimLog, SimFeatureKind, SimPieceKind, SimTerrain } from '@mamalik/shared';
import { WORLD } from '../ui/kit/theme.ts';
import type { ArenaLayout } from './layout.ts';
import { logFeatures } from './timeline.ts';

type GroundLayout = Pick<ArenaLayout, 'boardX' | 'boardY' | 'cellW' | 'cellH'>;
type GroundLog =
  | (Pick<LegacySimLog, 'board' | 'terrain' | 'pieces'> & {
      readonly features?: readonly {
        readonly kind: SimFeatureKind;
        readonly x: number;
        readonly y: number;
      }[];
      readonly ford?: number;
    })
  | LegacySimLog;
function featuresOf(log: {
  readonly terrain?: SimTerrain;
  readonly ford?: number;
  readonly features?: readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[];
}): readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[] {
  if ('features' in log && Array.isArray(log.features)) return log.features;
  return logFeatures(log as LegacySimLog);
}
type Shape =
  | {
      readonly kind: 'rect' | 'ellipse';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | {
      readonly kind: 'line';
      readonly x: number;
      readonly y: number;
      readonly x2: number;
      readonly y2: number;
      readonly width: number;
    }
  | {
      readonly kind: 'triangle';
      readonly x: number;
      readonly y: number;
      readonly x2: number;
      readonly y2: number;
      readonly x3: number;
      readonly y3: number;
    };
type Mark = Shape & { readonly color: number; readonly alpha: number };
type GroundMark = Mark & { readonly cellX: number; readonly cellY: number };

/** Stable cell decoration, independent of animation time, render size, or sim RNG. */
function hash(a: number, b: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

const rect = (x: number, y: number, w: number, h: number, color: number, alpha = 1): Mark => ({
  kind: 'rect',
  x,
  y,
  w,
  h,
  color,
  alpha,
});
const ellipse = (x: number, y: number, w: number, h: number, color: number, alpha = 1): Mark => ({
  kind: 'ellipse',
  x,
  y,
  w,
  h,
  color,
  alpha,
});
const line = (
  x: number,
  y: number,
  x2: number,
  y2: number,
  width: number,
  color: number,
  alpha = 1,
): Mark => ({
  kind: 'line',
  x,
  y,
  x2,
  y2,
  width,
  color,
  alpha,
});
const triangle = (
  x: number,
  y: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  color: number,
): Mark => ({ kind: 'triangle', x, y, x2, y2, x3, y3, color, alpha: 1 });

function paint(g: Phaser.GameObjects.Graphics, marks: readonly Mark[]): void {
  for (const m of marks) {
    if (m.kind === 'line') g.lineStyle(m.width, m.color, m.alpha).lineBetween(m.x, m.y, m.x2, m.y2);
    else {
      g.fillStyle(m.color, m.alpha);
      if (m.kind === 'rect') g.fillRect(m.x, m.y, m.w, m.h);
      else if (m.kind === 'ellipse') g.fillEllipse(m.x, m.y, m.w, m.h);
      else if (m.kind === 'triangle') g.fillTriangle(m.x, m.y, m.x2, m.y2, m.x3, m.y3);
    }
  }
}

/** Low-contrast grass clusters; never draw over terrain features, the whole ford column or fort pieces. */
export function groundTexture(layout: GroundLayout, log: GroundLog): readonly GroundMark[] {
  const { boardX, boardY, cellW: cw, cellH: ch } = layout;
  const cols = log.board.cols * 2 + log.board.gap;
  const feats = featuresOf(log);
  const blocked = new Set([...feats, ...log.pieces].map((p) => `${p.x}:${p.y}`));
  const waterCols = new Set(feats.filter((f) => f.kind === 'water').map((f) => f.x));
  const marks: GroundMark[] = [];
  const density = log.terrain === 'forest' ? 0.86 : 0.7;
  for (let y = 0; y < log.board.rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (blocked.has(`${x}:${y}`) || waterCols.has(x)) continue;
      const id = y * cols + x + 1;
      const left = boardX + x * cw;
      const top = boardY + y * ch;
      const put = (mark: Mark) => marks.push({ ...mark, cellX: x, cellY: y });
      // Break the regular grid appearance: differently sized, offset patches, not a uniform cell decal.
      if (hash(id, 41) < density) {
        const cx = left + cw * (0.3 + hash(id, 11) * 0.4);
        const cy = top + ch * (0.3 + hash(id, 12) * 0.4);
        const w = cw * (0.25 + hash(id, 13) * 0.25);
        put(ellipse(cx, cy, w, ch * 0.17, 0x729d42, 0.25));
        put(ellipse(cx - cw * 0.08, cy - ch * 0.026, w * 0.55, ch * 0.09, 0xbac86e, 0.2));
      }
      // Pixel-sized grass blades on the terrain, never standalone rock-like silhouettes.
      for (let i = 0; i < 2; i++) {
        const px = left + cw * (0.18 + hash(id, 21 + i) * 0.56);
        const py = top + ch * (0.2 + hash(id, 31 + i) * 0.6);
        const u = Math.min(2, cw * 0.035, ch * 0.035);
        put(rect(px, py, 2 * u, u, 0x6f9a3a, 0.48));
        put(rect(px + u, py - u, u, u, 0xaabd66, 0.42));
      }
    }
  }
  return marks;
}

export function paintArenaGroundTexture(
  g: Phaser.GameObjects.Graphics,
  layout: GroundLayout,
  log: GroundLog,
): void {
  paint(g, groundTexture(layout, log));
}

type RoadLog = Pick<LegacySimLog, 'board' | 'ford'> & {
  readonly terrain?: SimTerrain;
  readonly features?: readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[];
};

/** Worn dirt clash-road across rows 1–3 (presentation-only, skips river columns except the ford). */
export function clashRoadMarks(layout: GroundLayout, log: RoadLog): readonly Mark[] {
  const { boardX, boardY, cellW: cw, cellH: ch } = layout;
  const cols = log.board.cols * 2 + log.board.gap;
  const feats = featuresOf(log);
  const waterCols = new Set(feats.filter((f) => f.kind === 'water').map((f) => f.x));
  const blockedRocks = new Set(feats.filter((f) => f.kind === 'rock').map((f) => `${f.x}:${f.y}`));
  const marks: Mark[] = [];
  const startRow = Math.min(1, Math.max(0, log.board.rows - 1));
  const endRow = Math.min(3, log.board.rows - 1);
  // Center track across row 2 with gentle organic spill into rows 1 and 3.
  const midRow = Math.min(2, endRow);
  for (let x = 0; x < cols; x++) {
    const isWaterCol = waterCols.has(x);
    const roadRows = isWaterCol && log.ford !== undefined ? [log.ford] : [startRow, midRow, endRow];
    for (const y of new Set(roadRows)) {
      if (isWaterCol && y !== log.ford) continue;
      if (blockedRocks.has(`${x}:${y}`)) continue;
      const cx = boardX + (x + 0.5) * cw;
      const cy = boardY + (y + 0.5) * ch;
      const isCenter = y === midRow || (isWaterCol && y === log.ford);
      const w = cw * (isCenter ? 0.96 : 0.62);
      const h = ch * (isCenter ? 0.46 : 0.24);
      const jitterY = (hash(x * 13 + y, 7) - 0.5) * ch * 0.08;
      marks.push(ellipse(cx, cy + jitterY, w, h, 0xb89d68, isCenter ? 0.34 : 0.2));
      marks.push(ellipse(cx, cy + jitterY + ch * 0.02, w * 0.72, h * 0.58, 0x9b7e4c, isCenter ? 0.26 : 0.14));
      for (let p = 0; p < 2; p++) {
        const px = cx + (hash(x * 7 + p, y * 11) - 0.5) * w * 0.7;
        const py = cy + jitterY + (hash(y * 17 + p, x * 5) - 0.5) * h * 0.5;
        marks.push(rect(px, py, Math.max(1.5, cw * 0.045), Math.max(1.5, ch * 0.025), 0x7a623c, 0.35));
      }
    }
  }
  return marks;
}

export function paintClashRoad(g: Phaser.GameObjects.Graphics, layout: GroundLayout, log: RoadLog): void {
  paint(g, clashRoadMarks(layout, log));
}

export interface FortArt {
  readonly kind: Exclude<SimPieceKind, 'tower'>;
  readonly x: number;
  readonly y: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly broken: boolean;
}

/** Pure fence/wall silhouette and state art. Keep the original front-edge footprint and HP semantics. */
export function fortTexture(art: FortArt): readonly Mark[] {
  const { x, y, cellW: cw, cellH: ch } = art;
  const isWall = art.kind === 'wall';
  const pw = cw * (isWall ? 0.3 : 0.24);
  const left = x - cw * 0.5 - pw * 0.45;
  const top = y - ch * 0.48;
  const height = ch * 0.92;
  const u = Math.max(0.5, Math.min(2, pw * 0.14));
  const marks: Mark[] = [ellipse(left + pw * 0.5, y + ch * 0.36, pw * 1.8, ch * 0.28, 0x3f4f2d, 0.22)];
  if (art.broken) {
    // Persistent, low-profile, separated rubble follows the logged broken state only.
    for (let i = 0; i < 7; i++) {
      const rx = left - u + hash(i + 1, 14) * pw * 0.9;
      const ry = y + ch * (0.06 + hash(i + 1, 64) * 0.31);
      const rw = pw * (0.24 + hash(i + 1, 45) * 0.28);
      const rh = ch * 0.06;
      marks.push(rect(rx, ry, rw, rh, isWall ? 0x74766d : 0x6b4528));
      marks.push(rect(rx, ry, rw * 0.85, rh * 0.5, isWall ? 0xb5b1a3 : 0xb07a4c));
    }
    return marks;
  }
  if (isWall) {
    // Dark base, sunlit masonry, cap relief and crenels. Offset seams read as stone blocks.
    marks.push(rect(left + u, top + u, pw + u, height, 0x74766d));
    marks.push(rect(left - 0.5, top - 0.5, pw + 1, height + 1, WORLD.ink));
    marks.push(rect(left, top, pw, height, 0xb5b1a3));
    const courses = 6;
    for (let i = 0; i < courses; i++) {
      const by = top + (i * height) / courses;
      marks.push(rect(left + u * 0.4, by + u * 0.5, pw - u, u, 0xd7d1b9, 0.85));
      if (i > 0) marks.push(line(left, by, left + pw, by, 1, 0x6e6a5e, 0.8));
      const mx = left + pw * (i % 2 ? 0.34 : 0.65);
      marks.push(line(mx, by + u, mx, by + height / courses, 1, 0x8c8b7c, 0.75));
    }
    for (let i = 0; i < 4; i++) {
      const cy = top + ((i + 0.25) * height) / 4;
      marks.push(rect(left - u * 2, cy, u * 2.4, height / 8, WORLD.ink));
      marks.push(rect(left - u * 1.65, cy + u * 0.4, u * 2, height / 8 - u * 0.8, 0xd7d1b9));
    }
  } else {
    // Wooden stakes with lit tips and shaded faces; cross-bars bind the five stakes.
    const stakes = 5;
    for (let i = 0; i < stakes; i++) {
      const sy = top + (i * height) / stakes;
      const sx = left + (i % 2) * pw * 0.4;
      const sw = pw * 0.6;
      const sh = height / stakes;
      marks.push(triangle(sx, sy + u * 2, sx + sw, sy + u * 2, sx + sw / 2, sy, WORLD.ink));
      marks.push(rect(sx, sy + u * 2, sw, sh - u * 2, WORLD.ink));
      marks.push(rect(sx + u * 0.4, sy + u * 2, sw - u * 0.8, sh - u * 2.4, 0x8a5a3a));
      marks.push(rect(sx + u * 0.6, sy + u * 2, u * 0.65, sh - u * 2.4, 0xb07a4c));
    }
    for (const ry of [top + height * 0.3, top + height * 0.72]) {
      marks.push(rect(left - u, ry, pw + u * 2, u * 2.8, WORLD.ink));
      marks.push(rect(left - u * 0.6, ry + u * 0.3, pw + u * 1.2, u * 1.8, 0xb07a4c));
    }
  }
  const worn = Math.max(0, Math.min(1, art.hp / Math.max(1, art.maxHp)));
  if (worn < 0.6) {
    marks.push(
      line(left + pw * 0.2, top + height * 0.2, left + pw * 0.7, top + height * 0.45, 2, WORLD.ink, 0.9),
    );
    if (worn < 0.3)
      marks.push(
        line(left + pw * 0.8, top + height * 0.55, left + pw * 0.25, top + height * 0.85, 2, WORLD.ink, 0.9),
      );
  }
  // Retain the existing small HP strip. Its length is derived from the replay's HP.
  marks.push(rect(left - 2, top - 7, pw + 4, 5, WORLD.ink));
  marks.push(
    rect(
      left - 1,
      top - 6,
      Math.max(1, (pw + 2) * worn),
      3,
      worn > 0.5 ? 0x5a9a4a : worn > 0.25 ? 0xd9a23b : 0xb8453b,
    ),
  );
  return marks;
}

export function paintFortV2(g: Phaser.GameObjects.Graphics, art: FortArt): void {
  paint(g, fortTexture(art));
}
