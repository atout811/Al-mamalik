import { BUILDING_SLOTS, createRng, GRID } from '@mamalik/shared';
import { brush, ellipse, mix, pigment as p } from '../ui/sceneArt.ts';
import { line, palm, polygon } from './capitalArt.ts';
import { CAPITAL_ORIGIN, isoQuad, projectIso, type IsoPoint } from './capitalIso.ts';

type Pen = CanvasRenderingContext2D;
export const CAPITAL_PALMS: readonly IsoPoint[] = [
  [3.35, 7.15],
  [10.2, 6.3],
  [17.65, 12.7],
  [3.1, 11.4],
  [9.3, 18.05],
];

const sand = [p.duneWash, p.sand, mix(p.sand, p.adobe, 0.33), mix(p.sand, p.parchment, 0.38)];
const streets: readonly (readonly IsoPoint[])[] = [
  [
    [1.2, 12.5],
    [7.5, 12.5],
    [12.5, 12.5],
    [12.5, 7.5],
    [15.7, 7.5],
  ],
  [
    [7.5, 12.5],
    [7.5, 8.2],
    [8.5, 8.2],
    [8.5, 5.5],
    [2.6, 5.5],
  ],
  [
    [8.5, 5.5],
    [11.6, 5.5],
    [11.6, 7.5],
    [12.5, 7.5],
  ],
  [
    [7.5, 12.5],
    [7.5, 18.4],
    [15.4, 18.4],
    [15.4, 13.4],
    [12.5, 13.4],
    [12.5, 12.5],
  ],
];

function paintLanes(c: Pen, origin: IsoPoint) {
  c.save();
  c.transform(32, 16, -32, 16, ...origin);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const route of streets) {
    line(c, mix(p.sand, p.adobe, 0.38), 0.57, route);
    line(c, mix(p.sand, p.parchment, 0.42), 0.49, route);
    line(c, mix(p.sand, p.duneWash, 0.6), 0.33, route);
  }
  c.setLineDash([0.07, 0.35, 0.11, 0.21]);
  for (const route of streets) line(c, mix(p.sand, p.parchment, 0.56), 0.17, route);
  c.restore();
}

/** Rectangular canvas chunks share one projection, including strokes that cross chunk edges. */
export function paintCapitalGround(
  c: Pen,
  left: number,
  top: number,
  width: number,
  height: number,
  origin = CAPITAL_ORIGIN,
  margin = 0,
) {
  const edge = margin + 0.54;
  const span = GRID + edge * 2;
  const outline = isoQuad(-edge, -edge, span, span, 0, origin);
  const [, east, front, west] = outline;
  const [, lowEast, lowFront, lowWest] = isoQuad(-edge, -edge, span, span, -10, origin);
  polygon(c, p.adobe, [west, front, lowFront, lowWest]);
  polygon(c, p.shadow, [front, east, lowEast, lowFront]);
  polygon(c, p.sand, outline);
  c.save();
  c.clip();
  for (let row = -margin - 1; row <= GRID + margin; row++) {
    for (let col = -margin - 1; col <= GRID + margin; col++) {
      const [cx, cy] = projectIso(col + 0.5, row + 0.5, 0, origin);
      if (cx + 56 < left || cx - 56 > left + width || cy + 45 < top || cy - 45 > top + height) continue;
      const rng = createRng(`capital sand ${col} ${row}`);
      const colour = sand[Math.floor(rng.next() * sand.length)] ?? p.sand;
      brush(c, colour, cx + 9 * (rng.next() - 0.5), cy + 9 * (rng.next() - 0.5), 25 + rng.next() * 12, 0.84);
      for (let i = 0; i < 13; i++) {
        const [x, y] = projectIso(col + rng.next(), row + rng.next(), 0, origin);
        c.globalAlpha = 0.13 + rng.next() * 0.26;
        const size = 0.4 + rng.next() * 1.9;
        ellipse(c, i % 3 ? p.cream : p.wood, x, y, size, size * 0.36);
      }
      c.globalAlpha = 1;
    }
  }
  paintLanes(c, origin);
  for (const slot of Object.values(BUILDING_SLOTS)) {
    const plot = isoQuad(slot.col + 0.18, slot.row + 0.18, slot.size - 0.36, slot.size - 0.36, 0, origin);
    c.globalAlpha = 0.17;
    polygon(c, p.duneWash, plot);
    line(c, p.wood, 0.9, [...plot, plot[0]]);
  }
  c.globalAlpha = 1;
  c.restore();
  line(c, mix(p.parchment, p.sand, 0.5), 1.7, [...outline, outline[0]]);
}

export function paintPalm(c: Pen) {
  palm(c, 0, 0, 0.9);
}
