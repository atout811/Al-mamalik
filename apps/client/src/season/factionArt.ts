/**
 * The 20 player colours on pack sprites (docs/visual-language.md "Player colours"). The pack ships blue, red,
 * yellow and purple; colours 0–3 use those sheets as they are. The others are a palette swap of the blue
 * sheet: every blue pixel (roofs, banners, tunics) gets the player's hue, saturation and lightness, the rest
 * (stone, wood, skin, outlines) stays. Baked once per texture via GPU shader (`FilterPaletteSwap`) when WebGL
 * is available, falling back cleanly to a CPU canvas pass (`swapPixels`) on Canvas or headless environments.
 */
import type Phaser from 'phaser';
import { PLAYER_COLORS, playerColor, WORLD } from '../ui/kit/theme.ts';
import type { Faction } from '../ui/tsAssets.ts';

const NATIVE: readonly Faction[] = ['blue', 'red', 'yellow', 'purple'];

export type GpuPaletteBaker = (
  scene: Phaser.Scene,
  baseKey: string,
  targetHex: number,
  outKey: string,
) => boolean;

let gpuBaker: GpuPaletteBaker | null = null;

/** Registers the WebGL GPU palette-swap baker (called by `paletteSwapFilter.ts`). */
export function registerGpuPaletteBaker(baker: GpuPaletteBaker): void {
  gpuBaker = baker;
}

/**
 * The pack sheet a colour is drawn from: `'black'` for neutral (`null`/`undefined`/`< 0`), its own for 0–3,
 * `'blue'` (to be swapped) for the rest.
 */
export function baseFaction(color: number | null | undefined): Faction {
  if (color === null || color === undefined || color < 0) return 'black';
  return NATIVE[color % PLAYER_COLORS.length] ?? 'blue';
}

/** Alias for `baseFaction` handling nullable kingdom colours. */
export function resolveKingdomFaction(color: number | null | undefined): Faction {
  return baseFaction(color);
}

/** Display hex colour for a kingdom (`WORLD.neutral` when neutral/bandits). */
export function resolveKingdomHex(color: number | null | undefined): number {
  if (color === null || color === undefined || color < 0) return WORLD.neutral;
  return playerColor(color);
}

/** Factions to load so every colour in `colors` can be drawn. */
export function factionsFor(colors: readonly (number | null | undefined)[]): Faction[] {
  const set = new Set<Faction>(colors.map((c) => baseFaction(c)));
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

function syncAnimation(scene: Phaser.Scene, base: string, key: string): void {
  const anim = scene.anims?.get(base);
  if (anim && !scene.anims.exists(key)) {
    scene.anims.create({
      key,
      frames: anim.frames.map((f) => ({ key, frame: f.frame.name })),
      frameRate: anim.frameRate,
      repeat: anim.repeat,
    });
  }
}

/**
 * Texture key for `color` drawn from the sheet that `keyOf(faction)` names.
 * - `null` / `< 0`: returns `keyOf('black')`
 * - Colours 0–3: returns the pack key (`keyOf(NATIVE[c])`)
 * - Colours 4 and up: returns a recoloured copy (same frames) baked via GPU shader or CPU canvas fallback, and a
 *   matching animation of the same key when the blue sheet has one. Returns the blue key unchanged if neither
 *   GPU nor Canvas baking is available.
 */
export function colorTexture(
  scene: Phaser.Scene,
  color: number | null | undefined,
  keyOf: (f: Faction) => string,
): string {
  if (color === null || color === undefined || color < 0) return keyOf('black');
  const idx = color % PLAYER_COLORS.length;
  const base = keyOf(baseFaction(idx));
  if (idx < NATIVE.length || !scene.textures.exists(base)) return base;
  const key = `${base}@c${idx}`;
  if (scene.textures.exists(key)) {
    syncAnimation(scene, base, key);
    return key;
  }

  const targetHex = playerColor(idx);
  if (gpuBaker?.(scene, base, targetHex, key)) {
    syncAnimation(scene, base, key);
    return key;
  }

  const src = scene.textures.get(base);
  const img = src.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!img || !img.width || !img.height || typeof document === 'undefined') return base;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return base;
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  swapPixels(pixels.data, targetHex);
  ctx.putImageData(pixels, 0, 0);
  const tex = scene.textures.addCanvas(key, canvas);
  if (!tex) return base;
  for (const name of src.getFrameNames()) {
    if (name === '__BASE') continue;
    const f = src.get(name);
    if (f) tex.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
  }
  syncAnimation(scene, base, key);
  return key;
}
