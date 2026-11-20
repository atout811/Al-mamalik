import { cellKey, type FortKind } from '@mamalik/shared';
import { ellipse, mix, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import { isoQuad, projectIso } from './capitalIso.ts';
import { paintScaffold } from './capitalBuildings.ts';
import { arch, castShadow, paintBlock, prism, type Footprint } from './keepSliceArt.ts';
import { fortHealth } from './layout.ts';

export interface FortDraw {
  kind: FortKind;
  col: number;
  row: number;
  state: 'built' | 'new' | 'pending';
  hp?: number;
  open?: boolean;
}

const sides = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
const masonry = (kind?: FortKind) =>
  kind === 'wall_stone' || kind === 'wall_wood' || kind === 'tower' || kind === 'gate';

export function fortPositions(forts: readonly FortDraw[]) {
  return new Map(forts.map((f) => [cellKey(f.col, f.row), f.kind]));
}

export function fortSpec(f: FortDraw, positions: ReadonlyMap<string, FortKind>) {
  const neighbours = sides.map(([dx, dy]) => positions.get(cellKey(f.col + dx, f.row + dy)));
  const joins = neighbours.reduce(
    (mask, kind, i) =>
      mask | ((f.kind === 'moat' ? kind === 'moat' : masonry(f.kind) && masonry(kind)) ? 1 << i : 0),
    0,
  );
  const health = fortHealth(f.kind, f.hp);
  const damage = health === 0 ? 3 : health < 0.5 ? 2 : health < 1 ? 1 : 0;
  return { kind: f.kind, state: f.state, joins, damage, open: f.open ?? false };
}

export type FortSpec = ReturnType<typeof fortSpec>;

export function fortRise(spec: FortSpec) {
  if (spec.damage === 3) return 5;
  switch (spec.kind) {
    case 'wall_wood':
      return 17;
    case 'wall_stone':
      return 23;
    case 'gate':
      return 36;
    case 'tower':
      return 48;
    default:
      return 0;
  }
}

export function paintFortShadow(c: CanvasRenderingContext2D, spec: FortSpec) {
  const top = fortRise(spec);
  if (top) castShadow(c, [{ col: -0.28, row: -0.28, width: 0.56, depth: 0.56, top }]);
}

function arms(mask: number, span: number): Footprint[] {
  const half = span / 2;
  const a = 0.5 - half;
  const edges: Footprint[] = [
    [-half, -0.5, span, a],
    [half, -half, a, span],
    [-half, half, span, a],
    [-0.5, -half, a, span],
  ];
  return edges.filter((_, i) => mask & (1 << i));
}

function paintMoat(c: CanvasRenderingContext2D, joins: number) {
  const bank: Footprint[] = [[-0.35, -0.35, 0.7, 0.7], ...arms(joins, 0.7)];
  const water: Footprint[] = [[-0.27, -0.27, 0.54, 0.54], ...arms(joins, 0.54)];
  for (const quad of bank) polygon(c, p.umber, isoQuad(...quad));
  for (const quad of water) polygon(c, p.water, isoQuad(...quad, -2));
  for (const [col, row] of [
    [-0.19, -0.08],
    [-0.06, 0.08],
    [0.2, -0.02],
  ] as const) {
    line(c, mix(p.water, p.foam, 0.53), 1, [projectIso(col, row, -2), projectIso(col + 0.12, row, -2)]);
  }
}

function palisade(c: CanvasRenderingContext2D, bounds: Footprint, height: number) {
  const [col, row, w, d] = bounds;
  const alongCol = w >= d;
  const count = Math.max(2, Math.round(Math.max(w, d) / 0.14));
  for (let i = 0; i < count; i++) {
    const x = col + w * (alongCol ? (i + 0.5) / count : 0.5);
    const y = row + d * (alongCol ? 0.5 : (i + 0.5) / count);
    const [px, py] = projectIso(x, y);
    polygon(
      c,
      i % 2 ? p.wood : p.walnut,
      [
        [px - 3, py],
        [px - 3, py - height + 5],
        [px, py - height],
        [px + 3, py - height + 5],
        [px + 3, py + 1],
      ],
      0.55,
    );
    line(c, p.sand, 0.8, [
      [px - 2, py - 1],
      [px - 2, py - height + 5],
      [px, py - height + 1],
    ]);
  }
}

function paintMasonry(c: CanvasRenderingContext2D, spec: FortSpec) {
  const { kind, joins, damage } = spec;
  const top = fortRise(spec);
  if (damage === 3) {
    prism(c, [-0.36, -0.22, 0.66, 0.45], 0, top, 'limestone', true);
    prism(c, [0.05, 0.16, 0.25, 0.21], 0, 2, 'limestone', false);
    return;
  }
  const wood = kind === 'wall_wood';
  const vertical = (joins & 5) !== 0 && (joins & 10) === 0;
  const bounds: Footprint =
    kind === 'gate'
      ? vertical
        ? [-0.29, -0.5, 0.58, 1]
        : [-0.5, -0.29, 1, 0.58]
      : kind === 'tower'
        ? [-0.4, -0.4, 0.8, 0.8]
        : !joins
          ? [-0.36, -0.16, 0.72, 0.32]
          : [-0.16, -0.16, 0.32, 0.32];
  const segments = kind === 'gate' ? [] : arms(joins, 0.32);
  const paintSegment = (bit: Footprint) =>
    wood ? palisade(c, bit, top) : prism(c, bit, 0, kind === 'wall_stone' ? top - 3 : 20, 'limestone', true);
  for (const segment of segments.filter(([col, row]) => col === -0.5 || row === -0.5)) paintSegment(segment);
  if (wood) palisade(c, bounds, top);
  else {
    const [col, row, width, depth] = bounds;
    paintBlock(c, {
      col,
      row,
      width,
      depth,
      base: 0,
      top,
      material: 'limestone',
      crown: damage >= 2 ? 'parapet' : 'merlons',
      ...(kind === 'gate' && !vertical ? { entrance: 'gate' } : {}),
    });
    if (kind === 'gate' && vertical) {
      const [x, y] = projectIso(col + width, row + depth / 2);
      c.save();
      c.translate(x, y);
      c.transform(1, -0.5, 0, 1, 0, 0);
      arch(c, 0, 0, 24, 26, p.umber);
      arch(c, 0, 0, 19, 23, p.night);
      c.restore();
    }
    if (kind === 'gate') {
      const [x, y] = vertical
        ? projectIso(col + width, row + depth / 2)
        : projectIso(col + width / 2, row + depth);
      c.save();
      c.translate(x, y);
      c.transform(1, vertical ? -0.5 : 0.5, 0, 1, 0, 0);
      if (spec.open) {
        line(c, p.sand, 1.7, [
          [-10, -0.5],
          [8, -0.5],
        ]);
      } else {
        arch(c, 0, 0, 17, 22, p.walnut);
        for (const board of [-6, -3, 3, 6]) {
          line(c, p.wood, 0.85, [
            [board, -14],
            [board, -1],
          ]);
        }
        for (const strap of [-12, -5]) {
          line(c, p.ink, 1.8, [
            [-8, strap],
            [8, strap],
          ]);
          ellipse(c, p.stone, -4, strap, 0.8, 0.8);
          ellipse(c, p.stone, 4, strap, 0.8, 0.8);
        }
        line(c, p.night, 1.3, [
          [0, -21],
          [0, 0],
        ]);
      }
      c.restore();
    }
  }
  for (const segment of segments.filter(([col, row]) => col > -0.5 && row > -0.5)) paintSegment(segment);
  if (damage > 0) {
    const [col, row, width, depth] = bounds;
    const [x, y] = projectIso(col + width * 0.73, row + depth, top * 0.57);
    line(c, p.umber, 1.5, [
      [x - 4, y - 5],
      [x + 1, y - 1],
      [x - 2, y + 4],
      [x + 2, y + 6],
    ]);
    if (damage === 2)
      polygon(c, p.shadow, [
        [x - 9, y + 7],
        [x + 2, y + 6],
        [x - 3, y + 11],
      ]);
  }
}

export function paintFort(c: CanvasRenderingContext2D, spec: FortSpec) {
  if (spec.kind === 'moat') paintMoat(c, spec.joins);
  else if (masonry(spec.kind)) paintMasonry(c, spec);
  else if (spec.kind === 'spikes') {
    polygon(c, p.shadow, isoQuad(-0.34, -0.34, 0.68, 0.68));
    polygon(c, p.umber, isoQuad(-0.25, -0.25, 0.5, 0.5));
    for (const [col, row] of [
      [-0.18, -0.16],
      [0.09, -0.14],
      [-0.16, 0.03],
      [0.03, 0.09],
    ] as const) {
      const [x, y] = projectIso(col, row);
      polygon(c, p.stone, [
        [x - 2, y],
        [x + 1, y - 13],
        [x + 3, y + 1],
      ]);
    }
  } else {
    ellipse(c, p.umber, 2, 2, 11, 5);
    line(c, p.walnut, 2.7, [
      [-11, 3],
      [0, -18],
      [11, 3],
    ]);
    ellipse(c, p.ink, 0, -4, 8, 6);
    ellipse(c, p.adobe, 0, -8, 8.2, 3.5);
    ellipse(c, p.umber, 0, -8, 6.1, 2.1);
    ellipse(c, p.gold, -2, -8, 2.8, 1.2);
  }
  if (spec.state === 'pending') paintScaffold(c, 0.86, 16, false);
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
