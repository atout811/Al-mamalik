/**
 * The seven painted soldier files, kept once in plain memory for the map, the formation board and the replay. Each
 * screen cuts the small texture it needs from them; the big files themselves never go to the graphics card.
 */
import type Phaser from 'phaser';

const images = new Map<string, HTMLImageElement>();

/** Call in `preload`. The file is only kept: no texture is made from it. */
export function loadSoldierSheet(scene: Phaser.Scene, name: string): void {
  if (images.has(name)) return;
  const key = `soldier-sheet:${name}`;
  scene.load.image(key, `/assets/v6/soldiers/${name}.webp`);
  for (const file of scene.load.list)
    if (file.key === key)
      file.addToCache = () => {
        images.set(name, file.data as HTMLImageElement);
      };
}

/** The painted file of this soldier; undefined until it has loaded. */
export const soldierSheet = (name: string): HTMLImageElement | undefined => images.get(name);
