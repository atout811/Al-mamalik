/**
 * Secondary identity cue (docs/visual-language.md "Player colours"):
 * each colour index pairs with one crisp geometric emblem (`FLAG_SYMBOLS`), used on room flags,
 * circular medallions (`emblemIconKey`) in nameplates/headers, and Mamluk banners.
 */
import type Phaser from 'phaser';
import { PLAYER_COLORS, playerColor, WORLD } from './kit/theme.ts';

export const FLAG_SYMBOLS = [
  'disc',
  'diamond',
  'triangle',
  'square',
  'cross',
  'ring',
  'crescent',
  'saltire',
  'bars',
  'dots',
  'chevron',
  'star',
] as const;

export type EmblemSymbol = (typeof FLAG_SYMBOLS)[number];

/** Maps a kingdom colour index to its emblem symbol, or `null` for neutral/bandits (`null`/`< 0`). */
export function emblemForColor(color: number | null | undefined): EmblemSymbol | null {
  if (color === null || color === undefined || color < 0) return null;
  return FLAG_SYMBOLS[(color % PLAYER_COLORS.length) % FLAG_SYMBOLS.length] ?? 'disc';
}

/** Colours 13–20 reuse the first eight symbols in ink on paper instead of paper on ink, so no two kingdoms match. */
export const isDarkEmblem = (color: number): boolean => color % PLAYER_COLORS.length >= FLAG_SYMBOLS.length;

/** Fill and outline for a colour's symbol. */
export const emblemColors = (color: number): [fill: number, stroke: number] =>
  isDarkEmblem(color) ? [WORLD.ink, WORLD.paper] : [WORLD.paper, WORLD.ink];

function drawPolygon(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  pts: readonly (readonly [number, number])[],
  closeAndStroke = true,
): void {
  if (pts.length === 0) return;
  g.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) g.moveTo(cx + px, cy + py);
    else g.lineTo(cx + px, cy + py);
  });
  g.closePath();
  g.fillPath();
  if (closeAndStroke) g.strokePath();
}

/** Draws one of the 12 emblem symbols centred at `(x, y)` onto `g`. */
export function drawEmblemSymbol(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  symbol: EmblemSymbol,
  radius = 6.5,
  fill: number = WORLD.paper,
  stroke: number = WORLD.ink,
): void {
  const r = radius;
  const k = r / 6.5;
  const lineW = Math.max(1.2, 2 * k);
  g.fillStyle(fill, 1);
  g.lineStyle(lineW, stroke, 1);

  switch (symbol) {
    case 'disc':
      g.fillCircle(x, y, r).strokeCircle(x, y, r);
      break;
    case 'diamond':
      drawPolygon(g, x, y, [
        [0, -r - 1 * k],
        [r, 0],
        [0, r + 1 * k],
        [-r, 0],
      ]);
      break;
    case 'triangle':
      drawPolygon(g, x, y, [
        [0, -r],
        [r, r * 0.8],
        [-r, r * 0.8],
      ]);
      break;
    case 'square':
      g.fillRect(x - r + 1 * k, y - r + 1 * k, 2 * r - 2 * k, 2 * r - 2 * k).strokeRect(
        x - r + 1 * k,
        y - r + 1 * k,
        2 * r - 2 * k,
        2 * r - 2 * k,
      );
      break;
    case 'cross': {
      const arm = 2.5 * k;
      drawPolygon(g, x, y, [
        [-arm, -r],
        [arm, -r],
        [arm, -arm],
        [r, -arm],
        [r, arm],
        [arm, arm],
        [arm, r],
        [-arm, r],
        [-arm, arm],
        [-r, arm],
        [-r, -arm],
        [-arm, -arm],
      ]);
      break;
    }
    case 'ring':
      g.lineStyle(5 * k, stroke, 1).strokeCircle(x, y, r - 1 * k);
      g.lineStyle(2.5 * k, fill, 1).strokeCircle(x, y, r - 1 * k);
      break;
    case 'crescent':
      g.fillCircle(x, y, r).strokeCircle(x, y, r);
      g.fillStyle(stroke, 1).fillCircle(x + 3.5 * k, y - 1 * k, Math.max(1, r - 1.5 * k));
      break;
    case 'saltire':
      g.lineStyle(6 * k, stroke, 1)
        .lineBetween(x - r, y - r, x + r, y + r)
        .lineBetween(x + r, y - r, x - r, y + r);
      g.lineStyle(3 * k, fill, 1)
        .lineBetween(x - r + 1 * k, y - r + 1 * k, x + r - 1 * k, y + r - 1 * k)
        .lineBetween(x + r - 1 * k, y - r + 1 * k, x - r + 1 * k, y + r - 1 * k);
      break;
    case 'bars':
      for (const dy of [-4.5 * k, 1.5 * k])
        g.fillRect(x - r, y + dy, 2 * r, 3.5 * k).strokeRect(x - r, y + dy, 2 * r, 3.5 * k);
      break;
    case 'dots':
      for (const dx of [-3.8 * k, 3.8 * k]) g.fillCircle(x + dx, y, 3.4 * k).strokeCircle(x + dx, y, 3.4 * k);
      break;
    case 'chevron':
      drawPolygon(g, x, y, [
        [-r, -r * 0.6],
        [0, r * 0.3],
        [r, -r * 0.6],
        [r, r * 0.2],
        [0, r],
        [-r, r * 0.2],
      ]);
      break;
    case 'star':
      drawPolygon(
        g,
        x,
        y,
        Array.from({ length: 10 }, (_, i) => {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const rr = i % 2 ? r * 0.45 : r + 1 * k;
          return [Math.cos(a) * rr, Math.sin(a) * rr] as const;
        }),
      );
      break;
  }
}

/**
 * Caches and returns a crisp `24×24` circular emblem medallion texture key for `color`
 * (or neutral bandit crossbar mark when `color` is `null`/`undefined`/`< 0`). Idempotent.
 */
export function emblemIconKey(scene: Phaser.Scene, color: number | null | undefined): string {
  const isNeutral = color === null || color === undefined || color < 0;
  const idx = isNeutral ? 'neutral' : color % PLAYER_COLORS.length;
  const key = `mm:emblem:${idx}`;
  if (scene.textures.exists(key)) return key;

  const g = scene.make.graphics({}, false);
  const bg = typeof idx === 'number' ? playerColor(idx) : WORLD.neutral;
  g.fillStyle(bg, 1).lineStyle(2, WORLD.ink, 1);
  g.fillCircle(12, 12, 10.5).strokeCircle(12, 12, 10.5);

  if (typeof idx === 'number') {
    const sym = emblemForColor(idx) ?? 'disc';
    drawEmblemSymbol(g, 12, 12, sym, 5.2, ...emblemColors(idx));
  } else {
    // Neutral bandits: crossed iron/paper mark inside the slate medallion.
    g.lineStyle(2.4, WORLD.paper, 1).lineBetween(7.5, 7.5, 16.5, 16.5).lineBetween(16.5, 7.5, 7.5, 16.5);
    g.fillStyle(WORLD.paper, 1).fillCircle(12, 12, 2);
  }

  g.generateTexture(key, 24, 24);
  g.destroy();
  return key;
}
