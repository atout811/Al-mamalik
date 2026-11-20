import { createRng } from '@mamalik/shared';
import { line, palm, polygon } from '../kingdom/capitalArt.ts';
import { brush, ellipse, fill, grain, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import {
  inset,
  scatter,
  territoryStyle,
  wobble,
  type AtlasMap,
  type MapGeometry,
  type Point,
} from './mapStyle.ts';

type Pen = CanvasRenderingContext2D;
export const WORLD = 1000;
const MID = WORLD / 2;
const SEA = 480;

function traced(c: Pen, points: readonly Point[]) {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}

function ring(c: Pen, r: number, colour: number, w = 1) {
  c.beginPath();
  c.arc(MID, MID, r, 0, Math.PI * 2);
  c.strokeStyle = hex(colour);
  c.lineWidth = w;
  c.stroke();
}

export function atlasBackdrop(c: Pen, size: number) {
  const middle = size / 2;
  const paper = c.createRadialGradient(middle - 190, middle - 230, 50, middle, middle, size * 0.66);
  paper.addColorStop(0, hex(p.parchment));
  paper.addColorStop(0.43, hex(p.sand));
  paper.addColorStop(0.77, hex(p.walnut));
  paper.addColorStop(1, hex(p.night));
  c.fillStyle = paper;
  c.fillRect(0, 0, size, size);
  const rnd = createRng('atlas-brush');
  for (let i = 0; i < 85; i++) {
    brush(c, i % 2 ? p.cream : p.umber, rnd.next() * size, rnd.next() * size, 30 + rnd.next() * 170, 0.14);
  }
  grain(c, 'atlas-fibre', size, size, 10400);
  c.save();
  c.globalAlpha = 0.22;
  const outer = size / 2 - 38;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    line(c, p.cream, 1.1, [
      [middle, middle],
      [middle + Math.cos(a) * outer, middle + Math.sin(a) * outer],
    ]);
  }
  c.restore();
  c.strokeStyle = hex(p.gold);
  c.lineWidth = 2;
  c.strokeRect(39, 39, size - 78, size - 78);
  c.lineWidth = 1;
  c.strokeRect(28, 28, size - 56, size - 56);
}

function sea(c: Pen, geo: MapGeometry) {
  ellipse(c, p.umber, MID + 5, MID + 10, SEA + 14, SEA + 14);
  const wash = c.createLinearGradient(90, 80, 910, 910);
  wash.addColorStop(0, hex(mix(p.foam, p.water, 0.58)));
  wash.addColorStop(0.4, hex(p.water));
  wash.addColorStop(1, hex(p.deepWater));
  c.beginPath();
  c.arc(MID, MID, SEA, 0, Math.PI * 2);
  c.fillStyle = wash;
  c.fill();
  c.save();
  c.clip();
  grain(c, 'sea-atlas', WORLD, WORLD, 12000);
  const rng = createRng('sea-glints');
  for (let i = 0; i < 260; i++) {
    const a = rng.next() * Math.PI * 2;
    const coast = geo.coastAt(a);
    const r = coast + 7 + rng.next() * (SEA - coast - 10);
    const x = MID + Math.cos(a) * r;
    const y = MID + Math.sin(a) * r;
    c.globalAlpha = 0.25 + rng.next() * 0.24;
    const length = 4 + rng.next() * 15;
    line(c, i % 3 ? p.foam : p.deepWater, 0.9, [
      [x - length, y],
      [x - length * 0.23, y - 2],
      [x + length * 0.4, y - 2],
      [x + length, y],
    ]);
  }
  c.restore();
  for (const [r, colour, width] of [
    [SEA + 8, p.umber, 16],
    [SEA + 14, p.gold, 2.8],
    [SEA + 3, p.gold, 2.1],
  ] as const)
    ring(c, r, colour, width);
  for (let k = 0; k < 96; k++) {
    c.save();
    c.translate(MID, MID);
    c.rotate((k / 96) * Math.PI * 2);
    fill(c, k % 4 === 0 ? p.cream : p.gold, -0.7, -SEA - 12, 1.4, k % 4 ? 4 : 7);
    c.restore();
  }
  for (const offset of [7, 13, 21]) {
    c.beginPath();
    for (let k = 0; k <= 360; k++) {
      const a = (k * Math.PI) / 180;
      const r = geo.coastAt(a) + offset;
      const x = MID + Math.cos(a) * r;
      const y = MID + Math.sin(a) * r;
      if (k) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.strokeStyle = hex(mix(p.water, p.foam, 0.48));
    c.lineWidth = offset === 7 ? 3.2 : 1.15;
    c.stroke();
  }
}

function hill(c: Pen, x: number, y: number, w: number) {
  const points: Point[] = [
    [x - w, y + 4],
    [x - w * 0.84, y - w * 0.23],
    [x - w * 0.35, y - w * 0.7],
    [x, y - w],
    [x + w * 0.29, y - w * 0.57],
    [x + w * 0.58, y - w * 0.22],
    [x + w, y + 3],
  ];
  polygon(c, p.stone, points, 1);
  polygon(c, p.adobe, [
    [x, y - w],
    [x + w * 0.29, y - w * 0.57],
    [x + w * 0.58, y - w * 0.22],
    [x + w, y + 3],
    [x + 1, y + 3],
    [x + w * 0.13, y - w * 0.25],
  ]);
  line(c, p.cream, 2, [
    [x - w * 0.47, y - w * 0.52],
    [x, y - w],
    [x + w * 0.12, y - w * 0.78],
  ]);
  for (let i = 0; i < 4; i++)
    line(c, p.wood, 0.7, [
      [x + (i * w) / 6, y - 5 - i],
      [x + ((i + 1) * w) / 6, y],
    ]);
}

function dune(c: Pen, x: number, y: number, w: number) {
  c.beginPath();
  c.moveTo(x - w, y + 3);
  c.quadraticCurveTo(x - w / 3, y - w * 0.88, x + w, y);
  c.quadraticCurveTo(x, y + 0.16 * w, x - w, y + 3);
  c.fillStyle = hex(p.sand);
  c.fill();
  c.beginPath();
  c.moveTo(x - w, y + 3);
  c.quadraticCurveTo(x - w / 3, y - w * 0.88, x + w, y);
  c.lineWidth = 1.2;
  c.strokeStyle = hex(p.cream);
  c.stroke();
}

function compass(c: Pen) {
  c.save();
  c.translate(819, 832);
  ellipse(c, p.umber, 1, 2, 28, 28);
  ellipse(c, p.parchment, 0, 0, 25, 25);
  ellipse(c, p.deepWater, 0, 0, 22.5, 22.5);
  for (let i = 0; i < 8; i++) {
    c.rotate(Math.PI / 4);
    const spike = i % 2 ? 14 : 28;
    polygon(c, p.gold, [
      [0, -spike],
      [4, -4],
      [0, 0],
      [-4, -4],
    ]);
    polygon(c, p.cream, [
      [0, -spike],
      [0, 0],
      [-4, -4],
    ]);
  }
  ellipse(c, p.cream, 0, 0, 2.4, 2.4);
  c.restore();
}

function fog(c: Pen, cell: readonly Point[], centre: Point, seed: string) {
  const [cx, cy] = centre;
  const rng = createRng(seed);
  fill(c, mix(p.parchment, p.ash, 0.19), 0, 0, WORLD, WORLD);
  let extent = 1;
  for (const [x, y] of cell) extent = Math.max(extent, Math.abs(x - cx), Math.abs(y - cy));
  for (let i = 0; i < 24; i++) {
    const x = cx + (rng.next() - 0.5) * extent * 2;
    const y = cy + (rng.next() - 0.5) * extent * 2;
    brush(c, i % 4 ? p.cream : p.ash, x, y, 11 + rng.next() * 30, 0.43);
  }
  c.setLineDash([2, 5]);
  traced(c, inset(cell, centre, 0.89));
  c.strokeStyle = hex(p.ash);
  c.lineWidth = 1.9;
  c.stroke();
  c.setLineDash([]);
}

export function paintWorld(c: Pen, atlas: AtlasMap, geo: MapGeometry) {
  c.lineJoin = 'round';
  c.lineCap = 'round';
  sea(c, geo);
  traced(c, geo.coast);
  c.fillStyle = hex(p.parchment);
  c.fill();
  c.save();
  c.clip();
  atlas.regions.forEach((region, i) => {
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || cell.length < 3 || !centre) return;
    const style = territoryStyle(region, atlas.colours);
    c.save();
    traced(c, cell);
    c.clip();
    if (!region.detail) {
      fog(c, cell, centre, region.id);
      c.restore();
      return;
    }
    const [cx, cy] = centre;
    fill(c, style.fill, 0, 0, WORLD, WORLD);
    brush(c, p.cream, cx - 16, cy - 21, 93, 0.57);
    for (const [x, y] of scatter(cell, centre, 4, region.id + 'wash', 15))
      brush(c, style.shade, x, y, 31, 0.26);
    traced(c, cell);
    c.lineWidth = 16;
    c.strokeStyle = hex(mix(style.fill, style.shade, 0.36));
    c.stroke();
    const paint = createRng(region.id);
    const spots = scatter(cell, centre, style.brush === 'trees' ? 12 : 7, region.id, 13);
    c.globalAlpha = region.fog.kind === 'last-seen' ? 0.38 : 0.92;
    for (const [x, y] of spots) {
      const size = 0.45 + paint.next() * 0.43;
      switch (style.brush) {
        case 'trees':
          palm(c, x, y, size);
          break;
        case 'hills':
        case 'mine':
          hill(c, x, y, 11 + paint.next() * 14);
          break;
        case 'dunes':
          dune(c, x, y, 15 + paint.next() * 19);
          break;
        case 'fields':
          polygon(
            c,
            p.wheat,
            [
              [x - 6, y + 4],
              [x + 10, y + 3],
              [x + 13, y - 9],
              [x - 3, y - 8],
            ],
            0.7,
          );
          for (let d = -1; d <= 2; d++)
            line(c, p.wood, 0.7, [
              [x - 4 + d * 3, y + 3],
              [x - 1 + d * 3, y - 8],
            ]);
          break;
        case 'scrub':
          line(c, p.olive, 1.4, [
            [x - 3, y - 4],
            [x, y],
            [x + 5, y - 8],
          ]);
          break;
        case 'water':
          line(c, p.foam, 1.4, [
            [x - 13, y],
            [x - 7, y - 2],
            [x + 7, y - 2],
            [x + 13, y],
          ]);
          break;
      }
    }
    if (style.brush === 'water') {
      const river: Point[] = [
        [cx - 87, cy + 51],
        [cx - 54, cy + 10],
        [cx - 11, cy + 16],
        [cx + 18, cy - 12],
        [cx + 39, cy - 37],
        [cx + 90, cy - 59],
      ];
      line(c, p.foam, 16, river);
      line(c, p.water, 12, river);
      line(c, p.deepWater, 2.5, river);
    }
    c.restore();
  });
  grain(c, 'atlas-land', WORLD, WORLD, 15000);
  const byId = new Map(atlas.regions.map((r, i) => [r.id, { r, i }]));
  for (const { a, b, crossesRiver } of atlas.edges) {
    const from = byId.get(a);
    const to = byId.get(b);
    if (from?.r.fog.kind !== 'visible' || to?.r.fog.kind !== 'visible') continue;
    const src = geo.centres[from.i];
    const dst = geo.centres[to.i];
    if (!src || !dst) continue;
    c.setLineDash([1.4, 5.9]);
    line(c, crossesRiver ? p.deepWater : p.umber, 1.6, [src, dst]);
  }
  c.setLineDash([]);
  // Dry ink at the borders keeps ownership legible through the terrain washes.
  atlas.regions.forEach((region, i) => {
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || cell.length < 3 || !centre) return;
    traced(
      c,
      cell.map((pt) => wobble(pt, 1.6)),
    );
    c.strokeStyle = hex(mix(p.umber, p.sand, 0.28));
    c.lineWidth = 1.35;
    c.stroke();
    const style = territoryStyle(region, atlas.colours);
    if (style.border === null) return;
    traced(c, inset(cell, centre, 0.96));
    c.strokeStyle = hex(mix(style.border, p.cream, 0.22));
    c.lineWidth = 7;
    c.stroke();
    c.strokeStyle = hex(style.border);
    c.lineWidth = 4.4;
    c.stroke();
    if (region.detail?.ownerKingdomId === atlas.myKingdomId) {
      traced(c, inset(cell, centre, 0.894));
      c.strokeStyle = hex(p.sun);
      c.lineWidth = 2;
      c.stroke();
    }
  });
  c.restore();
  traced(c, geo.coast);
  c.lineWidth = 4;
  c.strokeStyle = hex(p.umber);
  c.stroke();
  c.lineWidth = 1.4;
  c.strokeStyle = hex(p.stone);
  c.stroke();
  compass(c);
}

export function herald(c: Pen, colour: number, x: number, y: number) {
  polygon(c, p.umber, [
    [x - 10, y - 13],
    [x + 10, y - 13],
    [x + 9, y],
    [x, y + 8],
    [x - 9, y],
  ]);
  polygon(c, colour, [
    [x - 8, y - 11],
    [x + 8, y - 11],
    [x + 7, y - 1],
    [x, y + 5],
    [x - 7, y - 1],
  ]);
  polygon(c, p.sun, [
    [x, y - 9],
    [x + 4.5, y - 4],
    [x, y + 1],
    [x - 4.5, y - 4],
  ]);
  ellipse(c, p.cream, x, y - 4, 1.4, 1.4);
}
