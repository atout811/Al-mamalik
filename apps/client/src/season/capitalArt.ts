import type Phaser from 'phaser';
import { playerColor } from '../ui/kit/theme.ts';
import { hslToRgb, rgbToHsl } from './factionArt.ts';

export const CAPITAL_KEY = 'season:capital-b';

/** Dye turquoise roof and trim pixels. Keep its highlights, gold finial and navy outline. */
export function dyeBuilding(data: Uint8ClampedArray, target: number): void {
  const [hue, saturation, light] = rgbToHsl(target >> 16, (target >> 8) & 255, target & 255);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) continue;
    const [h, s, l] = rgbToHsl(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    if (h < 168 || h > 221 || s < 0.24 || l < 0.29) continue;
    data.set(hslToRgb(hue, saturation, Math.max(0.16, Math.min(0.92, l + light - 0.45))), i);
  }
}

export function buildingVariant(scene: Phaser.Scene, color: number, base: string): string {
  const key = base + ':' + color;
  if (scene.textures.exists(key)) return key;
  if (!scene.textures.exists(base)) return base;
  const image = scene.textures.get(base).getSourceImage() as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  // Read back at once: kept in plain memory, or the read waits for the graphics card.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return base;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  dyeBuilding(pixels.data, playerColor(color));
  ctx.putImageData(pixels, 0, 0);
  return scene.textures.addCanvas(key, canvas) ? key : base;
}
