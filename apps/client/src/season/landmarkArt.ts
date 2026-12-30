/** The castle and the towers of a landmark season (own painted art, `tools/art/build_landmarks.py`). */
import type Phaser from 'phaser';
import type { LandmarkKind } from '@mamalik/shared';
import { playerColor } from '../ui/kit/index.ts';
import { dyeBuilding } from './capitalArt.ts';
import castle from './landmark-castle.png?url';
import tower from './landmark-tower.png?url';

const FILES: Readonly<Record<LandmarkKind, string>> = { castle, tower };
const base = (kind: LandmarkKind) => `season:landmark:${kind}`;
/** Domes of a landmark nobody holds: weathered stone, no player's colour. */
const UNCLAIMED = 0x9a8a78;

/** Height on the map in world units (a kingdom's capital is about 58). */
export const LANDMARK_HEIGHT: Readonly<Record<LandmarkKind, number>> = { castle: 92, tower: 66 };

export function loadLandmarkArt(scene: Phaser.Scene): void {
  // A pooled panel may still have the shared loader's directory set.
  const path = scene.load.path;
  scene.load.setPath('');
  for (const kind of Object.keys(FILES) as LandmarkKind[])
    if (!scene.textures.exists(base(kind))) scene.load.image(base(kind), FILES[kind]);
  scene.load.setPath(path);
}

/** The landmark with its domes in the holder's colour; null when the art did not load. */
export function landmarkTexture(
  scene: Phaser.Scene,
  kind: LandmarkKind,
  owner: number | null,
): string | null {
  if (!scene.textures.exists(base(kind))) return null;
  const key = `${base(kind)}:${owner ?? 'none'}`;
  if (scene.textures.exists(key)) return key;
  const image = scene.textures.get(base(kind)).getSourceImage() as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return base(kind);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  dyeBuilding(pixels.data, owner === null ? UNCLAIMED : playerColor(owner));
  ctx.putImageData(pixels, 0, 0);
  return scene.textures.addCanvas(key, canvas) ? key : base(kind);
}
