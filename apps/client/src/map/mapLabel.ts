import type Phaser from 'phaser';
import { textOnMap } from '../ui/sceneArt.ts';
import type { PinRect } from './regionStatus.ts';

const FONT_SIZE = 18;

/** World-map labels stay legible even on the brightest terrain. */
export function mapLabel(scene: Phaser.Scene, x: number, y: number, text: string) {
  return textOnMap(scene, x, y, text, FONT_SIZE).setBackgroundColor('rgba(36,27,23,0.88)').setPadding(7, 2);
}

export function labelScale(size: number, zoom: number): number {
  return Math.max(14, size) / (FONT_SIZE * zoom);
}

export function labelRect(text: Phaser.GameObjects.Text): PinRect {
  const w = text.displayWidth / 2;
  const h = text.displayHeight / 2;
  return { left: text.x - w, right: text.x + w, top: text.y - h, bottom: text.y + h };
}
