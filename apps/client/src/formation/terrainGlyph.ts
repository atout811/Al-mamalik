/**
 * Small round terrain marks (formation editor; the arena reuses the water and leaf shapes): a paper disc,
 * 22 px, with a drawn glyph. Drawn, not text, so no font is needed for the symbol.
 */
import type Phaser from 'phaser';
import type { TerrainEffectKind } from '@mamalik/shared';
import { WORLD } from '../ui/kit/index.ts';

const INK = WORLD.ink;
export const GLYPH_R = 11;

/** Draws the mark centred on (0, 0) of `g`. */
export function drawTerrainGlyph(g: Phaser.GameObjects.Graphics, effect: TerrainEffectKind): void {
  const disc = effect === 'water' ? 0xd6ecf2 : effect === 'ford' ? 0xece3c8 : WORLD.paper;
  g.fillStyle(disc, 1).lineStyle(1.5, INK, 1);
  g.fillCircle(0, 0, GLYPH_R).strokeCircle(0, 0, GLYPH_R);
  switch (effect) {
    case 'water':
      g.lineStyle(2, 0x3b7fb0, 1);
      for (const dy of [-3, 3]) {
        g.beginPath();
        g.moveTo(-6, dy);
        for (let i = 1; i <= 4; i++) g.lineTo(-6 + i * 3, dy + (i % 2 ? -2 : 0));
        g.strokePath();
      }
      return;
    case 'ford':
      g.fillStyle(0x9d998b, 1).lineStyle(1, INK, 1);
      for (const [x, y] of [
        [-5, 3],
        [0, -2],
        [5, 3],
      ] as const)
        g.fillEllipse(x, y, 5, 3.5).strokeEllipse(x, y, 5, 3.5);
      return;
    case 'tree':
    case 'tree_near':
      g.fillStyle(effect === 'tree' ? 0x3f7d3a : 0x6ea64a, 1).lineStyle(1, INK, 1);
      g.fillTriangle(0, -7, -6, 3, 6, 3).strokeTriangle(0, -7, -6, 3, 6, 3);
      g.fillStyle(0x7a4a2a, 1).fillRect(-1.5, 3, 3, 4);
      return;
    case 'rock':
      g.fillStyle(0x9d998b, 1).lineStyle(1, INK, 1);
      g.fillTriangle(-7, 5, -1, -5, 6, 5).strokeTriangle(-7, 5, -1, -5, 6, 5);
      return;
    case 'high_ground':
      g.fillStyle(0x8d8576, 1).lineStyle(1, INK, 1);
      g.fillTriangle(-8, 6, -2, -4, 4, 6).strokeTriangle(-8, 6, -2, -4, 4, 6);
      g.fillStyle(0xf2c14e, 1).fillTriangle(5, -7, 1, -2, 9, -2);
      g.fillRect(4, -2, 2, 5);
      return;
  }
}
