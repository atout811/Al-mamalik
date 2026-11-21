/** Trees, rocks, bushes and sheep around a battlefield, chosen by the region's terrain. Same log, same scenery. */
import type Phaser from 'phaser';
import { GRID, cellKey, type TerrainId } from '@mamalik/shared';
import { CELL, type Point } from '../kingdom/townLayout.ts';
import { townDepth } from '../kingdom/townArt.ts';
import { hash01 } from './show.ts';

interface Mix {
  tree: number;
  bush: number;
  rock: number;
  sheep: number;
  /** Ground tint over the grass. */
  tint: number;
}

export const SCENERY: Readonly<Record<TerrainId, Mix>> = {
  plains: { tree: 14, bush: 18, rock: 4, sheep: 0, tint: 0xffffff },
  forest: { tree: 80, bush: 16, rock: 4, sheep: 0, tint: 0xcfe8c0 },
  mountain: { tree: 6, bush: 4, rock: 34, sheep: 0, tint: 0xd6d2cc },
  river: { tree: 14, bush: 14, rock: 8, sheep: 0, tint: 0xd8f0f0 },
  gold_mine: { tree: 8, bush: 6, rock: 22, sheep: 0, tint: 0xeee0b0 },
  pasture: { tree: 8, bush: 12, rock: 2, sheep: 9, tint: 0xe4f6c0 },
  ruins: { tree: 6, bush: 10, rock: 24, sheep: 0, tint: 0xe2dccb },
  great_citadel: { tree: 10, bush: 8, rock: 8, sheep: 0, tint: 0xffffff },
};

export interface Swayer {
  art: Phaser.GameObjects.Image;
  frames: number;
  phase: number;
}

/**
 * Scatter scenery on the open ground. `blocked` cells (soldiers, forts, posts) and the capital grid stay clear.
 * Returns the animated pieces so the scene can sway them.
 */
export function paintScenery(
  scene: Phaser.Scene,
  terrain: TerrainId,
  area: { x: number; y: number; w: number; h: number },
  margin: number,
  cells: readonly { col: number; row: number }[],
  castle: boolean,
): { sway: Swayer[]; tint: number } {
  const base = SCENERY[terrain];
  // The counts are for a ~1.1 Mpx patch; bigger areas get proportionally more.
  const density = Math.max(1, (area.w * area.h) / 1.1e6);
  const mix = {
    ...base,
    tree: Math.round(base.tree * density),
    bush: Math.round(base.bush * density),
    rock: Math.round(base.rock * density),
    sheep: Math.round(base.sheep * density),
  };
  const blocked = new Set(cells.map((c) => cellKey(c.col, c.row)));
  const clear = ([x, y]: Point) => {
    const col = Math.floor(x / CELL) - margin;
    const row = Math.floor(y / CELL) - margin;
    if (castle && col >= -1 && col <= GRID && row >= -1 && row <= GRID) return false;
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++) if (blocked.has(cellKey(col + dc, row + dr))) return false;
    return true;
  };
  const sway: Swayer[] = [];
  const kinds: [string, number, (n: number) => string, number, number][] = [
    ['tree', mix.tree, (n) => `ts:tree:${1 + (n % 4)}`, 0.78, 0.86],
    ['bush', mix.bush, (n) => `ts:bush:${1 + (n % 4)}`, 0.7, 0.7],
    ['sheep', mix.sheep, () => 'ts:sheep:idle', 0.6, 0.7],
  ];
  for (const [name, count, keyFor, scale, originY] of kinds) {
    let placed = 0;
    for (let i = 0; placed < count && i < count * 6; i++) {
      const at: Point = [
        area.x + (hash01(name, i * 3) - 0.5) * area.w,
        area.y + (hash01(name, i * 3 + 1) - 0.5) * area.h,
      ];
      if (!clear(at)) continue;
      const art = scene.add
        .image(at[0], at[1], keyFor(i))
        .setOrigin(0.5, originY)
        .setScale(scale * (0.85 + hash01(name, i * 3 + 2) * 0.3))
        .setFlipX(hash01(name, i + 99) > 0.5)
        .setDepth(townDepth(at[1]));
      sway.push({ art, frames: name === 'sheep' ? 6 : 8, phase: hash01(name, i + 7) });
      placed++;
    }
  }
  for (let i = 0, placed = 0; placed < mix.rock && i < mix.rock * 6; i++) {
    const at: Point = [
      area.x + (hash01('rock', i * 2) - 0.5) * area.w,
      area.y + (hash01('rock', i * 2 + 1) - 0.5) * area.h,
    ];
    if (!clear(at)) continue;
    scene.add
      .image(at[0], at[1], `ts:rock:${1 + (i % 4)}`)
      .setOrigin(0.5, 0.8)
      .setScale(0.55 + hash01('rock', i + 40) * 0.5)
      .setDepth(townDepth(at[1]));
    placed++;
  }
  return { sway, tint: mix.tint };
}
