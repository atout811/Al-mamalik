import { ellipse, fill, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import { isoQuad, projectIso, type IsoPoint, type KeepBlock } from './capitalIso.ts';
import type { PlotSpec } from './capitalSpecs.ts';
import { arch, hangBanner, paintBlock, prism } from './keepSliceArt.ts';

type Pen = CanvasRenderingContext2D;

function awning(
  c: Pen,
  col: number,
  row: number,
  width: number,
  depth: number,
  rise: number,
  colour: number,
) {
  const roof = isoQuad(col, row, width, depth, rise);
  const ground = isoQuad(col, row, width, depth);
  for (const i of [2, 3] as const) line(c, p.walnut, 2.4, [ground[i], roof[i]]);
  polygon(c, colour, roof);
  for (let i = 0; i < 5; i += 2) {
    polygon(c, mix(colour, p.cream, 0.44), isoQuad(col + (i * width) / 5, row, width / 5, depth, rise));
  }
  const eave = isoQuad(col, row, width, depth, rise - 3.5);
  polygon(c, mix(colour, p.umber, 0.34), [roof[3], roof[2], eave[2], eave[3]]);
  line(c, mix(colour, p.cream, 0.52), 1, [roof[3], roof[2]]);
}

function timberFence(c: Pen, start: IsoPoint, end: IsoPoint, height = 9) {
  for (const z of [height - 2, height - 6]) {
    line(c, p.wood, 2.1, [projectIso(...start, z), projectIso(...end, z)]);
  }
  for (const t of [0, 0.333, 0.667, 1]) {
    const col = start[0] + (end[0] - start[0]) * t;
    const row = start[1] + (end[1] - start[1]) * t;
    line(c, p.walnut, 2.3, [projectIso(col, row), projectIso(col, row, height)]);
  }
}

function crate(c: Pen, x: number, y: number, w = 13, h = 9) {
  polygon(c, p.adobe, [
    [x - w / 2, y - h],
    [x, y - h - 4],
    [x + w / 2, y - h],
    [x, y - h + 4],
  ]);
  polygon(c, p.wood, [
    [x - w / 2, y - h],
    [x, y - h + 4],
    [x, y + 4],
    [x - w / 2, y],
  ]);
  polygon(c, p.walnut, [
    [x, y - h + 4],
    [x + w / 2, y - h],
    [x + w / 2, y],
    [x, y + 4],
  ]);
  line(c, p.sand, 1, [
    [x - w / 2 + 1, y - h + 2],
    [x - 1, y + 2],
  ]);
}

function bin(c: Pen, x: number, y: number, radius = 9, height = 16) {
  ellipse(c, p.umber, x + 1, y + 1, radius + 1, 4);
  ellipse(c, p.wood, x, y - 1, radius, 4);
  fill(c, p.adobe, x - radius, y - height, radius * 2, height - 1);
  fill(c, p.wood, x + radius * 0.39, y - height, radius * 0.61, height - 1);
  ellipse(c, p.sand, x, y - height, radius + 0.5, 4.8);
  ellipse(c, p.wheat, x, y - height - 0.2, radius - 2, 3.4);
  for (const dx of [-3, 1, 4]) ellipse(c, p.cream, x + dx, y - height + dx * 0.3, 0.9, 0.65);
}

function roofChimney(main: KeepBlock): KeepBlock {
  return {
    col: main.col + main.width * 0.72 - 0.08,
    row: main.row + main.depth * 0.33,
    width: 0.17,
    depth: 0.17,
    base: main.top,
    top: main.top + 13,
    material: main.material,
  };
}

export function chimneyMouth(spec: PlotSpec): IsoPoint | undefined {
  if (spec.job !== 'home' && spec.job !== 'forge') return;
  const shaft = roofChimney(spec.main);
  return projectIso(shaft.col + shaft.width / 2, shaft.row + shaft.depth / 2, shaft.top + 2);
}

function paintCrops(c: Pen, span: number) {
  polygon(c, mix(p.adobe, p.walnut, 0.44), isoQuad(-span * 0.42, -span * 0.02, span * 0.8, span * 0.43));
  for (let i = 0; i < 4; i++) {
    const row = span * (0.03 + i * 0.1);
    const col = -span * 0.36;
    line(c, i % 2 ? p.wood : p.sand, 2.9, [projectIso(col, row), projectIso(col + span * 0.68, row)]);
    for (let j = 0; j < 6; j++) {
      const [x, y] = projectIso(col + j * span * 0.13, row);
      line(c, p.olive, 1.2, [
        [x, y],
        [x + 1, y - 5.5],
      ]);
      ellipse(c, i % 2 ? p.wheat : p.leaf, x + 1.2, y - 5, 1.55, 1.75);
    }
  }
}

function paintYard(c: Pen, spec: PlotSpec) {
  const { job, span, main } = spec;
  const [x, y] = projectIso(-span * 0.08, span * 0.37);
  const front = main.row + main.depth;
  const middle = main.col + main.width / 2;
  switch (job) {
    case 'home':
      bin(c, x - 13, y - 6, 6, 7);
      crate(c, x - 4, y - 2, 9, 6);
      break;
    case 'cargo':
      crate(c, x - 8, y - 3, 17, 12);
      crate(c, x - 7, y - 14, 14, 9);
      crate(c, x + 6, y + 2, 15, 8);
      break;
    case 'bins':
      bin(c, x - 5, y - 3);
      if (spec.tier >= 1) bin(c, x + 12, y + 2, 8, 15);
      break;
    case 'crops':
      paintCrops(c, span);
      bin(c, x - 14, y - 2, 6, 7);
      break;
    case 'timber':
      for (const [dx, dy] of [
        [-8, -5],
        [0, -2],
        [-5, -10],
      ] as const) {
        line(c, p.walnut, 5.4, [
          [x + dx - 11, y + dy - 5],
          [x + dx + 8, y + dy + 4],
        ]);
        line(c, p.adobe, 1.2, [
          [x + dx - 10, y + dy - 6],
          [x + dx + 8, y + dy + 2],
        ]);
        ellipse(c, p.stone, x + dx + 8, y + dy + 4, 2.7, 2.6);
      }
      break;
    case 'stone':
      for (const [dx, dy] of [
        [-11, -7],
        [7, -4],
        [-1, 2],
      ] as const) {
        polygon(c, p.shadow, [
          [x + dx - 8, y + dy],
          [x + dx, y + dy - 9],
          [x + dx + 7, y + dy - 5],
          [x + dx + 5, y + dy + 4],
        ]);
        polygon(c, p.stone, [
          [x + dx - 8, y + dy],
          [x + dx, y + dy - 9],
          [x + dx + 2, y + dy - 3],
        ]);
      }
      break;
    case 'ore':
      for (const step of [-0.12, 0.12]) {
        line(c, p.walnut, 1.8, [projectIso(middle + step, front), projectIso(middle + step, span * 0.49)]);
      }
      for (let row = front + 0.15; row < span * 0.5; row += 0.14) {
        line(c, p.wood, 1.7, [projectIso(middle - 0.19, row), projectIso(middle + 0.19, row)]);
      }
      crate(c, x + 10, y - 2, 12, 8);
      break;
    case 'paddock':
    case 'stalls':
      timberFence(c, [span * 0.45, 0], [span * 0.45, span * 0.45]);
      timberFence(c, [span * 0.45, span * 0.45], [-span * 0.2, span * 0.45]);
      if (job === 'stalls') awning(c, main.col + 0.05, front, main.width - 0.08, 0.27, 17, p.wood);
      ellipse(c, p.wheat, x + 12, y - 2, 9, 4);
      break;
    case 'spears':
      hangBanner(c, middle + main.width * 0.25, front, main.top - 3, p.rust, 21);
      line(c, p.walnut, 3, [
        [x - 6, y - 5],
        [x + 14, y + 3],
      ]);
      for (let i = 0; i < 3; i++) {
        const sx = x + i * 6;
        line(c, p.wood, 1.45, [
          [sx, y + i * 2],
          [sx + 2, y + i * 2 - 16],
        ]);
        polygon(c, p.cream, [
          [sx + 2, y + i * 2 - 21],
          [sx - 0.5, y + i * 2 - 15],
          [sx + 4, y + i * 2 - 15],
        ]);
      }
      break;
    case 'targets':
      for (const col of [-0.21, 0.03, 0.27]) {
        const [tx, ty] = projectIso(span * col, span * 0.34);
        line(c, p.walnut, 3, [
          [tx, ty],
          [tx, ty - 15],
        ]);
        ellipse(c, p.walnut, tx, ty - 14, 6.5, 7.5);
        ellipse(c, p.wheat, tx, ty - 14, 5.2, 6.5);
        ellipse(c, p.rust, tx, ty - 14, 2.8, 3.6);
        ellipse(c, p.cream, tx, ty - 14, 1.1, 1.5);
      }
      break;
    case 'engine':
      ellipse(c, p.walnut, x, y - 8, 8, 8);
      ellipse(c, p.sand, x, y - 8, 5.5, 5.5);
      line(c, p.wood, 4, [
        [x - 13, y - 1],
        [x + 6, y - 20],
        [x + 16, y],
      ]);
      line(c, p.walnut, 3, [
        [x - 11, y - 15],
        [x + 19, y - 23],
      ]);
      break;
    case 'forge':
      arch(c, x + 2, y - 1, 17, 14, p.night);
      ellipse(c, p.clay, x + 2, y - 6, 5.1, 4.3);
      ellipse(c, p.sun, x + 3, y - 5, 2.5, 2.1);
      crate(c, x - 13, y + 1, 10, 7);
      break;
    case 'herbs':
      awning(c, main.col + 0.04, front, main.width - 0.08, 0.27, 15, p.tile);
      for (const dx of [-8, 5]) {
        ellipse(c, p.clay, x + dx, y, 4, 4);
        line(c, p.olive, 2, [
          [x + dx, y - 2],
          [x + dx - 2, y - 8],
          [x + dx + 2, y - 11],
        ]);
      }
      break;
    case 'market':
      awning(c, -span * 0.41, span * 0.04, span * 0.83, span * 0.38, 20, p.clay);
      bin(c, x - 12, y + 3, 6, 7);
      crate(c, x + 12, y + 3, 10, 7);
      break;
    case 'embassy':
    case 'hall':
      hangBanner(c, middle + main.width * 0.29, front, main.top - 3, job === 'hall' ? p.lapis : p.tile);
      bin(c, x, y, 5, 9);
      break;
    case 'screen':
      awning(c, main.col + 0.04, front, main.width - 0.08, 0.29, 14, p.violet);
      for (let i = 0; i < 6; i++) {
        const col = main.col + 0.07 + (i * (main.width - 0.12)) / 6;
        line(c, p.wood, 1.3, [projectIso(col, front + 0.27, 7), projectIso(col, front + 0.27, 14)]);
      }
      break;
    case 'lookout':
      line(c, p.walnut, 1.8, [
        projectIso(middle, main.row + main.depth / 2, main.top),
        projectIso(middle, main.row + main.depth / 2, main.top + 17),
      ]);
      {
        const [fx, fy] = projectIso(middle, main.row + main.depth / 2, main.top + 17);
        polygon(c, p.rust, [
          [fx, fy],
          [fx + 15, fy + 4],
          [fx, fy + 9],
        ]);
      }
      break;
    case 'redoubt':
      prism(c, [span * 0.08, span * 0.29, span * 0.34, span * 0.15], 0, 9, 'limestone', true);
      hangBanner(c, middle + main.width * 0.27, front, main.top - 3, p.rust);
      break;
  }
}

export function paintPlotBase(c: Pen, spec: PlotSpec) {
  const { span, main, tier } = spec;
  if (tier >= 3) prism(c, [-span / 2, -span / 2, span, span], 0, 4, 'limestone', false);
  const yard = isoQuad(-span * 0.45, -span * 0.45, span * 0.9, span * 0.9, main.base);
  polygon(c, mix(p.stone, p.adobe, 0.45), yard);
  line(c, mix(p.stone, p.umber, 0.32), 1.2, [yard[3], yard[2], yard[1]]);
}

export function paintPlotShell(c: Pen, spec: PlotSpec) {
  const { main, annex, tier, job, civic } = spec;
  paintBlock(c, main);
  if (annex) paintBlock(c, annex);
  const mouth = chimneyMouth(spec);
  if (mouth) {
    const shaft = roofChimney(main);
    paintBlock(c, shaft);
    const cap = isoQuad(shaft.col - 0.035, shaft.row - 0.035, 0.24, 0.24, shaft.top + 2);
    polygon(c, p.stone, cap);
    ellipse(c, p.ink, mouth[0], mouth[1], 3, 1.3);
  }
  if (tier === 1 && !['home', 'herbs', 'market', 'screen', 'stalls'].includes(job)) {
    awning(c, main.col + 0.04, main.row + main.depth, main.width - 0.07, 0.26, 15, civic ? p.tile : p.wheat);
  }
  if (job === 'home' && tier >= 1) {
    awning(c, main.col + 0.08, main.row + main.depth, Math.min(main.width - 0.1, 0.75), 0.27, 15, p.clay);
  }
}

export function paintPlotYard(c: Pen, spec: PlotSpec) {
  const { span, tier } = spec;
  if (tier >= 3) {
    const front = span * 0.46;
    prism(c, [-front, front - 0.08, span * 0.23, 0.12], 4, 12, 'limestone', false);
    prism(c, [span * 0.2, front - 0.08, span * 0.25, 0.12], 4, 12, 'limestone', false);
  }
  paintYard(c, spec);
}

export function paintPlot(c: Pen, spec: PlotSpec) {
  paintPlotBase(c, spec);
  paintPlotShell(c, spec);
  paintPlotYard(c, spec);
}

export function plotOutline(c: Pen, span: number, queued: boolean) {
  const vertices = isoQuad(-span / 2, -span / 2, span, span);
  c.save();
  if (queued) c.setLineDash([5, 5]);
  line(c, queued ? p.umber : p.sun, 1.6, [...vertices, vertices[0]]);
  c.restore();
  if (queued) {
    for (const [x, y] of vertices) {
      line(c, p.walnut, 2.6, [
        [x, y + 1],
        [x, y - 8],
      ]);
      fill(c, p.cream, x - 1.7, y - 7, 3.4, 1.6);
    }
  }
}

export function paintScaffold(c: Pen, span: number, height: number, foundation: boolean) {
  const low = -span / 2;
  const high = span / 2;
  if (foundation) prism(c, [low, low, span, span], 0, 5, 'limestone', true);
  const posts: readonly IsoPoint[] = [
    [low, high],
    [0, high],
    [high, high],
    [high, 0],
    [high, low],
  ];
  for (const pos of posts) {
    line(c, p.walnut, 3.4, [projectIso(...pos), projectIso(...pos, height + 4)]);
    line(c, p.sand, 1.1, [projectIso(pos[0] - 0.02, pos[1]), projectIso(pos[0] - 0.02, pos[1], height + 4)]);
  }
  posts.slice(1).forEach((b, i) => {
    const a = posts[i];
    if (!a) return;
    line(c, p.adobe, 2.1, [projectIso(...a, 4), projectIso(...b, height)]);
    for (const z of [4, height]) {
      line(c, p.walnut, 3.5, [projectIso(...a, z), projectIso(...b, z)]);
      line(c, p.sand, 1.1, [projectIso(...a, z + 0.8), projectIso(...b, z + 0.8)]);
    }
  });
  c.fillStyle = hex(p.cream);
  for (const point of posts) {
    const [x, y] = projectIso(...point, height);
    c.fillRect(x - 2.2, y - 1.4, 4.4, 1.4);
  }
}
