import Phaser from 'phaser';
import { COLORS, kitText } from './index.ts';
import type { ToolGlyph } from '../panel/blocks.ts';

export const TOOL_D = 48;
export const TOOL_GAP = 10;

/** A round seal with a drawn glyph, a pack icon or a text label. 48 px wide. */
export function toolSeal(
  scene: Phaser.Scene,
  x: number,
  y: number,
  glyph: ToolGlyph | undefined,
  icon: string | undefined,
  label: string | undefined,
  onTap: () => void,
): Phaser.GameObjects.Container {
  const k = TOOL_D / 128;
  const up = scene.add.image(0, 0, 'ts:ui:roundBlue').setScale(k);
  const down = scene.add.image(0, 0, 'ts:ui:roundBluePressed').setScale(k).setVisible(false);
  const pic: Phaser.GameObjects.GameObject = icon
    ? scene.add.image(0, -1, icon).setScale(0.4)
    : glyph
      ? drawToolGlyph(scene, glyph)
      : kitText(scene, 0, -1, label ?? '', { size: 20, bold: true, color: COLORS.cream, align: 'center' });
  const c = scene.add.container(x, y, [up, down, pic]);
  c.setSize(TOOL_D, TOOL_D).setInteractive({ useHandCursor: true });
  const set = (on: boolean) => {
    up.setVisible(!on);
    down.setVisible(on);
    (pic as Phaser.GameObjects.Image).y = on ? 1 : -1;
  };
  c.on('pointerdown', () => set(true));
  c.on('pointerout', () => set(false));
  c.on('pointerup', () => {
    if (!down.visible) return;
    set(false);
    onTap();
  });
  return c;
}
function drawToolGlyph(scene: Phaser.Scene, g: ToolGlyph): Phaser.GameObjects.Graphics {
  const gr = scene.add.graphics();
  const P = (x: number, y: number) => new Phaser.Math.Vector2(x, y);
  gr.fillStyle(0xf4ead2, 1);
  gr.lineStyle(3, 0xf4ead2, 1);
  if (g === 'fit') {
    // Four corner brackets: "fit the whole map".
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        gr.strokePoints([P(sx * 4, sy * 10), P(sx * 10, sy * 10), P(sx * 10, sy * 4)], false);
  } else if (g === 'banner') {
    gr.strokePoints([P(-6, 11), P(-6, -10)], false);
    gr.fillPoints([P(-6, -10), P(9, -5), P(-6, 1)], true);
  } else if (g === 'list') {
    for (const y of [-7, 0, 7]) gr.fillRoundedRect(-10, y - 1.75, 20, 3.5, 1.5);
  } else if (g === 'plus') {
    gr.fillRect(-9, -1.75, 18, 3.5).fillRect(-1.75, -9, 3.5, 18);
  } else if (g === 'minus') {
    gr.fillRect(-9, -1.75, 18, 3.5);
  } else {
    // A folded map: three panels.
    for (const a of [-10, -3, 4]) gr.fillPoints([P(a, -6), P(a + 6, -9), P(a + 6, 8), P(a, 11)], true);
  }
  return gr;
}
