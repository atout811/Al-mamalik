/**
 * The 12 player colours on pack sprites (docs/visual-language.md "Player colours"). The pack ships blue, red,
 * yellow and purple; colours 0–3 use those sheets as they are. The other eight are a palette swap of the blue
 * sheet: every blue pixel (roofs, banners, tunics) gets the player's hue, saturation and lightness, the rest
 * (stone, wood, skin, outlines) stays. Done once per texture on a canvas when the scene starts, so it costs
 * nothing per frame and needs no shader.
 */
import type Phaser from 'phaser';
import { playerColor } from '../ui/kit/theme.ts';
import type { Faction } from '../ui/tsAssets.ts';

const NATIVE: readonly Faction[] = ['blue', 'red', 'yellow', 'purple'];

/** The pack sheet a colour is drawn from: its own for 0–3, blue (to be swapped) for the rest. */
export function baseFaction(color: number): Faction {
  return NATIVE[color % 12] ?? 'blue';
}

/** Factions to load so every colour in `colors` can be drawn. */
export function factionsFor(colors: readonly number[]): Faction[] {
  const set = new Set<Faction>(colors.map(baseFaction));
  return set.size ? [...set] : ['blue'];
}

/** Hue (0–360), saturation and lightness (0–1). */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** The pack's mid blue, the reference the swap maps onto the player's colour. */
const BASE = rgbToHsl(0x3d, 0x8a, 0xa6);

/** True for the team-colour pixels of a blue pack sheet. */
export function isTeamBlue(h: number, s: number): boolean {
  return h >= 182 && h <= 248 && s >= 0.2;
}

/** Recolour one RGBA pixel buffer in place from pack blue to `target` (0xRRGGBB). */
export function swapPixels(data: Uint8ClampedArray, target: number): void {
  const [th, ts, tl] = rgbToHsl((target >> 16) & 255, (target >> 8) & 255, target & 255);
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) === 0) continue;
    const [h, s, l] = rgbToHsl(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
    if (!isTeamBlue(h, s)) continue;
    // Keep the sheet's shading: offsets from the reference blue carry over to the new colour.
    const nh = (th + (h - BASE[0]) * 0.5 + 360) % 360;
    const ns = Math.max(0, Math.min(1, s * (ts / BASE[1])));
    const nl = Math.max(0, Math.min(1, l + (tl - BASE[2])));
    const [r, g, b] = hslToRgb(nh, ns, nl);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/**
 * Texture key for `color` drawn from the sheet that `keyOf(faction)` names. Colours 0–3 return the pack key;
 * the rest get a recoloured copy (same frames), and a looping animation of the same key when the blue sheet
 * has one. Returns the blue key unchanged if the canvas is not available.
 */
export function colorTexture(scene: Phaser.Scene, color: number, keyOf: (f: Faction) => string): string {
  const base = keyOf(baseFaction(color));
  if (color % 12 < NATIVE.length || !scene.textures.exists(base)) return base;
  const key = `${base}@c${color % 12}`;
  if (scene.textures.exists(key)) return key;
  const src = scene.textures.get(base);
  const img = src.getSourceImage() as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return base;
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  swapPixels(pixels.data, playerColor(color));
  ctx.putImageData(pixels, 0, 0);
  const tex = scene.textures.addCanvas(key, canvas);
  if (!tex) return base;
  for (const name of src.getFrameNames()) {
    const f = src.get(name);
    tex.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
  }
  const anim = scene.anims.get(base);
  if (anim && !scene.anims.exists(key))
    scene.anims.create({
      key,
      frames: anim.frames.map((f) => ({ key, frame: f.frame.name })),
      frameRate: anim.frameRate,
      repeat: anim.repeat,
    });
  return key;
}
