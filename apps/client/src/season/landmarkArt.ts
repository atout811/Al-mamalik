/** The castle and the towers of a landmark season (own painted art, `tools/art/build_landmarks.py`). */
import type Phaser from 'phaser';
import type { LandmarkKind } from '@mamalik/shared';
import { playerColor } from '../ui/kit/index.ts';
import { dyeBuilding } from './capitalArt.ts';
import castle from './landmark-castle.png?url';
import tower from './landmark-tower.png?url';
import gardenTower from './landmark-tower-garden.webp?url';

const FILES: Readonly<Record<LandmarkKind, string>> = { castle, tower };
const base = (kind: LandmarkKind, garden = false) =>
  `season:landmark:${garden && kind === 'tower' ? 'tower-garden' : kind}`;
/** Domes of a landmark nobody holds: weathered stone, no player's colour. */
const UNCLAIMED = 0x9a8a78;
/** In the garden a free tower flies a pale pennant and the free castle keeps its turquoise domes. */
const UNCLAIMED_GARDEN = 0xe9d6a0;

/** Height on the map in world units (a kingdom's capital is about 58). */
export const LANDMARK_HEIGHT: Readonly<Record<LandmarkKind, number>> = { castle: 92, tower: 66 };
export const GARDEN_TOWER_HEIGHT = 156;

export function loadLandmarkArt(scene: Phaser.Scene, garden = false): void {
  // A pooled panel may still have the shared loader's directory set.
  const path = scene.load.path;
  scene.load.setPath('');
  for (const kind of Object.keys(FILES) as LandmarkKind[])
    if (!scene.textures.exists(base(kind, garden)))
      scene.load.image(base(kind, garden), garden && kind === 'tower' ? gardenTower : FILES[kind]);
  scene.load.setPath(path);
}

/** The landmark with its domes in the holder's colour; null when the art did not load. */
export function landmarkTexture(
  scene: Phaser.Scene,
  kind: LandmarkKind,
  owner: number | null,
  garden = false,
): string | null {
  const art = base(kind, garden);
  if (!scene.textures.exists(art)) return null;
  if (garden && kind === 'castle' && owner === null) return art;
  const key = `${art}:${owner ?? 'none'}`;
  if (scene.textures.exists(key)) return key;
  const image = scene.textures.get(art).getSourceImage() as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return art;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  dyeBuilding(pixels.data, owner !== null ? playerColor(owner) : garden ? UNCLAIMED_GARDEN : UNCLAIMED);
  ctx.putImageData(pixels, 0, 0);
  return scene.textures.addCanvas(key, canvas) ? key : art;
}
