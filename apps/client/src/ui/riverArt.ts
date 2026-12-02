import Phaser from 'phaser';

import { WORLD } from './kit/theme.ts';

interface RiverArt {
  readonly centerX: number;
  readonly width: number;
  readonly top: number;
  readonly bottom: number;
  readonly boardY: number;
  readonly cellH: number;
  readonly rows: number;
  readonly fordRow: number | undefined;
  readonly mirrored?: boolean;
}

const BENDS = [0.08, 0.19, 0.11, -0.14, -0.2, -0.08] as const;
const FOAM_STEP = 12;

/** Draw the river behind the combat cells, with the crossing aligned to the sim's ford row. */
export function paintRiver(scene: Phaser.Scene, river: RiverArt) {
  const { centerX, width, top, bottom, boardY, cellH, rows, fordRow } = river;
  const g = scene.add.graphics().setDepth(-9);
  const shore = Math.min(8, width * 0.2);
  const dir = river.mirrored ? -1 : 1;
  const fordY = fordRow === undefined ? undefined : boardY + (fordRow + 0.5) * cellH;
  const ys = Array.from({ length: Math.ceil((bottom - top) / 4) + 1 }, (_, i) =>
    Math.min(top + i * 4, bottom),
  );

  function center(y: number) {
    const progress = Phaser.Math.Clamp((y - boardY) / (rows * cellH), 0, 1) * (BENDS.length - 1);
    const i = Math.floor(progress);
    const from = BENDS[i] ?? 0;
    const to = BENDS[i + 1] ?? from;
    return centerX + dir * width * (from + (to - from) * (progress - i));
  }

  function edge(y: number, side: number, margin: number) {
    return Math.round(center(y) + side * (width / 2 + margin));
  }

  function strip(margin: number, color: number) {
    const west = ys.map((y) => new Phaser.Math.Vector2(edge(y, -1, margin), y));
    const east = ys
      .slice()
      .reverse()
      .map((y) => new Phaser.Math.Vector2(edge(y, 1, margin), y));
    g.fillStyle(color, 1).fillPoints([...west, ...east], true);
  }

  strip(shore, 0xa9ba68);
  strip(shore * 0.62, 0xbda66e);
  strip(shore * 0.3, 0xdbc28d);
  strip(0, 0x65bdb0);
  strip(-shore * 0.45, WORLD.water);

  for (let y = top + 4, i = 0; y < bottom - 4; y += FOAM_STEP, i++) {
    if (fordY !== undefined && Math.abs(y - fordY) < Math.min(cellH * 0.27, 15)) continue;
    g.fillStyle(WORLD.foam, 0.7);
    g.fillRect(edge(y, -1, 0) + 1, y, 4, 2);
    g.fillRect(edge(y + 3, 1, 0) - 5, y + 3, 4, 2);
    g.fillStyle(i % 2 ? 0x70c2b6 : 0x398f95, 0.8);
    g.fillRect(Math.round(center(y) + ((i % 5) - 2) * width * 0.12), y + 5, 5 + (i % 3) * 2, 2);
  }

  if (fordY === undefined) return;
  const left = edge(fordY, -1, shore + 5);
  const right = edge(fordY, 1, shore + 5);
  const h = Math.min(16, cellH * 0.3);
  g.fillStyle(0x9dceb0, 1).fillPoints(
    [
      new Phaser.Math.Vector2(left, fordY - h * 0.5),
      new Phaser.Math.Vector2(right, fordY - h * 0.7),
      new Phaser.Math.Vector2(right + 2, fordY + h * 0.7),
      new Phaser.Math.Vector2(left - 2, fordY + h * 0.65),
    ],
    true,
  );
  const count = Math.max(5, Math.round((right - left) / 10));
  const spacing = (right - left) / (count - 1);
  for (let i = 0; i < count; i++) {
    const x = Math.round(left + i * spacing);
    const y = Math.round(fordY + (i % 2 ? 2 : -2) + dir * (i / (count - 1) - 0.5) * 4);
    const w = spacing * 0.4;
    g.fillStyle(0x6f7365, 1).fillPoints(
      [
        new Phaser.Math.Vector2(x - w, y - 3),
        new Phaser.Math.Vector2(x + w - 1, y - 4),
        new Phaser.Math.Vector2(x + w, y + 3),
        new Phaser.Math.Vector2(x + w - 2, y + 5),
        new Phaser.Math.Vector2(x - w + 1, y + 5),
      ],
      true,
    );
    g.fillStyle(i % 2 ? 0xc9c7ab : 0xe0d6b7, 1).fillPoints(
      [
        new Phaser.Math.Vector2(x - w, y - 3),
        new Phaser.Math.Vector2(x + w - 1, y - 4),
        new Phaser.Math.Vector2(x + w, y),
        new Phaser.Math.Vector2(x + w - 2, y + 2),
        new Phaser.Math.Vector2(x - w + 1, y + 2),
      ],
      true,
    );
  }
}
