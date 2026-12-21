/**
 * Painted marks drawn once into canvas textures (gradients, soft highlights, warm ink edge) so small map and UI
 * pieces match the painterly art (docs/decisions.md 2026-12-20, one painted style). Keys are cached per scene
 * texture manager; drawing happens only the first time a key is asked for.
 */
import type Phaser from 'phaser';
import { WORLD } from './theme.ts';

/** Lighten (amount > 0, towards white) or darken (amount < 0, towards black) a 0xRRGGBB colour. */
export function shade(color: number, amount: number): number {
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const ch = (s: number) => Math.round(((color >> s) & 255) + (t - ((color >> s) & 255)) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export const css = (c: number, a = 1): string => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

const INK = WORLD.ink;
const BRASS = 0xd9a441;

/** Draw into a new canvas texture once; returns the key. Falls back to the key alone when no canvas exists. */
export function paintedTexture(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): string {
  if (scene.textures.exists(key)) return key;
  if (typeof document === 'undefined' || typeof scene.textures.createCanvas !== 'function') return key;
  const tex = scene.textures.createCanvas(key, w, h);
  const ctx = tex?.getContext();
  if (!tex || !ctx) return key;
  draw(ctx);
  tex.refresh();
  return key;
}

function brassRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, width: number) {
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, css(shade(BRASS, 0.55)));
  g.addColorStop(0.45, css(BRASS));
  g.addColorStop(1, css(shade(BRASS, -0.45)));
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = width;
  ctx.strokeStyle = g;
  ctx.stroke();
}

function inkCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, width: number) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = width;
  ctx.strokeStyle = css(INK);
  ctx.stroke();
}

function softShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a: number,
) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
  g.addColorStop(0, css(INK, a));
  g.addColorStop(1, css(INK, 0));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  ctx.translate(-cx, -cy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * A round enamel gem in a brass setting (owner-colour dot beside names and chips). 48×48 px, show it at
 * 8–16 px. Light from the upper left.
 */
export function gemKey(scene: Phaser.Scene, color: number): string {
  return paintedTexture(scene, `paint:gem:${color.toString(16)}`, 48, 48, (ctx) => {
    const c = 24;
    ctx.beginPath();
    ctx.arc(c, c, 20, 0, Math.PI * 2);
    const fill = ctx.createRadialGradient(c - 7, c - 8, 2, c, c, 20);
    fill.addColorStop(0, css(shade(color, 0.55)));
    fill.addColorStop(0.5, css(color));
    fill.addColorStop(1, css(shade(color, -0.4)));
    ctx.fillStyle = fill;
    ctx.fill();
    brassRing(ctx, c, c, 19, 5);
    inkCircle(ctx, c, c, 22, 3);
    ctx.beginPath();
    ctx.ellipse(c - 6, c - 7, 6, 3.5, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fill();
  });
}

/** Empty build slot: a sunken limestone plate in a brass rim on a soft shadow. 96×64 px, show at ~40 px wide. */
export function pedestalKey(scene: Phaser.Scene): string {
  return paintedTexture(scene, 'paint:pedestal', 96, 64, (ctx) => {
    softShadow(ctx, 52, 38, 44, 20, 0.35);
    ctx.save();
    ctx.translate(48, 32);
    ctx.scale(1, 0.62);
    ctx.beginPath();
    ctx.arc(0, 0, 40, 0, Math.PI * 2);
    const stone = ctx.createLinearGradient(-40, -40, 40, 40);
    stone.addColorStop(0, css(0xf6e7c4));
    stone.addColorStop(1, css(0xc9a774));
    ctx.fillStyle = stone;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = css(INK);
    ctx.stroke();
    brassRing(ctx, 0, 0, 34, 4);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    const well = ctx.createRadialGradient(-6, -8, 2, 0, 0, 26);
    well.addColorStop(0, css(0xe9d6ac));
    well.addColorStop(1, css(0xb58e5a));
    ctx.fillStyle = well;
    ctx.fill();
    ctx.restore();
  });
}

/** Gold selection ring with a soft glow, 128×128 px (radius ~44 px at 1×). */
export function selectRingKey(scene: Phaser.Scene): string {
  return paintedTexture(scene, 'paint:select', 128, 128, (ctx) => {
    const c = 64;
    const glow = ctx.createRadialGradient(c, c, 34, c, c, 62);
    glow.addColorStop(0, 'rgba(255,214,90,0)');
    glow.addColorStop(0.45, 'rgba(255,214,90,0.5)');
    glow.addColorStop(1, 'rgba(255,214,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    inkCircle(ctx, c, c, 44, 9);
    brassRing(ctx, c, c, 44, 6);
    ctx.beginPath();
    ctx.arc(c, c, 44, Math.PI * 1.05, Math.PI * 1.55);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,248,220,0.9)';
    ctx.stroke();
  });
}
