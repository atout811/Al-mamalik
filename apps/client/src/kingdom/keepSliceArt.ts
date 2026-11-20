import { createRng } from '@mamalik/shared';
import { fill, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import { isoQuad, keepSpec, projectIso, type IsoPoint, type KeepBlock } from './capitalIso.ts';

type Pen = CanvasRenderingContext2D;
export type Footprint = readonly [col: number, row: number, width: number, depth: number];
type Material = KeepBlock['material'];

const materials = {
  mudbrick: { roof: mix(p.sand, p.stone, 0.5), left: p.adobe, right: mix(p.adobe, p.umber, 0.34) },
  limestone: { roof: p.parchment, left: p.stone, right: mix(p.stone, p.shadow, 0.43) },
};

export function castShadow(
  c: Pen,
  blocks: readonly Pick<KeepBlock, 'col' | 'row' | 'width' | 'depth' | 'top' | 'crown'>[],
) {
  c.save();
  c.fillStyle = hex(p.umber) + '31';
  c.shadowColor = hex(p.umber) + 'ab';
  c.shadowBlur = 9;
  c.shadowOffsetX = 2;
  c.shadowOffsetY = 2;
  c.beginPath();
  for (const b of blocks) {
    const top = b.top + (b.crown === 'merlons' ? 8 : b.crown ? 5 : 0);
    const dx = top * 0.35;
    const dy = top * 0.2;
    const [north, east, front, west] = isoQuad(b.col, b.row, b.width, b.depth);
    c.moveTo(...north);
    c.lineTo(...east);
    c.lineTo(east[0] + dx, east[1] + dy);
    c.lineTo(front[0] + dx, front[1] + dy);
    c.lineTo(west[0] + dx, west[1] + dy);
    c.lineTo(...west);
    c.closePath();
  }
  c.fill();
  c.restore();
}

export function arch(c: Pen, x: number, bottom: number, w: number, h: number, pigment: number) {
  const shoulder = bottom - h + w * 0.48;
  c.beginPath();
  c.moveTo(x - w / 2, bottom);
  c.lineTo(x - w / 2, shoulder);
  c.quadraticCurveTo(x - w * 0.47, bottom - h * 0.85, x, bottom - h);
  c.quadraticCurveTo(x + w * 0.47, bottom - h * 0.85, x + w / 2, shoulder);
  c.lineTo(x + w / 2, bottom);
  c.closePath();
  c.fillStyle = hex(pigment);
  c.fill();
}

function doorway(c: Pen, x: number, bottom: number, gate: boolean, colour: number) {
  const w = gate ? 26 : 19;
  const h = gate ? 26 : 22;
  arch(c, x, bottom, w + 7, h + 4, mix(colour, p.cream, 0.58));
  arch(c, x + 0.4, bottom, w, h, p.umber);
  arch(c, x + 1.5, bottom - 1, w - 4, h - 2, p.night);
  polygon(c, mix(p.umber, p.walnut, 0.5), [
    [x - w / 2, bottom],
    [x - w / 2 + 3, bottom - 3],
    [x + w / 2 - 3, bottom - 3],
    [x + w / 2, bottom],
  ]);
  fill(c, mix(colour, p.cream, 0.75), x - 1.55, bottom - h - 4.2, 3.1, 4.2);
}

function wall(
  c: Pen,
  from: IsoPoint,
  to: IsoPoint,
  h: number,
  colour: number,
  material: Material,
  entrance: KeepBlock['entrance'],
  glazed: boolean,
) {
  const w = to[0] - from[0];
  c.save();
  c.transform(1, (to[1] - from[1]) / w, 0, 1, from[0], from[1]);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  const light = c.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, hex(colour));
  light.addColorStop(1, hex(mix(colour, p.umber, 0.29)));
  c.fillStyle = light;
  c.fillRect(0, 0, w, h);
  const course = material === 'mudbrick' ? 5.8 : 7;
  const rng = createRng(`keep wall ${from} ${to}`);
  for (let y = 2.4, row = 0; y < h; y += course, row++) {
    for (let x = row % 2 ? -6.3 : 0; x < w; x += 12.6) {
      const tone = mix(colour, rng.next() > 0.54 ? p.parchment : p.umber, rng.next() * 0.23);
      c.globalAlpha = 0.65;
      fill(c, tone, x + 0.65, y + 0.7, 11.8, course - 0.85);
      c.globalAlpha = 1;
      if (rng.next() > 0.7) fill(c, mix(tone, p.cream, 0.32), x + 1, y + 0.8, 5 + rng.next() * 5, 0.75);
    }
    fill(c, mix(colour, p.umber, 0.32), 0, y, w, 0.62);
    const chip = rng.next() * w;
    polygon(c, mix(colour, p.umber, 0.33), [
      [chip, y],
      [chip + 3.3, y],
      [chip + 2.3, y + 1.7],
    ]);
  }
  if (glazed) {
    fill(c, mix(p.tile, colour, 0.16), 0, 2, w, 3.4);
    for (let x = 2.5; x < w; x += 5.3) fill(c, mix(p.tile, p.parchment, 0.43), x, 2.7, 1.25, 1.4);
  }
  if (entrance) {
    doorway(
      c,
      w * (entrance === 'hall' && material === 'mudbrick' && w > 60 ? 0.38 : 0.5),
      h,
      entrance === 'gate',
      colour,
    );
  } else if (h > 24) {
    const slots = w > 44 ? [w * 0.3, w * 0.72] : [w * 0.53];
    for (const x of slots) {
      arch(c, x, h * 0.47, 4.9, 10.7, mix(colour, p.parchment, 0.45));
      arch(c, x + 0.5, h * 0.46, 2.9, 8.5, p.umber);
    }
  }
  fill(c, mix(colour, p.umber, 0.42), 0, h - 1.6, w, 1.6);
  c.restore();
}

export function prism(
  c: Pen,
  bounds: Footprint,
  base: number,
  top: number,
  material: Material,
  detailed: boolean,
  entrance?: KeepBlock['entrance'],
  glazed = false,
) {
  const colour = materials[material];
  const [, east, front, west] = isoQuad(...bounds, top);
  const [, lowEast, lowFront, lowWest] = isoQuad(...bounds, base);
  if (detailed) {
    wall(c, west, front, top - base, colour.left, material, entrance, glazed);
    wall(c, front, east, top - base, colour.right, material, undefined, glazed);
  } else {
    polygon(c, colour.left, [west, front, lowFront, lowWest]);
    polygon(c, colour.right, [front, east, lowEast, lowFront]);
  }
  polygon(c, colour.roof, isoQuad(...bounds, top));
  line(c, mix(colour.roof, p.cream, 0.43), 0.9, [west, front]);
  line(c, mix(colour.right, p.umber, 0.28), 0.65, [front, lowFront]);
}

function crown(c: Pen, block: KeepBlock) {
  const { col, row, width: w, depth: d, top, material } = block;
  const rim = 0.119;
  const height = block.crown === 'merlons' ? 3 : 4.6;
  const topColour = materials[material].roof;
  const roof = isoQuad(col + rim, row + rim, w - rim * 2, d - rim * 2, top);
  polygon(c, mix(topColour, p.wood, 0.13), roof);
  line(c, mix(topColour, p.umber, 0.27), 1.3, [roof[3], roof[0], roof[1]]);
  for (let y = row + rim + 0.27; y < row + d - rim; y += 0.27) {
    line(c, mix(topColour, p.wood, 0.24), 0.65, [
      projectIso(col + rim, y, top),
      projectIso(col + w - rim, y, top),
    ]);
  }

  const sides: readonly (readonly [Footprint, boolean])[] = [
    [[col, row, w, rim], true],
    [[col, row + rim, rim, d - rim * 2], false],
    [[col + w - rim, row + rim, rim, d - rim * 2], false],
    [[col, row + d - rim, w, rim], true],
  ];
  for (const [bounds, horizontal] of sides) {
    prism(c, bounds, top, top + height, material, false);
    if (block.crown !== 'merlons') continue;
    const [x, y, width, depth] = bounds;
    const length = horizontal ? width : depth;
    const count = Math.max(2, Math.round(length / 0.27));
    const step = length / count;
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.19) * step;
      const merlon: Footprint = horizontal
        ? [x + offset, y, step * 0.67, depth]
        : [x, y + offset, width, step * 0.67];
      prism(c, merlon, top + height, top + height + (i % 3 === 1 ? 4 : 5.6), material, false);
    }
  }
}

export function hangBanner(c: Pen, col: number, row: number, z: number, colour: number, length = 22) {
  const [x, y] = projectIso(col, row, z);
  c.save();
  c.translate(x, y);
  c.transform(1, 0.5, 0, 1, 0, 0);
  line(c, p.night, 2.1, [
    [-7, 1],
    [8, 1],
  ]);
  polygon(c, p.umber, [
    [-5, 2],
    [7, 2],
    [7, length],
    [1, length - 3],
    [-5, length],
  ]);
  polygon(c, colour, [
    [-6, 0],
    [5, 0],
    [5, length - 2],
    [0, length - 5],
    [-6, length - 2],
  ]);
  line(c, p.gold, 0.9, [
    [-5, 1],
    [-5, length - 4],
  ]);
  polygon(c, p.cream, [
    [-0.5, 5],
    [2.3, 8],
    [-0.5, 12],
    [-3.3, 8],
  ]);
  c.restore();
}

export function paintBlock(c: Pen, block: KeepBlock) {
  const { col, row, width, depth, base, top, material, entrance } = block;
  prism(c, [col, row, width, depth], base, top, material, true, entrance, block.crown === 'glazed');
  if (block.crown) crown(c, block);
  if (block.banner) hangBanner(c, col + width / 2, row + depth, top - 4, p.tile, 27);
  if (entrance && base > 0) {
    const stairWidth = entrance === 'gate' ? 1.04 : 0.82;
    const stairCol = col + (width - stairWidth) / 2;
    for (let step = 1; step <= 3; step++) {
      prism(
        c,
        [stairCol, row + depth, stairWidth, (4 - step) * 0.13],
        0,
        (base * step) / 3,
        'limestone',
        false,
      );
    }
  }
}

export function paintKeep(c: Pen, level: number) {
  for (const block of keepSpec(level)) paintBlock(c, block);
}
