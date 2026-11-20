import { createRng } from '@mamalik/shared';
import { brush, ellipse, fill, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import { ISO_HALF_HEIGHT, ISO_HALF_WIDTH, KEEP_SLOT, projectIso } from './capitalIso.ts';

export const COURT_RISE = 5;
const COURT_EDGE = KEEP_SLOT.size / 2;
const PATCH_EDGE = COURT_EDGE + 2;

type Pen = CanvasRenderingContext2D;

function diamond(low: number, high: number, z: number) {
  return [
    projectIso(low, low, z),
    projectIso(high, low, z),
    projectIso(high, high, z),
    projectIso(low, high, z),
  ] as const;
}

function edge(c: Pen, low: number, high: number, top: number, bottom: number, left: number, right: number) {
  const [, east, front, west] = diamond(low, high, top);
  const [, lowerEast, lowerFront, lowerWest] = diamond(low, high, bottom);
  polygon(c, left, [west, front, lowerFront, lowerWest]);
  polygon(c, right, [front, east, lowerEast, lowerFront]);
}

function groundPlane(c: Pen, z = 0) {
  c.transform(ISO_HALF_WIDTH, ISO_HALF_HEIGHT, -ISO_HALF_WIDTH, ISO_HALF_HEIGHT, 0, -z);
}

const sand = [
  mix(p.sand, p.duneWash, 0.54),
  mix(p.sand, p.parchment, 0.35),
  mix(p.sand, p.adobe, 0.22),
  mix(p.sand, p.sun, 0.25),
];

function paintSand(c: Pen) {
  const outline = diamond(-PATCH_EDGE, PATCH_EDGE, 0);
  edge(c, -PATCH_EDGE, PATCH_EDGE, 0, -9, p.adobe, p.shadow);
  edge(c, -PATCH_EDGE, PATCH_EDGE, 0, -2, p.stone, p.wood);
  polygon(c, p.sand, outline);
  c.save();
  c.clip();
  for (let row = -PATCH_EDGE; row < PATCH_EDGE; row++) {
    for (let col = -PATCH_EDGE; col < PATCH_EDGE; col++) {
      const rng = createRng(`slice sand ${col},${row}`);
      const [x, y] = projectIso(col + rng.next(), row + rng.next());
      const wash = sand[Math.floor(rng.next() * sand.length)] ?? p.sand;
      brush(c, wash, x, y, 21 + rng.next() * 15, 0.85);
      for (let i = 0; i < 19; i++) {
        const [sx, sy] = projectIso(col + rng.next(), row + rng.next());
        const length = rng.next() * 2.7 + 0.3;
        c.globalAlpha = 0.1 + rng.next() * 0.32;
        ellipse(c, i % 3 === 0 ? p.wood : p.cream, sx, sy, length, length * 0.28);
      }
      c.globalAlpha = 1;
    }
  }
  c.restore();
}

function paintPath(c: Pen) {
  c.save();
  groundPlane(c);
  // Join four tile edge midpoints so the worn surface continues through the corners.
  const route = new Path2D();
  route.moveTo(-0.5, COURT_EDGE);
  route.lineTo(-0.5, 3.13);
  route.quadraticCurveTo(-0.5, 3.5, -0.1, 3.5);
  route.lineTo(1.12, 3.5);
  route.quadraticCurveTo(1.5, 3.5, 1.5, 3.87);
  route.lineTo(1.5, PATCH_EDGE);
  c.lineWidth = 0.77;
  c.strokeStyle = hex(mix(p.sand, p.adobe, 0.52));
  c.stroke(route);
  c.lineWidth = 0.65;
  c.strokeStyle = hex(mix(p.sand, p.parchment, 0.52));
  c.stroke(route);
  c.lineWidth = 0.34;
  c.strokeStyle = hex(mix(p.sand, p.duneWash, 0.56));
  c.stroke(route);

  const tiles = [
    { col: -1, row: 2, sandy: false },
    { col: -1, row: 3, sandy: true },
    { col: 0, row: 3, sandy: false },
    { col: 1, row: 3, sandy: true },
  ];
  for (const { col, row, sandy } of tiles) {
    c.save();
    c.beginPath();
    c.rect(col, row, 1, 1);
    c.clip();
    c.lineWidth = sandy ? 0.21 : 0.065;
    c.strokeStyle = hex(mix(p.duneWash, sandy ? p.parchment : p.adobe, 0.4));
    c.setLineDash(sandy ? [0.07, 0.17, 0.05, 0.29] : [0.24, 0.13, 0.1, 0.22]);
    c.lineDashOffset = col * 0.27;
    c.stroke(route);
    c.restore();
  }
  c.restore();
}

export function paintCourtyard(c: Pen) {
  const low = -COURT_EDGE;
  const high = COURT_EDGE;
  const [, east, front, west] = diamond(low, high, 0);
  c.save();
  c.globalAlpha = 0.29;
  line(c, p.umber, 3.5, [west, front, east]);
  c.restore();
  edge(c, low, high, COURT_RISE, 0, p.adobe, p.shadow);
  polygon(c, mix(p.stone, p.wood, 0.29), diamond(low, high, COURT_RISE));
  c.save();
  c.clip();
  groundPlane(c, COURT_RISE);
  const rng = createRng('slice courtyard');
  for (let row = 0; row < 8; row++) {
    for (let col = low - (row % 2 ? 0.29 : 0); col < high; col += 0.58) {
      const y = low + row * 0.5;
      const tone = mix(p.stone, p.parchment, rng.next() * 0.73);
      fill(c, tone, col + 0.014, y + 0.016, 0.55, 0.465);
      fill(c, mix(tone, p.cream, 0.54), col + 0.022, y + 0.018, 0.49, 0.023);
      fill(c, mix(tone, p.adobe, 0.35), col + rng.next() * 0.4, y + 0.36, 0.08, 0.035);
    }
  }
  c.restore();

  for (let i = 0; i < 8; i++) {
    const at = low + i * 0.5;
    const stop = at + 0.46;
    const inset = i % 3 ? 0.11 : 0.15;
    polygon(c, i % 3 ? p.parchment : p.stone, [
      projectIso(at, high - inset, COURT_RISE),
      projectIso(stop, high - 0.11, COURT_RISE),
      projectIso(stop, high, COURT_RISE),
      projectIso(at + 0.04, high, COURT_RISE),
    ]);
    polygon(c, i % 3 ? p.stone : p.sand, [
      projectIso(high - 0.12, at, COURT_RISE),
      projectIso(high, at + 0.025, COURT_RISE),
      projectIso(high, stop, COURT_RISE),
      projectIso(high - inset, stop, COURT_RISE),
    ]);
  }
}

export function paintKeepGround(c: Pen) {
  paintSand(c);
  paintPath(c);
  paintCourtyard(c);
}
