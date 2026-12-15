/**
 * Crisp vector chrome: round seals and glyphs drawn with Phaser Graphics, never scaled pixel art.
 * Parchment, gold and ink: an ink disc with a gold ring and a cream glyph; the active seal is a filled gold disc
 * with an ink glyph and a soft glow; an alarm seal is red. Glyphs live in a 24x24 box centred on (0,0).
 * The game that draws these must be created with `UI_GAME_CONFIG` (antialias on) so edges are smooth at DPR 3.
 */
import Phaser from 'phaser';

export type GlyphName =
  | 'map'
  | 'capital'
  | 'armies'
  | 'pacts'
  | 'journal'
  | 'more'
  | 'bell'
  | 'back'
  | 'fit'
  | 'banner'
  | 'list'
  | 'plus'
  | 'minus';
export type SealState = 'idle' | 'active' | 'alarm' | 'pressed';

/**
 * Game-config fragment for chrome canvases: smooth vector edges. Spread into `new Phaser.Game({...})`.
 * No stencil buffers: nothing here uses stencil masks, and they cost as much memory as the picture itself.
 */
export const UI_GAME_CONFIG = {
  pixelArt: false,
  roundPixels: false,
  antialias: true,
  stencil: false,
} as const;

const INK = 0x1b1410;
const INK_SOFT = 0x3a2c20;
const GOLD = 0xf2c14e;
const GOLD_DEEP = 0xc58f2a;
const CREAM = 0xf4ead2;
const RED = 0xb8453b;
const RED_DEEP = 0x7e2a24;

const P = (x: number, y: number) => new Phaser.Math.Vector2(x, y);

/** Paint a seal of radius `r` into `gr` (clears it first). */
export function paintSeal(gr: Phaser.GameObjects.Graphics, r: number, state: SealState): void {
  gr.clear();
  const active = state === 'active';
  const alarm = state === 'alarm';
  const pressed = state === 'pressed';
  const fill = alarm ? RED : active ? GOLD : pressed ? INK_SOFT : INK;
  const rim = alarm ? CREAM : active ? GOLD_DEEP : GOLD;
  if (active) {
    gr.fillStyle(GOLD, 0.18).fillCircle(0, 0, r + 4);
    gr.fillStyle(GOLD, 0.16).fillCircle(0, 0, r + 2);
  }
  gr.fillStyle(0x000000, 0.35).fillCircle(0, 1.5, r); // soft drop shadow
  gr.fillStyle(alarm ? RED_DEEP : fill, 1).fillCircle(0, 0, r);
  gr.fillStyle(fill, 1).fillCircle(0, -0.5, r - 1.5);
  gr.lineStyle(Math.max(1.5, r / 11), rim, 1).strokeCircle(0, 0, r - 0.75);
  if (!active && !alarm) gr.lineStyle(1, GOLD, 0.35).strokeCircle(0, 0, r - 3.5);
}

/** Colour a glyph should have on a seal in `state`. */
export const glyphColor = (state: SealState): number => (state === 'active' ? INK : CREAM);

/** Standalone tool seal with a press state and a hit area the size of the seal. */
export function glyphSeal(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  glyph: GlyphName,
  onTap: () => void,
  alarm = false,
): Phaser.GameObjects.Container {
  const base = scene.add.graphics();
  const picture = scene.add.graphics();
  paintGlyph(picture, glyph, glyphColor('idle'));
  const seal = scene.add.container(x, y, [base, picture]);
  seal.setSize(radius * 2, radius * 2).setInteractive({ useHandCursor: true });
  let held = false;
  const press = (on: boolean) => {
    held = on;
    paintSeal(base, radius, alarm ? 'alarm' : on ? 'pressed' : 'idle');
    picture.y = on ? 1 : 0;
  };
  press(false);
  seal.on('pointerdown', () => press(true));
  seal.on('pointerout', () => press(false));
  seal.on('pointerupoutside', () => press(false));
  seal.on('pointerup', () => {
    if (!held) return;
    press(false);
    onTap();
  });
  return seal;
}

/** Draw `name` (24x24 box) into `gr` in `color`; the graphics is cleared first. Scale the object to resize. */
export function paintGlyph(gr: Phaser.GameObjects.Graphics, name: GlyphName, color: number): void {
  gr.clear();
  gr.fillStyle(color, 1);
  gr.lineStyle(2.4, color, 1);
  const line = (...pts: [number, number][]) =>
    gr.strokePoints(
      pts.map(([x, y]) => P(x, y)),
      false,
    );
  const poly = (...pts: [number, number][]) =>
    gr.fillPoints(
      pts.map(([x, y]) => P(x, y)),
      true,
    );
  switch (name) {
    case 'map':
      // Folded map: three panels with fold lines.
      poly([-10, -6], [-3.6, -9], [-3.6, 9], [-10, 12]);
      poly([-2.2, -9], [2.2, -9], [2.2, 9], [-2.2, 9]);
      poly([3.6, -9], [10, -6], [10, 12], [3.6, 9]);
      break;
    case 'capital':
      // Castle: battlements, body, arched gate.
      poly(
        [-10, -9],
        [-6, -9],
        [-6, -5],
        [-2, -5],
        [-2, -9],
        [2, -9],
        [2, -5],
        [6, -5],
        [6, -9],
        [10, -9],
        [10, 10],
        [-10, 10],
      );
      gr.fillStyle(color === INK ? GOLD : INK, 1);
      gr.fillRoundedRect(-3, 2, 6, 8, { tl: 3, tr: 3, bl: 0, br: 0 });
      break;
    case 'armies':
      // Two crossed swords.
      gr.lineStyle(3, color, 1);
      line([-9, -9], [8, 8]);
      line([9, -9], [-8, 8]);
      gr.lineStyle(2.6, color, 1);
      line([-9, 4], [-4, -1]);
      line([9, 4], [4, -1]);
      gr.fillCircle(-9.5, -9.5, 1.6).fillCircle(9.5, -9.5, 1.6);
      break;
    case 'pacts':
      // A rolled scroll with text lines.
      gr.fillRoundedRect(-7, -9, 14, 18, 2);
      gr.fillCircle(-7, -9, 2.6).fillCircle(7, 9, 2.6).fillCircle(7, -9, 2.6).fillCircle(-7, 9, 2.6);
      gr.fillStyle(color === INK ? GOLD : INK, 1);
      for (const y of [-4, 0, 4]) gr.fillRect(-4, y - 0.8, 8, 1.6);
      break;
    case 'journal':
      // Open book.
      gr.fillRoundedRect(-11, -8, 10.4, 16, 2).fillRoundedRect(0.6, -8, 10.4, 16, 2);
      gr.fillStyle(color === INK ? GOLD : INK, 1);
      for (const y of [-4, 0, 4]) {
        gr.fillRect(-9, y - 0.7, 6.5, 1.4);
        gr.fillRect(2.5, y - 0.7, 6.5, 1.4);
      }
      break;
    case 'more':
      gr.fillCircle(-8, 0, 2.7).fillCircle(0, 0, 2.7).fillCircle(8, 0, 2.7);
      break;
    case 'bell':
      poly([-2.5, -11], [2.5, -11], [6, -6], [7.5, 2], [10.5, 5.5], [-10.5, 5.5], [-7.5, 2], [-6, -6]);
      gr.fillCircle(0, 9, 2.6);
      gr.fillCircle(0, -10.5, 2);
      break;
    case 'back':
      gr.lineStyle(3, color, 1);
      line([-4, -9], [5, 0], [-4, 9]);
      break;
    case 'fit':
      gr.lineStyle(2.6, color, 1);
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) line([sx * 4, sy * 10], [sx * 10, sy * 10], [sx * 10, sy * 4]);
      break;
    case 'banner':
      // A pole with a pennant: "my armies".
      gr.lineStyle(3, color, 1);
      line([-6, 11], [-6, -10]);
      poly([-6, -10], [9, -5], [-6, 1]);
      break;
    case 'list':
      for (const y of [-7, 0, 7]) gr.fillRoundedRect(-10, y - 1.75, 20, 3.5, 1.7);
      break;
    case 'plus':
      gr.fillRoundedRect(-9, -1.75, 18, 3.5, 1.7).fillRoundedRect(-1.75, -9, 3.5, 18, 1.7);
      break;
    case 'minus':
      gr.fillRoundedRect(-9, -1.75, 18, 3.5, 1.7);
      break;
  }
}
