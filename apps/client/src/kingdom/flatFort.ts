import type Phaser from 'phaser';
import type { FortDraw } from './fortArt.ts';

export const INK = 0x3b2414;
/** World units per grid cell on the flat replay grid. */
export const CELL = 48;
export const BUILDING_COLOURS: Record<string, number> = {
  castle: 0xc9a24a,
  houses: 0xb5683a,
  storehouse: 0x8a6a3c,
  granary: 0xd2b45c,
  farm: 0x7ea04d,
  woodcutter: 0x4f7a3a,
  quarry: 0x9a9488,
  mine: 0x5d5448,
  stud_farm: 0x9c6b3a,
  barracks: 0xa8321f,
  archery_range: 0x3f7f4f,
  stable: 0x7a4a22,
  siege_workshop: 0x6a4a2a,
  blacksmith: 0x4a4a52,
  healer: 0x2f8a8a,
  market: 0xd98a1e,
  embassy: 0x2b4c9b,
  spy_den: 0x3a2a4a,
  hero_hall: 0x6d3a7a,
  watchtower: 0x8a8a7a,
  fort: 0x7a7a6a,
};

/** Fortification pieces, one cell each. Draft pieces are translucent, pending ones are dashed-looking ghosts. */
export function drawFortCell(g: Phaser.GameObjects.Graphics, f: FortDraw) {
  const x = f.col * CELL;
  const y = f.row * CELL;
  const a = f.state === 'built' ? 1 : f.state === 'new' ? 0.72 : 0.45;
  const c = CELL;
  const cx = x + c / 2;
  const cy = y + c / 2;
  switch (f.kind) {
    case 'wall_wood':
      g.fillStyle(0x8a5a2b, a).fillRect(x + 2, y + 2, c - 4, c - 4);
      g.lineStyle(1.5, 0x4a2c12, a);
      for (let i = 1; i < 4; i++) g.lineBetween(x + 2, y + (c * i) / 4, x + c - 2, y + (c * i) / 4);
      break;
    case 'wall_stone':
      g.fillStyle(0x9a9488, a).fillRect(x + 1, y + 1, c - 2, c - 2);
      g.lineStyle(1.5, 0x55504a, a);
      g.lineBetween(x + 1, cy, x + c - 1, cy)
        .lineBetween(cx, y + 1, cx, cy)
        .lineBetween(x + c / 4, cy, x + c / 4, y + c - 1)
        .lineBetween(x + (c * 3) / 4, cy, x + (c * 3) / 4, y + c - 1);
      break;
    case 'gate':
      g.fillStyle(0x5a3a1c, a).fillRect(x + 1, y + 1, c - 2, c - 2);
      g.fillStyle(0xd9a93f, a).fillRect(x + 6, y + 6, c - 12, c - 12);
      g.lineStyle(2, INK, a)
        .strokeRect(x + 6, y + 6, c - 12, c - 12)
        .lineBetween(cx, y + 6, cx, y + c - 6);
      break;
    case 'tower':
      g.fillStyle(0x3b2414, 0.3 * a).fillCircle(cx + 3, cy + 4, c / 2 - 2);
      g.fillStyle(0x7d786c, a).fillCircle(cx, cy, c / 2 - 3);
      g.fillStyle(0xb5afa0, a).fillCircle(cx, cy, c / 2 - 10);
      g.lineStyle(2, INK, a).strokeCircle(cx, cy, c / 2 - 3);
      break;
    case 'moat':
      g.fillStyle(0x2a6f97, 0.85 * a).fillRect(x, y, c, c);
      g.lineStyle(1.5, 0xbfe3f2, 0.7 * a)
        .lineBetween(x + 6, cy - 5, x + c - 6, cy - 5)
        .lineBetween(x + 12, cy + 7, x + c - 12, cy + 7);
      break;
    case 'spikes':
      g.fillStyle(0x3b2414, 0.5 * a).fillRect(x + 4, y + 4, c - 8, c - 8);
      g.fillStyle(0xe8d9a8, a);
      for (const [dx, dy] of [
        [12, 14],
        [c - 12, 14],
        [12, c - 12],
        [c - 12, c - 12],
        [cx - x, cy - y],
      ] as const) {
        g.fillTriangle(x + dx - 5, y + dy + 6, x + dx + 5, y + dy + 6, x + dx, y + dy - 8);
      }
      break;
    case 'oil':
      g.fillStyle(0x3b2414, a).fillCircle(cx, cy, c / 2 - 5);
      g.fillStyle(0xe8892a, a).fillCircle(cx, cy, c / 2 - 11);
      g.lineStyle(2, INK, a).strokeCircle(cx, cy, c / 2 - 5);
      break;
  }
  if (f.state !== 'built')
    g.lineStyle(2, f.state === 'new' ? 0xf3d77e : 0xffffff, 0.9).strokeRect(x + 2, y + 2, c - 4, c - 4);
}
