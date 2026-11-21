import type Phaser from 'phaser';
import { GRID, type FortKind } from '@mamalik/shared';
import { buildingTexture, T_SHADOW, T_WATER, tilesetTexture, type Faction } from '../ui/tsAssets.ts';
import { CELL, PAD, WALL_FRAMES } from './townLayout.ts';

export interface FortDraw {
  kind: FortKind;
  col: number;
  row: number;
  state: 'built' | 'new' | 'pending';
  hp?: number;
}

export const TOWN_GRASS = 0x3f6b32;
export const townDepth = (y: number) => 100 + y;
const soil = 0xd2b27a;

const street = (col: number, row: number) =>
  row === 12 ||
  (row >= 12 && col >= 9 && col <= 10) ||
  (col >= 6 && col <= 13 && row === 13) ||
  (row === 7 && col >= 2 && col <= 17) ||
  (col === 3 && row >= 6 && row <= 12) ||
  (col === 16 && row >= 6 && row <= 13);

/** Grass and capital streets painted in one texture to avoid seams between tiles when zooming. */
export function paintTownGround(scene: Phaser.Scene, margin: number, streets: boolean) {
  const tiles = GRID + margin * 2;
  const key = 'town-ground';
  const texture = scene.textures.addDynamicTexture(key, tiles * CELL, tiles * CELL);
  if (!texture) return;
  for (let r = 0; r < tiles; r++) {
    for (let c = 0; c < tiles; c++) {
      const col = c - margin;
      const row = r - margin;
      const seed = (row + PAD) * 91 + col + PAD;
      const shade = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      const tint = shade - Math.floor(shade) > 0.55 ? 0xeaf3d8 : 0xffffff;
      texture.stamp(tilesetTexture(1), WALL_FRAMES.grass, c * CELL, r * CELL, {
        originX: 0,
        originY: 0,
        tint,
      });
      if (streets && col >= 0 && col < GRID && row >= 0 && row < GRID && street(col, row)) {
        texture.fill(soil, 0.82, c * CELL, r * CELL, CELL, CELL);
      }
    }
  }
  texture.render();
  scene.add.image(0, 0, key).setOrigin(0);
}

type FortLook = {
  kind: FortKind;
  col: number;
  row: number;
  faction: Faction;
  alpha?: number;
  tint?: number;
  broken?: boolean;
  open?: boolean;
};

/** The same tiles, palisade, tower, and gate arch for the capital and the replay. */
export function paintTownFort(scene: Phaser.Scene, x: number, y: number, look: FortLook) {
  const { kind, col, row, faction, alpha = 1, tint = 0xffffff, broken, open } = look;
  const base = y + CELL;
  const cx = x + CELL / 2;
  const depth = townDepth(base);
  const parts: (Phaser.GameObjects.Image | Phaser.GameObjects.Graphics)[] = [];
  if (broken) {
    parts.push(
      scene.add
        .image(cx, base - 14, 'ts:rock:4')
        .setOrigin(0.5, 0.9)
        .setScale(0.7)
        .setDepth(depth),
    );
  } else if (kind === 'moat') {
    parts.push(
      scene.add
        .image(x, y, T_WATER)
        .setOrigin(0)
        .setAlpha(Math.max(alpha, 0.9))
        .setTint(0xb7e3ee)
        .setDepth(2.2),
    );
  } else if (kind === 'tower') {
    parts.push(
      scene.add
        .image(cx, base + 2, T_SHADOW)
        .setOrigin(0.5, 0.55)
        .setScale(0.4)
        .setAlpha(0.45)
        .setDepth(depth - 1),
      scene.add
        .image(cx, base, buildingTexture(faction, 'tower'))
        .setOrigin(0.5, 1)
        .setScale(0.5)
        .setAlpha(alpha)
        .setTint(tint)
        .setDepth(depth),
    );
  } else if (kind === 'wall_wood') {
    for (let i = 0; i < 3; i++) {
      parts.push(
        scene.add
          .image(x + 10 + i * 22, base - 6 - (i % 2) * 4, `ts:stump:${1 + ((col + row + i) % 4)}`)
          .setOrigin(0.5, 0.9)
          .setScale(0.55)
          .setAlpha(alpha)
          .setTint(tint)
          .setDepth(depth),
      );
    }
  } else if (kind === 'wall_stone' || kind === 'gate') {
    parts.push(
      scene.add
        .image(x, y, tilesetTexture(1), WALL_FRAMES.stoneFace)
        .setOrigin(0)
        .setAlpha(alpha)
        .setTint(kind === 'gate' ? 0xcaa070 : tint)
        .setDepth(depth),
    );
    if (kind === 'gate') {
      const arch = scene.add
        .graphics()
        .setAlpha(alpha)
        .setDepth(depth + 0.1);
      arch.fillStyle(open ? soil : 0x3a2616).fillRoundedRect(x + 14, y + 14, 36, 44, 8);
      arch.lineStyle(2, 0xf2c14e, 0.9).strokeRoundedRect(x + 14, y + 14, 36, 44, 8);
      parts.push(arch);
    }
  }
  return parts;
}
