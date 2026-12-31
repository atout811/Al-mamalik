/** The prepared land: pieces of wall, a gate, the tower and the flag, in the style of the fort. */
import Phaser from 'phaser';
import { FX, FX_KEY } from './fx.ts';
import gate from '../season/fort.png?url';
import tower from '../season/watchtower.png?url';
import { cell, centre, colOf, GRID, rowOf } from './engine.ts';

export const TOWER_KEY = 'as-tower';
export const FORT_KEY = 'as-fort';
export function loadLand(scene: Phaser.Scene): void {
  scene.load.image(TOWER_KEY, tower);
  scene.load.image(FORT_KEY, gate);
}

const INK = '#4a2610';
export type Px = (x: number, y: number) => { x: number; y: number };
/** How tall a wall stands over the ground, and how thick it is seen from above. */
const TALL = 19;
const THICK = { x: 24, y: 17 };
const LEFT = 1;
const RIGHT = 2;
const UP = 4;
const DOWN = 8;

/** One piece of wall on a cell `w` by `h`, with an arm towards every neighbour in `arms`. */
function pieceTexture(scene: Phaser.Scene, w: number, h: number, arms: number): string {
  const key = `as-piece-${Math.round(h)}-${arms}`;
  if (scene.textures.exists(key)) return key;
  const z = 3;
  const t = scene.textures.createCanvas(key, Math.ceil(w * z), Math.ceil((h + TALL) * z));
  if (!t) return key;
  const c = t.getContext();
  c.scale(z, z);
  c.lineJoin = 'round';
  const mid = { x: w / 2, y: TALL + h / 2 };
  const x1 = arms & LEFT ? -2 : mid.x - THICK.x / 2;
  const x2 = arms & RIGHT ? w + 2 : mid.x + THICK.x / 2;
  const front = mid.y + THICK.y / 2;
  const back = mid.y - THICK.y / 2;
  const top = (x: number, y: number, wide: number, deep: number) => {
    c.fillStyle = '#efc27a';
    c.fillRect(x, y - TALL, wide, deep);
    c.fillStyle = 'rgba(122,70,28,0.28)';
    c.fillRect(x + 4, y - TALL + 4, wide - 8, Math.max(1, deep - 8));
  };
  const edge = (...p: number[]) => {
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i] ?? 0, p[i + 1] ?? 0);
    c.stroke();
  };
  const lane = { a: mid.x - THICK.x / 2 + 3, b: mid.x + THICK.x / 2 - 3 };
  c.strokeStyle = INK;
  c.lineWidth = 2.2;
  if (arms & UP) {
    top(lane.a, TALL - 1, lane.b - lane.a, back - TALL + 5);
    edge(lane.a, -2, lane.a, back - TALL + 1);
    edge(lane.b, -2, lane.b, back - TALL + 1);
  }
  // The face towards the attacker.
  const face = c.createLinearGradient(0, front - TALL, 0, front);
  face.addColorStop(0, '#d79d50');
  face.addColorStop(1, '#9c6230');
  c.fillStyle = face;
  c.fillRect(x1, front - TALL, x2 - x1, TALL);
  c.save();
  c.beginPath();
  c.rect(x1, front - TALL, x2 - x1, TALL);
  c.clip();
  c.strokeStyle = 'rgba(84,42,16,0.45)';
  c.lineWidth = 1;
  for (let row = 0; row < 3; row++) {
    const y = front - TALL + 1 + row * 6.3;
    edge(x1, y, x2, y);
    for (let x = (row % 2 ? 7 : 1) - 2; x < w + 2; x += 13) edge(x, y, x, y + 6.3);
  }
  c.restore();
  top(x1, back, x2 - x1, THICK.y);
  c.strokeStyle = INK;
  c.lineWidth = 2.2;
  edge(x1, front, x2, front);
  edge(x1, back - TALL, x2, back - TALL);
  if (!(arms & LEFT)) edge(x1, front, x1, back - TALL);
  if (!(arms & RIGHT)) edge(x2, front, x2, back - TALL);
  // Teeth along the front.
  for (let x = x1 + (arms & LEFT ? 5 : 1.5); x + 7 <= x2; x += 13) {
    c.fillStyle = '#f7d799';
    c.fillRect(x, front - TALL - 6, 8, 8);
    c.lineWidth = 1.4;
    c.strokeRect(x, front - TALL - 6, 8, 8);
  }
  if (arms & DOWN) {
    c.lineWidth = 2.2;
    top(lane.a, front - 5, lane.b - lane.a, h + TALL - front + 7);
    edge(lane.a, front - TALL, lane.a, h + 2);
    edge(lane.b, front - TALL, lane.b, h + 2);
  }
  t.refresh();
  return key;
}

/** What stands on the land: the pieces of wall joined to one another, the gate and the tower. */
export class Land {
  private pieces: Phaser.GameObjects.Image[] = [];
  tower: Phaser.GameObjects.Image | null = null;
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
    private readonly px: Px,
  ) {}

  /** One piece on its own, for the tool that lays it. */
  sample(): string {
    return pieceTexture(
      this.scene,
      this.px(GRID.wide, 0).x,
      this.px(0, 0).y - this.px(0, GRID.tall).y,
      LEFT | RIGHT,
    );
  }

  set(o: { walls: readonly number[]; gate: number | null; tower: number }): void {
    const { scene, box, px } = this;
    for (const p of this.pieces) p.destroy();
    this.pieces = [];
    const w = px(GRID.wide, 0).x - px(0, 0).x;
    const h = px(0, 0).y - px(0, GRID.tall).y;
    const solid = new Set([...o.walls, o.tower, ...(o.gate === null ? [] : [o.gate])]);
    const has = (col: number, row: number) =>
      row >= GRID.front && row < GRID.rows && (col < 0 || col >= GRID.cols || solid.has(cell(col, row)));
    const add = (key: string, x: number, y: number) => {
      const im = scene.make.image({}, false).setTexture(key).setPosition(x, y);
      box.add(im);
      this.pieces.push(im);
      return im;
    };
    for (const c of o.walls) {
      const [col, row] = [colOf(c), rowOf(c)];
      const arms =
        (has(col - 1, row) ? LEFT : 0) |
        (has(col + 1, row) ? RIGHT : 0) |
        (has(col, row + 1) ? UP : 0) |
        (has(col, row - 1) ? DOWN : 0);
      const at = px(centre(c).x, centre(c).y);
      add(pieceTexture(scene, w, h, arms), at.x, at.y + THICK.y / 2)
        .setOrigin(0.5, (TALL + h / 2 + THICK.y / 2) / (h + TALL))
        .setDisplaySize(w + 0.5, h + TALL);
      // Two pieces that touch at a corner leave no way between them: rocks show it.
      for (const side of [-1, 1])
        if (
          col + side >= 0 &&
          col + side < GRID.cols &&
          o.walls.includes(cell(col + side, row + 1)) &&
          !has(col + side, row) &&
          !has(col, row + 1)
        ) {
          const im = add(FX_KEY, at.x + (side * w) / 2, at.y - h / 2 + 8).setFrame(String(FX.rocks));
          im.setScale(38 / im.width);
        }
    }
    if (o.gate !== null) {
      const at = px(centre(o.gate).x, centre(o.gate).y);
      add(doorTexture(scene, 64, 42), at.x, at.y + THICK.y / 2 + 1)
        .setOrigin(0.5, 1)
        .setDisplaySize(w - 2, 40);
    }
    const at = px(centre(o.tower).x, centre(o.tower).y);
    this.tower = add(TOWER_KEY, at.x, at.y + 8).setOrigin(0.5, 0.95);
    this.tower.setScale(82 / this.tower.height);
  }
}

/** The wooden doors of the gate, shut. */
export function doorTexture(scene: Phaser.Scene, w: number, h: number): string {
  const key = 'as-door';
  if (scene.textures.exists(key)) return key;
  const z = 3;
  const t = scene.textures.createCanvas(key, w * z, h * z);
  if (!t) return key;
  const c = t.getContext();
  c.scale(z, z);
  c.fillStyle = '#7a4420';
  c.strokeStyle = INK;
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(1.5, h - 1.5);
  c.lineTo(1.5, 10);
  c.quadraticCurveTo(w / 2, -5, w - 1.5, 10);
  c.lineTo(w - 1.5, h - 1.5);
  c.closePath();
  c.fill();
  c.stroke();
  c.lineWidth = 1.2;
  for (let x = 9; x < w - 4; x += 9) {
    c.beginPath();
    c.moveTo(x, 6);
    c.lineTo(x, h - 2);
    c.stroke();
  }
  c.fillStyle = '#d8a63e';
  for (const y of [13, h - 11]) {
    c.fillRect(3, y, w - 6, 4);
    c.strokeRect(3, y, w - 6, 4);
  }
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(w / 2, 3);
  c.lineTo(w / 2, h - 2);
  c.stroke();
  t.refresh();
  return key;
}

/** A banner on a pole, waving. */
export function banner(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  size: number,
  color: number,
  now: number,
): void {
  g.lineStyle(size * 0.16, 0x4a2610, 1).lineBetween(x, y, x, y - size * 2.2);
  g.lineStyle(size * 0.08, 0xd8a63e, 1).lineBetween(x, y, x, y - size * 2.2);
  const points: Phaser.Math.Vector2[] = [];
  const wave = (k: number) => Math.sin(now / 210 - k * 4) * size * 0.1 * k;
  for (let i = 0; i <= 6; i++)
    points.push(new Phaser.Math.Vector2(x + (i / 6) * size * 1.35, y - size * 2.15 + wave(i / 6)));
  for (let i = 6; i >= 0; i--)
    points.push(new Phaser.Math.Vector2(x + (i / 6) * size * 1.35, y - size * 1.3 + wave(i / 6)));
  g.fillStyle(color, 1).fillPoints(points, true);
  g.lineStyle(size * 0.08, 0x2a1206, 1).strokePoints(points, true, true);
}
