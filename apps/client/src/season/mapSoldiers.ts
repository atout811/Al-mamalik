/**
 * The painted battle soldiers (`/assets/v6/soldiers/`) on the season map, with their cloth in the owner's colour.
 * One small texture per unit and colour holds only the standing and walking drawings. The large painted files leave
 * the graphics card right after loading; the images stay in memory so another colour can be cut later.
 */
import type Phaser from 'phaser';
import { V6_UNITS, type V6Unit } from '@mamalik/shared';
import { ART_OF } from '../formation/characterArt.ts';
import { facingOf, soldierCell, SOLDIER_FRAMES, type SoldierDir } from '../replayV6/soldierArt.ts';
import { resolveKingdomHex } from './factionArt.ts';

export type MapSoldierClip = 'idle' | 'walk';

const CELL = 64;
const DIRS: readonly SoldierDir[] = ['n', 'ne', 'e', 'se', 's'];
const PER_DIR = SOLDIER_FRAMES.idle + SOLDIER_FRAMES.walk;
const COLS = 10;
const ROWS = (PER_DIR * DIRS.length) / COLS;
/** Milliseconds of one loop. */
const LOOP_MS = { idle: 1500, walk: 720, gallop: 460 } as const;

/** Where the feet are inside a cell. */
export const SOLDIER_FEET = 0.906;

const sources = new Map<V6Unit, CanvasImageSource>();
const sourceKey = (unit: V6Unit): string => `map-soldier-src:${unit}`;

/** Call in `preload`, before anything sets a loader path. */
export function preloadMapSoldiers(scene: Phaser.Scene): void {
  for (const unit of V6_UNITS)
    if (!sources.has(unit)) scene.load.image(sourceKey(unit), `/assets/v6/soldiers/${ART_OF[unit]}.webp`);
}

/** Place of a drawing in the map texture. */
export function mapSoldierFrame(dir: SoldierDir, clip: MapSoldierClip, n: number): number {
  return DIRS.indexOf(dir) * PER_DIR + (clip === 'walk' ? SOLDIER_FRAMES.idle : 0) + n;
}

/** The biggest group of an own army. Enemy markers never tell their composition under fog: they get Sanad. */
export function mapSoldierUnit(army: {
  readonly mine: boolean;
  readonly units?: Readonly<Partial<Record<string, number>>> | undefined;
}): V6Unit {
  let best: V6Unit = 'shieldbearer';
  let max = 0;
  if (army.mine)
    for (const unit of V6_UNITS) {
      const n = army.units?.[unit] ?? 0;
      if (n > max) {
        max = n;
        best = unit;
      }
    }
  return best;
}

/** Teal cloth takes the colour `dye`, keeping its folds: lit cloth goes towards white, shaded cloth gets darker. */
export function dyeTeal(d: Uint8ClampedArray, dye: number): void {
  const to = [(dye >> 16) & 255, (dye >> 8) & 255, dye & 255] as const;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] ?? 0;
    const g = d[i + 1] ?? 0;
    const b = d[i + 2] ?? 0;
    if (!((d[i + 3] ?? 0) > 0 && g - r > 11 && b - r > 10 && Math.abs(g - b) < 45)) continue;
    const light = g / 150;
    for (let k = 0; k < 3; k++) {
      const c = to[k] ?? 0;
      d[i + k] = light <= 1 ? c * light : c + (255 - c) * Math.min(0.6, light - 1);
    }
  }
}

/** Texture of this unit in this player's colour; null until its file has loaded. */
export function mapSoldierTexture(scene: Phaser.Scene, unit: string, color: number | null): string | null {
  const { textures } = scene;
  const known = (V6_UNITS as readonly string[]).includes(unit) ? (unit as V6Unit) : 'shieldbearer';
  const dye = resolveKingdomHex(color);
  const key = `map-soldier:${known}:${dye.toString(16)}`;
  if (textures.exists(key)) return key;
  let source = sources.get(known);
  if (!source) {
    const big = sourceKey(known);
    if (!textures.exists(big)) return null;
    source = textures.get(big).getSourceImage() as HTMLImageElement;
    sources.set(known, source);
    textures.remove(big);
  }
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  const each = (draw: (id: number, dir: SoldierDir, clip: MapSoldierClip, n: number) => void) => {
    for (const dir of DIRS)
      for (const clip of ['idle', 'walk'] as const)
        for (let n = 0; n < SOLDIER_FRAMES[clip]; n++) draw(mapSoldierFrame(dir, clip, n), dir, clip, n);
  };
  const at = (id: number): [number, number] => [(id % COLS) * CELL, Math.floor(id / COLS) * CELL];
  each((id, dir, clip, n) => {
    const { col, row } = soldierCell(dir, clip, n);
    c.drawImage(source, col * CELL, row * CELL, CELL, CELL, ...at(id), CELL, CELL);
  });
  const px = c.getImageData(0, 0, canvas.width, canvas.height);
  dyeTeal(px.data, dye);
  c.putImageData(px, 0, 0);
  const tex = textures.addCanvas(key, canvas);
  if (!tex) return null;
  each((id) => tex.add(id, 0, ...at(id), CELL, CELL));
  return key;
}

/** Move the painted files from the graphics card to plain memory (call in `create`). */
export function keepMapSoldiers(scene: Phaser.Scene): void {
  for (const unit of V6_UNITS) {
    const big = sourceKey(unit);
    if (!scene.textures.exists(big)) continue;
    sources.set(unit, scene.textures.get(big).getSourceImage() as HTMLImageElement);
    scene.textures.remove(big);
  }
}

/** The drawing for someone walking along `angle` (radians on the screen, 0 = right, clockwise). */
export const roadFacing = (angle: number): { dir: SoldierDir; flip: boolean } =>
  facingOf((angle * 180) / Math.PI + 90);

/** Show a clip on a soldier sprite made from `mapSoldierTexture`. `seed` starts neighbours on different steps. */
export function poseSoldier(
  s: Phaser.GameObjects.Sprite,
  clip: MapSoldierClip,
  facing: { readonly dir: SoldierDir; readonly flip: boolean },
  moving: boolean,
  seed = 0,
): void {
  const texture = s.texture.key;
  const { dir, flip } = facing;
  s.setFlipX(flip);
  if (!moving) {
    s.stop();
    s.setFrame(mapSoldierFrame(dir, clip, 0));
    return;
  }
  const { anims } = s.scene;
  const key = `${texture}:${clip}:${dir}`;
  const count = SOLDIER_FRAMES[clip];
  if (!anims.exists(key))
    anims.create({
      key,
      frames: Array.from({ length: count }, (_, n) => ({
        key: texture,
        frame: mapSoldierFrame(dir, clip, n),
      })),
      duration:
        clip === 'idle' ? LOOP_MS.idle : texture.includes(':cavalry:') ? LOOP_MS.gallop : LOOP_MS.walk,
      repeat: -1,
    });
  s.play({ key, startFrame: Math.abs(Math.floor(seed)) % count });
}
