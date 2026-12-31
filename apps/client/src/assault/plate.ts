/** The gold-edged button of the assault. */
import type Phaser from 'phaser';
import { COLORS, kitText } from '../ui/kit/index.ts';

export function plate(
  scene: Phaser.Scene,
  o: {
    x: number;
    y: number;
    w: number;
    h: number;
    label: string;
    color: 'red' | 'blue' | 'grey';
    size?: number;
    onTap: () => void;
  },
): Phaser.GameObjects.Container {
  const [light, dark] = {
    red: [0xd2452f, 0x8f2518],
    blue: [0x17877e, 0x0b4a45],
    grey: [0x5a3c24, 0x2f1c0e],
  }[o.color] as [number, number];
  const { w, h } = o;
  const round = Math.min(14, h / 2.4);
  const g = scene.add.graphics();
  g.fillStyle(0x1b0e06, 1).fillRoundedRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 8, round + 2);
  g.fillStyle(dark, 1).fillRoundedRect(-w / 2, -h / 2, w, h + 2, round);
  g.fillStyle(light, 1).fillRoundedRect(-w / 2, -h / 2, w, h - 4, round);
  g.lineStyle(2, 0xf2c14e, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, round);
  const box = scene.add.container(o.x, o.y, [
    g,
    kitText(scene, 0, -1, o.label, {
      size: o.size ?? (h < 40 ? 15 : o.color === 'red' ? 24 : 18),
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#1b0e06',
    }),
  ]);
  const zone = scene.add.zone(0, 0, w + 8, Math.max(46, h)).setInteractive();
  box.add(zone);
  zone.on('pointerdown', () => box.setScale(0.95));
  zone.on('pointerout', () => box.setScale(1));
  zone.on('pointerup', () => {
    if (box.scaleX === 1) return;
    box.setScale(1);
    o.onTap();
  });
  return box;
}
