import { cellKey, type FortKind } from '@mamalik/shared';
import { fill, ellipse, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import { CELL, EDGE, line, polygon, scaffold } from './capitalArt.ts';
import { fortHealth } from './layout.ts';

export interface FortDraw {
  kind: FortKind;
  col: number;
  row: number;
  state: 'built' | 'new' | 'pending';
  hp?: number;
}

const sides = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
const wall = (kind: FortKind | undefined) =>
  kind === 'wall_stone' || kind === 'wall_wood' || kind === 'tower' || kind === 'gate';

function merlon(c: CanvasRenderingContext2D, x: number, y: number, width: number) {
  fill(c, p.umber, x - 0.7, y - 1, width + 1.4, 5.7);
  fill(c, p.stone, x, y, width, 4);
  fill(c, p.cream, x, y, width, 1);
}

export function fortPositions(forts: readonly FortDraw[]) {
  return new Map(forts.map((f) => [cellKey(f.col, f.row), f.kind]));
}

export function drawFort(c: CanvasRenderingContext2D, f: FortDraw, positions: ReadonlyMap<string, FortKind>) {
  const x = EDGE + (f.col + 0.5) * CELL;
  const y = EDGE + (f.row + 0.5) * CELL;
  const neighbours = sides.map(([dx, dy]) => positions.get(cellKey(f.col + dx, f.row + dy)));
  const wood = f.kind === 'wall_wood';
  c.save();
  c.translate(x, y);
  c.globalAlpha = f.state === 'built' ? 1 : f.state === 'new' ? 0.78 : 0.63;
  c.lineJoin = 'round';

  if (f.kind === 'moat') {
    const connected = neighbours.map((n) => n === 'moat');
    ellipse(c, p.umber, 0, 0, 21, 19);
    ellipse(c, p.water, 0, 0, 17, 15);
    connected.forEach((n, i) => {
      if (!n) return;
      c.save();
      c.rotate((i * Math.PI) / 2);
      fill(c, p.umber, -17, -25, 34, 25);
      fill(c, p.water, -13, -25, 26, 25);
      fill(c, p.deepWater, 6, -25, 7, 24);
      c.restore();
    });
    for (let j = 0; j < 3; j++) {
      line(c, j % 2 ? p.foam : p.tile, 1, [
        [-10 + j * 3, -8 + j * 8],
        [1 + j * 3, -9 + j * 8],
        [6 + j * 3, -8 + j * 8],
      ]);
    }
  } else if (wall(f.kind)) {
    neighbours.forEach((n, i) => {
      if (!wall(n)) return;
      c.save();
      c.rotate((i * Math.PI) / 2);
      fill(c, p.umber, -10, -25, 22, 28);
      fill(c, wood ? p.wood : p.adobe, -8, -25, 18, 27);
      fill(c, wood ? p.adobe : p.stone, -8, -25, 12, 25);
      if (wood) {
        for (let j = -21; j < -1; j += 5)
          line(c, p.walnut, 1, [
            [-8, j],
            [8, j + 1],
          ]);
      } else {
        for (let j = -24; j < -4; j += 7) merlon(c, -10, j, 5);
      }
      c.restore();
    });
    if (f.kind === 'tower') {
      ellipse(c, p.shadow, 5, 9, 22, 15);
      ellipse(c, p.umber, 0, 1, 20, 17);
      ellipse(c, p.adobe, 0, -5, 19, 16);
      ellipse(c, p.stone, 0, -12, 18, 13);
      ellipse(c, p.wood, 0, -12, 12, 8);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        merlon(c, Math.cos(a) * 16 - 3, Math.sin(a) * 10 - 14, 6);
      }
      fill(c, p.ink, -2, 1, 4, 7);
    } else if (f.kind === 'gate') {
      if ((wall(neighbours[0]) || wall(neighbours[2])) && !wall(neighbours[1]) && !wall(neighbours[3]))
        c.rotate(Math.PI / 2);
      polygon(
        c,
        p.umber,
        [
          [-24, 14],
          [-24, -16],
          [23, -16],
          [23, 14],
        ],
        1,
      );
      fill(c, p.stone, -23, -14, 46, 27);
      c.beginPath();
      c.moveTo(-11, 14);
      c.lineTo(-11, 1);
      c.quadraticCurveTo(-11, -5, 0, -12);
      c.quadraticCurveTo(11, -5, 11, 1);
      c.lineTo(11, 14);
      c.fillStyle = hex(p.walnut);
      c.fill();
      line(c, p.umber, 1.2, [
        [0, -9],
        [0, 14],
      ]);
      for (const dx of [-6, 6]) ellipse(c, p.gold, dx, 7, 1.6, 1.6);
      for (const dx of [-22, -14, -4, 6, 16]) merlon(c, dx, -19, 7);
      fill(c, p.tile, -23, -11, 46, 2);
    } else {
      fill(c, p.umber, -10, -10, 21, 20);
      fill(c, wood ? p.walnut : p.adobe, -9, -9, 18, 17);
      if (wood) {
        for (let j = -11; j <= 10; j += 6)
          polygon(
            c,
            mix(p.wood, p.cream, 0.32),
            [
              [j, 8],
              [j, -8],
              [j + 2, -14],
              [j + 5, -8],
              [j + 5, 8],
            ],
            0.7,
          );
      } else {
        for (const dy of [-8, 1]) {
          fill(c, p.stone, -9, dy, 17, 5);
          line(c, p.wood, 0.7, [
            [dy === -8 ? 0 : 4, dy],
            [dy === -8 ? 0 : 4, dy + 5],
          ]);
        }
        merlon(c, -8, -12, 6);
        merlon(c, 3, -12, 6);
      }
    }
  } else if (f.kind === 'spikes') {
    ellipse(c, p.wood, 0, 1, 20, 13);
    ellipse(c, p.umber, 0, 0, 17, 10);
    for (const [dx, dy] of [
      [-9, 3],
      [-3, 5],
      [3, 1],
      [9, 4],
      [0, 8],
    ] as const) {
      polygon(
        c,
        p.stone,
        [
          [dx - 3, dy],
          [dx, dy - 13],
          [dx + 2, dy + 1],
        ],
        0.8,
      );
    }
  } else {
    ellipse(c, p.shadow, 3, 10, 17, 8);
    line(c, p.walnut, 4, [
      [-13, 12],
      [0, -13],
      [13, 12],
    ]);
    ellipse(c, p.ink, 0, 1, 13, 10);
    ellipse(c, p.ash, 0, -3, 13, 7);
    ellipse(c, p.umber, 0, -3, 9, 5);
    ellipse(c, p.gold, -2, -4, 5, 2);
  }

  const health = fortHealth(f.kind, f.hp);
  if (health < 1) {
    line(c, p.ink, 2.1, [
      [-13, -16],
      [-6, -4],
      [-11, 1],
      [0, 11],
    ]);
    for (let i = 0; i < 4; i++) ellipse(c, i % 2 ? p.stone : p.shadow, i * 5 - 12, (i % 2) * 5 + 11, 3, 2);
    fill(c, p.umber, -14, 19, 28, 4);
    fill(c, p.rust, -14, 19, 28 * health, 4);
  }
  if (f.state === 'pending') scaffold(c, 0, 5, 41);
  if (f.state === 'new') {
    c.setLineDash([5, 4]);
    c.lineWidth = 1.6;
    c.strokeStyle = hex(p.sun);
    c.strokeRect(-21, -21, 42, 42);
  }
  c.restore();
}

export function guard(c: CanvasRenderingContext2D, x: number, y: number, colour: number, flipped = false) {
  c.save();
  c.translate(x, y);
  if (flipped) c.scale(-1, 1);
  ellipse(c, p.shadow, 1, 3, 5, 2);
  line(c, p.ink, 1.6, [
    [-3, 4],
    [-2, -2],
    [3, -2],
    [3, 4],
  ]);
  polygon(
    c,
    colour,
    [
      [-4, 1],
      [-3, -7],
      [3, -7],
      [4, 1],
    ],
    0.7,
  );
  ellipse(c, p.stone, 0, -9, 2.5, 2.5);
  ellipse(c, p.cream, 0, -11, 3.2, 1.65);
  ellipse(c, p.gold, -3, -3, 2.6, 3.3);
  line(c, p.umber, 1, [
    [5, 3],
    [6, -13],
  ]);
  polygon(c, p.cream, [
    [6, -16],
    [4.4, -12],
    [7.4, -12],
  ]);
  c.restore();
}
