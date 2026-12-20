/**
 * Painted battle arenas, one per terrain (docs/decisions.md 2026-12-20; specs in docs/characters/terrain.md):
 * a portrait painting with a calm open middle and props only along the long edges and in the corners. Shared by
 * the replay and the formation board. Made by tools/art (arena.json + build_arena.py).
 */
import type Phaser from 'phaser';
import type { TerrainV6 } from './terrainInfo.ts';

const FILES: Record<TerrainV6, string> = {
  plain: '/assets/arena/plain.webp',
  forest: '/assets/arena/forest.webp',
  mountain: '/assets/arena/mountain.webp',
  river: '/assets/arena/river.webp',
};

export const arenaKey = (t: TerrainV6): string => `arena:${t}`;

/** Queue the arena painting for `terrain` (call in preload). */
export function loadArenaArt(scene: Phaser.Scene, terrain: TerrainV6): void {
  const key = arenaKey(terrain);
  if (scene.textures.exists(key) || !FILES[terrain]) return;
  const prev = scene.load.path;
  scene.load.setPath('');
  scene.load.image(key, FILES[terrain]);
  scene.load.setPath(prev);
}

/**
 * Cover the rectangle with the arena painting (cropped, never stretched), centred. Returns null when the
 * painting is not loaded, so the caller keeps its flat ground.
 */
export function drawArena(
  scene: Phaser.Scene,
  terrain: TerrainV6,
  x: number,
  y: number,
  w: number,
  h: number,
  depth = 0,
): Phaser.GameObjects.Image | null {
  const key = arenaKey(terrain);
  if (!scene.textures.exists(key)) return null;
  const img = scene.add.image(x + w / 2, y + h / 2, key).setDepth(depth);
  const s = Math.max(w / img.width, h / img.height);
  img.setScale(s);
  // Crop to the rectangle so the painting never spills under the HUD bars.
  const cw = w / s;
  const ch = h / s;
  img.setCrop((img.width - cw) / 2, (img.height - ch) / 2, cw, ch);
  return img;
}
