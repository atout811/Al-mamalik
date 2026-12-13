import type Phaser from 'phaser';
import { type Faction, unitTexture, UNIT_DEFS } from '../ui/tsAssets.ts';
import { mamlukize } from './mamlukWarrior.ts';

export const MAMLUK_FRAMES = UNIT_DEFS.warrior.anims.run.frames;

/** Bakes the Mamluk pass over a loaded Tiny Swords warrior run sheet (blue must be loaded too). */
export function mamlukWarriorTexture(scene: Phaser.Scene, faction: Faction) {
  const key = 'mamluk:ts-warrior:' + faction;
  if (scene.textures.exists(key)) return key;
  const read = (f: Faction) => {
    const image = scene.textures.get(unitTexture(f, 'warrior', 'run')).getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2d context');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height);
  };
  const result = mamlukize(read('blue'), read(faction));
  const texture = scene.textures.createCanvas(key, result.width, result.height);
  if (!texture) throw new Error(key);
  const image = texture.context.createImageData(result.width, result.height);
  image.data.set(result.data);
  texture.context.putImageData(image, 0, 0);
  const size = result.height;
  for (let i = 0; i < result.width / size; i++) texture.add(i, 0, i * size, 0, size, size);
  texture.refresh();
  return key;
}
