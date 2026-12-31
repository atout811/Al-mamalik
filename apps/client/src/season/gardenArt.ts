/** The royal garden pieces of the bridge river map: one sheet (`tools/art/build_garden.py`), so they draw together. */
import type Phaser from 'phaser';
import type { GardenKind, GardenPiece } from './gardenPlan.ts';
import frames from './garden.json';
import sheet from './garden.webp?url';

const KEY = 'season:garden';

export function loadGarden(scene: Phaser.Scene): void {
  if (scene.textures.exists(KEY)) return;
  const path = scene.load.path;
  scene.load.setPath('');
  scene.load.image(KEY, sheet);
  scene.load.setPath(path);
}

/** One piece standing on the ground, or null when the sheet did not load. */
export function gardenImage(scene: Phaser.Scene, p: GardenPiece): Phaser.GameObjects.Image | null {
  if (!scene.textures.exists(KEY)) return null;
  const texture = scene.textures.get(KEY);
  if (!texture.has('grove'))
    for (const [name, [x, y, w, h]] of Object.entries(frames) as [
      GardenKind,
      [number, number, number, number],
    ][])
      texture.add(name, 0, x, y, w, h);
  const img = scene.add.image(p.x, p.y, KEY, p.kind).setOrigin(0.5, 0.9);
  return img.setScale(p.w / img.width).setDepth(10 + p.y);
}
