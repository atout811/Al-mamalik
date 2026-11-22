/**
 * Capital site art (M5 step 3): deposit patches, the walled compound and the placement ghost.
 * Phaser drawing only; the rules (what is legal, how much it makes) live in `@mamalik/shared`.
 * Pack sprites: trees and rocks (Tiny Swords, "ts:" keys, credits in docs/m4-assets.md); water, furrows and
 * the compound outline are drawn with Graphics, so no extra art is needed.
 */
import type Phaser from 'phaser';
import { CAPITAL_SITE, DEPOSITS, PLACED_BUILDINGS, type Deposit, type DepositKind } from '@mamalik/shared';
import { COLORS, kitText } from '../ui/kit/index.ts';
import { CAPITAL_PROPS } from './capitalArt.ts';
import { at, CELL } from './townLayout.ts';
import { townDepth } from './townArt.ts';

export const DEPOSIT_TINT: Readonly<Record<DepositKind, number>> = {
  forest: 0x2f6b3a,
  fertile: 0xd9b24c,
  stone: 0x9a9388,
  iron: 0x5b6f94,
  water: 0x348780,
};

/** Which building works each deposit (for the hint text). */
export const DEPOSIT_BUILDING_AR: Readonly<Record<DepositKind, string>> = {
  forest: 'حطّاب',
  fertile: 'مزرعة',
  stone: 'محجر',
  iron: 'منجم',
  water: 'مية للري',
};

const hash = (a: number, b: number): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export interface SiteInput {
  deposits: readonly Deposit[];
  /** Cells under a building: no decoration there. */
  covered: ReadonlySet<string>;
  /** Deposit kinds whose working building is not built or ordered yet (they get a hammer). */
  open: ReadonlySet<DepositKind>;
  editing: boolean;
  reduced: boolean;
}

export interface SiteOut {
  objs: Phaser.GameObjects.GameObject[];
  bobbers: Phaser.GameObjects.Image[];
  labels: Phaser.GameObjects.Text[];
}

/** Dashed line between two world points. */
export function dashed(
  g: Phaser.GameObjects.Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dash = 14,
): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  for (let d = 0; d < len; d += dash * 2) {
    const e = Math.min(len, d + dash);
    g.lineBetween(
      x1 + ((x2 - x1) * d) / len,
      y1 + ((y2 - y1) * d) / len,
      x1 + ((x2 - x1) * e) / len,
      y1 + ((y2 - y1) * e) / len,
    );
  }
}

/** Walls compound outline, the exposed ring outside it, and every deposit patch. */
export function drawSite(scene: Phaser.Scene, input: SiteInput, iconHammer: string): SiteOut {
  const out: SiteOut = { objs: [], bobbers: [], labels: [] };
  const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => (out.objs.push(o), o);
  const { minCol, minRow, maxCol, maxRow } = CAPITAL_SITE.walls;
  const dim = input.editing ? 0.35 : 1;
  const palms = scene.textures.exists(CAPITAL_PROPS) && scene.textures.get(CAPITAL_PROPS).has('palms');

  // The ring outside the walls: faint red, a raid can reach it later (M5 step 8).
  const [x0, y0] = at(minCol, minRow);
  const [x1, y1] = at(maxCol, maxRow);
  const [gx0, gy0] = at(0, 0);
  const [gx1, gy1] = at(20, 20);
  const ring = scene.add.graphics().setDepth(2).setAlpha(dim);
  ring.fillStyle(0xd81b1b, 0.1);
  ring.fillRect(gx0, gy0, gx1 - gx0, y0 - gy0);
  ring.fillRect(gx0, y1, gx1 - gx0, gy1 - y1);
  ring.fillRect(gx0, y0, x0 - gx0, y1 - y0);
  ring.fillRect(x1, y0, gx1 - x1, y1 - y0);
  ring.lineStyle(4, 0xf2c14e, 0.8);
  dashed(ring, x0, y0, x1, y0, 22);
  dashed(ring, x1, y0, x1, y1, 22);
  dashed(ring, x1, y1, x0, y1, 22);
  dashed(ring, x0, y1, x0, y0, 22);
  keep(ring);
  if (!input.editing) {
    const tag = kitText(scene, gx0 + 8, gy0 + 6, 'برّه السور · الغارة توصله', {
      size: 13,
      bold: true,
      color: '#ffd6d0',
      stroke: '#5a1410',
      align: 'start',
    })
      .setOrigin(0, 0)
      .setDepth(2);
    out.labels.push(tag);
    keep(tag);
  }

  for (const d of input.deposits) {
    const [px, py] = at(d.col, d.row);
    const w = d.w * CELL;
    const h = d.h * CELL;
    const g = scene.add.graphics().setDepth(2).setAlpha(dim);
    const tint = DEPOSIT_TINT[d.kind];
    if (d.kind === 'water') {
      g.fillStyle(0x49533c, 0.75).fillRoundedRect(px + 3, py + 4, w - 6, h - 6, 31);
      g.fillStyle(tint, 0.92).fillRoundedRect(px + 8, py + 9, w - 16, h - 16, 25);
      g.lineStyle(2, 0x90bfb0, 0.4);
      for (let i = 0; i < d.w * d.h; i++) {
        const cx = px + 16 + hash(d.col + i, d.row) * (w - 52);
        const cy = py + 18 + hash(d.row + i, d.col) * (h - 40);
        g.lineBetween(cx, cy, cx + 22, cy);
        g.lineBetween(cx + 6, cy + 8, cx + 28, cy + 8);
      }
    } else {
      g.fillStyle(tint, d.kind === 'fertile' ? 0.38 : 0.34).fillRoundedRect(px + 3, py + 3, w - 6, h - 6, 14);
      if (d.kind === 'fertile') {
        g.lineStyle(3, 0x8a6a22, 0.55);
        for (let r = 1; r < d.h * 3; r++)
          g.lineBetween(px + 10, py + (r * h) / (d.h * 3), px + w - 10, py + (r * h) / (d.h * 3));
      }
      g.lineStyle(3, tint, 0.9).strokeRoundedRect(px + 3, py + 3, w - 6, h - 6, 14);
    }
    keep(g);

    // decoration: trees, rocks, ore, wheat
    if (d.kind !== 'water') {
      for (let r = 0; r < d.h; r++) {
        for (let c = 0; c < d.w; c++) {
          const key = `${d.col + c},${d.row + r}`;
          if (input.covered.has(key)) continue;
          const n = hash(d.col + c * 3.3, d.row + r * 5.1);
          const sx = px + (c + 0.5) * CELL + (n - 0.5) * 18;
          const sy = py + (r + 0.9) * CELL;
          let texture: string;
          let scale = 0.5;
          let tintColor: number | undefined;
          if (d.kind === 'forest') {
            if (palms) {
              if ((r + c) % 2 === 0)
                keep(
                  scene.add
                    .image(sx, sy, CAPITAL_PROPS, 'palms')
                    .setOrigin(0.5, 0.95)
                    .setScale(0.29 + n * 0.09)
                    .setFlipX(n < 0.5)
                    .setAlpha(dim)
                    .setDepth(townDepth(sy)),
                );
              continue;
            }
            if (n > 0.85) continue;
            texture = `ts:tree:${1 + (Math.floor(n * 40) % 4)}`;
            scale = 0.5;
          } else if (d.kind === 'stone') {
            if (n > 0.7) continue;
            texture = `ts:rock:${1 + (Math.floor(n * 40) % 4)}`;
            scale = 0.7;
          } else if (d.kind === 'iron') {
            texture = `ts:goldstone:${1 + (Math.floor(n * 40) % 4)}`;
            scale = 0.7;
            tintColor = 0x9fb4de;
          } else {
            if (n > 0.55) continue;
            texture = `ts:bush:${1 + (Math.floor(n * 40) % 4)}`;
            scale = 0.42;
            tintColor = 0xf0d36a;
          }
          const s = scene.add
            .sprite(sx, sy, texture)
            .setOrigin(0.5, 0.9)
            .setScale(scale)
            .setDepth(townDepth(sy))
            .setAlpha(dim);
          if (tintColor !== undefined) s.setTint(tintColor);
          if (scene.anims.exists(texture) && !input.reduced) {
            s.play(texture);
            s.anims.setProgress(n);
          }
          keep(s);
        }
      }
    }

    const worth = d.kind !== 'water' && input.open.has(d.kind);
    const note =
      d.kind === 'water'
        ? DEPOSITS.water.nameAr
        : `${DEPOSITS[d.kind].nameAr} · ${DEPOSIT_BUILDING_AR[d.kind]}`;
    if (!input.editing) {
      const label = kitText(scene, px + w / 2, py + h - 6, d.outer ? `${note} · برّه السور` : note, {
        size: 18,
        bold: true,
        color: d.outer ? '#ffd6d0' : COLORS.cream,
        stroke: d.outer ? '#5a1410' : '#1d2733',
        align: 'center',
      }).setDepth(2000);
      out.labels.push(label);
      keep(label);
    }
    if (worth && !input.editing) {
      const icon = scene.add
        .image(px + w / 2, py + h / 2 - 6, iconHammer)
        .setScale(0.45)
        .setDepth(8000)
        .setAlpha(0.95);
      out.bobbers.push(icon);
      keep(icon);
    }
  }
  return out;
}

export interface GhostInput {
  col: number;
  row: number;
  size: number;
  ok: boolean;
  route: { from: readonly [number, number]; to: readonly [number, number] } | null;
}

/** The footprint under a building being placed, plus the dashed route to the stockpile. */
export function drawGhostGround(scene: Phaser.Scene, ghost: GhostInput): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics().setDepth(7000);
  const [x, y] = at(ghost.col, ghost.row);
  const side = ghost.size * CELL;
  const color = ghost.ok ? 0x6fcf5a : 0xe05a4a;
  g.fillStyle(color, 0.3).fillRoundedRect(x + 2, y + 2, side - 4, side - 4, 8);
  g.lineStyle(4, 0x1d2733, 0.7).strokeRoundedRect(x + 2, y + 2, side - 4, side - 4, 8);
  g.lineStyle(3, color, 1).strokeRoundedRect(x + 2, y + 2, side - 4, side - 4, 8);
  if (ghost.route) {
    const [ax, ay] = at(ghost.route.from[0], ghost.route.from[1]);
    const [bx, by] = at(ghost.route.to[0], ghost.route.to[1]);
    g.lineStyle(6, 0x1d2733, 0.55);
    dashed(g, ax, ay, bx, by, 16);
    g.lineStyle(3, 0xf2c14e, 1);
    dashed(g, ax, ay, bx, by, 16);
    g.fillStyle(0xf2c14e, 1).fillCircle(bx, by, 7);
    g.lineStyle(2, 0x1d2733, 1).strokeCircle(bx, by, 7);
  }
  return g;
}

/** Which deposit kinds a placed building type works (for "open" hints). */
export const kindOf = (type: string): DepositKind | null =>
  (PLACED_BUILDINGS as Record<string, { deposit: DepositKind } | undefined>)[type]?.deposit ?? null;
