import { ellipse, hex, pigment as p } from '../ui/sceneArt.ts';

type Pen = CanvasRenderingContext2D;
type Point = readonly [number, number];

export function polygon(c: Pen, colour: number, points: readonly Point[], outline = 0) {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fillStyle = hex(colour);
  c.fill();
  if (outline) {
    c.lineWidth = outline;
    c.strokeStyle = hex(p.umber);
    c.stroke();
  }
}

export function line(c: Pen, colour: number, width: number, points: readonly Point[]) {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.strokeStyle = hex(colour);
  c.lineWidth = width;
  c.stroke();
}

export function palm(c: Pen, x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.globalAlpha *= 0.24;
  ellipse(c, p.ink, 9, 1, 19, 4);
  c.globalAlpha /= 0.24;
  line(c, p.walnut, 4, [
    [0, 0],
    [1, -11],
    [5, -27],
  ]);
  line(c, p.sand, 1, [
    [-1, 0],
    [0, -12],
    [4, -26],
  ]);
  c.translate(5, -27);
  for (let i = 0; i < 9; i++) {
    c.rotate((Math.PI * 2) / 9);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(9, -11, 18, 0);
    c.quadraticCurveTo(10, -5, 1, 2);
    c.fillStyle = hex(i % 3 ? p.olive : p.leaf);
    c.fill();
    line(c, p.leaf, 0.8, [
      [0, 0],
      [8, -4],
      [15, -2],
    ]);
  }
  c.restore();
}
