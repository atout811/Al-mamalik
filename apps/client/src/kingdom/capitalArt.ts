import { createRng, type BuildingId } from '@mamalik/shared';
import { brush, ellipse, fill, grain, hex, mix, pigment as p } from '../ui/sceneArt.ts';
import { BUILDING_COLOURS, plotLook, type Placed } from './layout.ts';

type Pen = CanvasRenderingContext2D;
type Point = readonly [number, number];

export const CELL = 48;
export const EDGE = 120;
export const TOWN = 1200;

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

const STREETS: Point[][] = [
  [
    [600, 43],
    [605, 162],
    [591, 278],
    [588, 400],
    [578, 493],
    [606, 670],
    [590, 773],
    [598, 939],
    [598, 1150],
  ],
  [
    [84, 440],
    [242, 421],
    [376, 426],
    [525, 405],
    [656, 414],
    [795, 422],
    [942, 418],
    [1138, 438],
  ],
  [
    [102, 705],
    [255, 716],
    [395, 707],
    [517, 682],
    [622, 699],
    [775, 707],
    [947, 706],
    [1101, 746],
  ],
  [
    [288, 170],
    [283, 386],
    [305, 527],
    [295, 775],
    [301, 933],
    [279, 1030],
  ],
  [
    [872, 151],
    [884, 370],
    [866, 537],
    [880, 799],
    [871, 927],
    [888, 1064],
  ],
  [
    [170, 260],
    [345, 288],
    [514, 267],
    [675, 278],
    [824, 280],
    [1009, 281],
  ],
];

export function capitalGround(c: Pen) {
  const rng = createRng('capital-ground-atlas');
  const gradient = c.createLinearGradient(0, 0, TOWN, TOWN);
  gradient.addColorStop(0, hex(p.parchment));
  gradient.addColorStop(0.36, hex(p.sand));
  gradient.addColorStop(1, hex(p.shadow));
  c.fillStyle = gradient;
  c.fillRect(0, 0, TOWN, TOWN);
  for (let i = 0; i < 180; i++) {
    brush(
      c,
      [p.cream, p.leaf, p.adobe, p.wood][i % 4] ?? p.stone,
      rng.next() * TOWN,
      rng.next() * TOWN,
      30 + rng.next() * 120,
      0.14,
    );
  }
  // Date groves and a painted irrigation channel beyond the city.
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const river: Point[] = [
    [-24, 846],
    [32, 920],
    [62, 1057],
    [134, 1125],
    [291, 1163],
    [463, 1202],
  ];
  line(c, p.adobe, 111, river);
  line(c, p.walnut, 88, river);
  line(c, p.deepWater, 77, river);
  line(c, p.water, 59, river);
  line(c, mix(p.water, p.foam, 0.32), 33, river);
  for (let i = 0; i < 54; i++) {
    const y = 75 + i * 21 + rng.next() * 20;
    const edgeX = i % 2 ? 30 + rng.next() * 72 : 1097 + rng.next() * 78;
    if (i % 2 && y > 905) continue;
    palm(c, edgeX, y, 0.65 + rng.next() * 0.95);
  }
  for (let i = 0; i < 19; i++) {
    const y = 170 + rng.next() * 900;
    const x = 155 + rng.next() * 900;
    brush(c, p.olive, x, y, 28 + rng.next() * 27, 0.25);
  }
  for (const road of STREETS) {
    line(c, mix(p.sand, p.shadow, 0.28), 27, road);
    line(c, mix(p.sand, p.cream, 0.43), 18, road);
    line(c, mix(p.sand, p.cream, 0.63), 7, road);
  }
  // Inlaid paving and a sun-warmed courtyard around the citadel.
  for (let i = 0; i < 3; i++) {
    const r = 96 + i * 15;
    c.beginPath();
    c.ellipse(600, 604, r, r * 0.82, 0, 0, Math.PI * 2);
    c.lineWidth = i === 0 ? 6 : 1.3;
    c.strokeStyle = hex(i === 0 ? p.adobe : p.cream);
    c.stroke();
  }
  for (let i = 0; i < 650; i++) {
    const x = rng.next() * TOWN;
    const y = rng.next() * TOWN;
    if (i % 14 === 0) {
      line(c, p.olive, 1.3, [
        [x - 3, y - 4],
        [x, y],
        [x + 3, y - 7],
      ]);
    } else {
      const r = 0.6 + rng.next() * 3;
      ellipse(c, i % 2 ? p.sand : p.stone, x, y, r * 1.8, r);
    }
  }
  grain(c, 'capital-silt', TOWN, TOWN, 10600);
  const vignette = c.createRadialGradient(575, 531, 310, 600, 600, 855);
  vignette.addColorStop(0, hex(p.night) + '00');
  vignette.addColorStop(1, hex(p.night) + 'c5');
  c.fillStyle = vignette;
  c.fillRect(0, 0, TOWN, TOWN);
}

function arch(c: Pen, x: number, y: number, w: number, h: number, colour: number) {
  c.beginPath();
  c.moveTo(x - w / 2, y);
  c.lineTo(x - w / 2, y - h * 0.61);
  c.quadraticCurveTo(x - w / 2, y - h * 0.8, x, y - h);
  c.quadraticCurveTo(x + w / 2, y - h * 0.8, x + w / 2, y - h * 0.61);
  c.lineTo(x + w / 2, y);
  c.closePath();
  c.fillStyle = hex(colour);
  c.fill();
}

function dome(c: Pen, x: number, y: number, w: number, h: number, colour: number) {
  c.beginPath();
  c.moveTo(x - w / 2, y);
  c.bezierCurveTo(x - w * 0.52, y - h * 0.47, x - 4, y - h * 0.78, x, y - h);
  c.bezierCurveTo(x + 4, y - h * 0.78, x + w * 0.52, y - h * 0.47, x + w / 2, y);
  c.closePath();
  const glaze = c.createLinearGradient(x - w / 2, y - h, x + w / 2, y);
  glaze.addColorStop(0, hex(mix(colour, p.cream, 0.48)));
  glaze.addColorStop(0.4, hex(colour));
  glaze.addColorStop(1, hex(mix(colour, p.ink, 0.38)));
  c.fillStyle = glaze;
  c.fill();
  c.lineWidth = 1.2;
  c.strokeStyle = hex(p.umber);
  c.stroke();
  for (let i = -2; i <= 2; i++) {
    c.beginPath();
    c.moveTo(x, y - h + 3);
    c.quadraticCurveTo(x + (i * w) / 5, y - h * 0.47, x + (i * w) / 5, y - 1);
    c.strokeStyle = hex(mix(colour, p.cream, 0.27));
    c.lineWidth = 0.55;
    c.stroke();
  }
  line(c, p.gold, 1.6, [
    [x, y - h],
    [x, y - h - 7],
  ]);
  ellipse(c, p.sun, x, y - h - 6, 2, 2);
}

function banner(c: Pen, x: number, y: number, colour: number) {
  line(c, p.umber, 1.4, [
    [x, y + 15],
    [x, y - 8],
  ]);
  polygon(
    c,
    colour,
    [
      [x, y - 7],
      [x + 15, y - 6],
      [x + 11, y],
      [x + 16, y + 4],
      [x, y + 5],
    ],
    0.7,
  );
  polygon(c, p.sun, [
    [x + 6, y - 5],
    [x + 9, y - 1],
    [x + 6, y + 2],
    [x + 3, y - 1],
  ]);
}

function masonry(c: Pen, x: number, y: number, w: number, h: number, stone: number) {
  const mortar = mix(stone, p.umber, 0.31);
  for (let row = 4; row < h; row += 4.8) {
    line(c, mortar, 0.55, [
      [x, y + row],
      [x + w, y + row],
    ]);
    for (let dx = row % 2 > 1 ? 8 : 4; dx < w; dx += 10) {
      line(c, mortar, 0.6, [
        [x + dx, y + row - 4.5],
        [x + dx, y + row],
      ]);
    }
  }
}

function room(c: Pen, x: number, y: number, w: number, h: number, roof: number, pitch = false) {
  const back = y - h;
  polygon(c, p.shadow, [
    [x - 2, y],
    [x + w + 17, y + 6],
    [x + w + 15, back + 3],
    [x + 7, back - 8],
  ]);
  polygon(
    c,
    p.stone,
    [
      [x, back],
      [x + w, back],
      [x + w, y],
      [x, y],
    ],
    1,
  );
  polygon(
    c,
    p.adobe,
    [
      [x + w, back],
      [x + w + 8, back - 9],
      [x + w + 8, y - 7],
      [x + w, y],
    ],
    1,
  );
  masonry(c, x + 1, back + 1, w - 2, h - 1, p.stone);
  arch(c, x + w / 2, y, Math.min(w * 0.39, 19), Math.min(h * 0.83, 20), p.umber);
  if (w > 27) {
    arch(c, x + w * 0.17, back + h * 0.68, 4, 6, p.shadow);
    arch(c, x + w * 0.83, back + h * 0.68, 4, 6, p.shadow);
  }
  const cap = back - (pitch ? 16 : 9);
  polygon(
    c,
    roof,
    [
      [x - 3, back],
      [x + w + 2, back],
      [x + w + 11, cap],
      [x + 7, cap],
    ],
    1.3,
  );
  for (let i = 3; i < w; i += 4.5) {
    line(c, mix(roof, p.cream, 0.25), 0.8, [
      [x + i, back - 1],
      [x + i + 8, cap + 1],
    ]);
  }
  line(c, p.cream, 1.1, [
    [x - 2, back],
    [x + w + 1, back],
  ]);
}

function turret(c: Pen, x: number, y: number, size: number, roof?: number) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  room(c, -11, 0, 22, 27, p.sand);
  for (let i = -10; i < 11; i += 8) {
    fill(c, p.umber, i, -31, 5, 5);
    fill(c, p.stone, i, -32, 4, 4);
  }
  if (roof !== undefined) dome(c, 3, -34, 23, 15, roof);
  c.restore();
}

function field(c: Pen, x: number, y: number, width: number, height: number, colour: number) {
  polygon(
    c,
    p.wood,
    [
      [x - 2, y + 2],
      [x + width + 2, y + 2],
      [x + width + 12, y - height - 2],
      [x + 8, y - height - 2],
    ],
    1,
  );
  polygon(c, colour, [
    [x, y],
    [x + width, y],
    [x + width + 10, y - height],
    [x + 10, y - height],
  ]);
  for (let k = 4; k < height; k += 4) {
    const dx = (k * 10) / height;
    line(c, mix(colour, p.olive, 0.6), 1.4, [
      [x + dx, y - k],
      [x + dx + width, y - k],
    ]);
    for (let col = 3; col < width; col += 4) ellipse(c, p.sun, x + dx + col, y - k - 0.7, 1.1, 0.55);
  }
}

function stall(c: Pen, x: number, y: number, colour: number) {
  for (const dx of [0, 22])
    line(c, p.umber, 2.1, [
      [x + dx, y],
      [x + dx, y - 15],
    ]);
  polygon(
    c,
    colour,
    [
      [x - 2, y - 12],
      [x + 25, y - 12],
      [x + 29, y - 21],
      [x + 4, y - 21],
    ],
    0.8,
  );
  for (let i = 0; i < 4; i++) {
    line(c, p.cream, 2, [
      [x + i * 6, y - 12],
      [x + i * 6 + 6, y - 21],
    ]);
    ellipse(c, p.wheat, x + 3 + i * 5, y - 5, 2.2, 1.6);
  }
}

function stone(c: Pen, x: number, y: number, w: number, colour: number = p.ash) {
  polygon(
    c,
    colour,
    [
      [x - w, y],
      [x - w / 2, y - w * 0.8],
      [x + w / 2, y - w],
      [x + w, y - w * 0.2],
      [x + w * 0.4, y + 1],
    ],
    0.65,
  );
  polygon(c, mix(colour, p.cream, 0.46), [
    [x - w, y],
    [x - w / 2, y - w * 0.8],
    [x + w / 2, y - w],
    [x, y - 2],
  ]);
}

export function drawPlot(c: Pen, plot: Placed) {
  const type = plot.type as BuildingId;
  const roof = BUILDING_COLOURS[type];
  const { tier, scale } = plotLook(plot.level);
  const side = plot.size * CELL;
  const anchor = Math.min(side / 115, 1.88) * scale;
  const x = EDGE + (plot.col + plot.size / 2) * CELL;
  const y = EDGE + (plot.row + plot.size / 2) * CELL;
  c.save();
  c.translate(x, y + 13);
  c.scale(anchor, anchor);
  c.lineJoin = 'round';
  c.globalAlpha = 0.29;
  ellipse(c, p.umber, 7, 9, 52, 22);
  c.globalAlpha = 1;
  ellipse(c, mix(p.sand, p.cream, 0.24), 0, 3, 49, 21);
  switch (type) {
    case 'castle':
      room(c, -41, 17, 81, 28, p.wheat);
      turret(c, -34, -12, 0.85, roof);
      turret(c, 32, -14, 0.85, roof);
      room(c, -25, -3, 49, 25, p.gold);
      dome(c, 4, -31, 55, 34 + 4 * tier, roof);
      turret(c, -39, 18, 0.87 + tier * 0.08, tier > 1 ? roof : undefined);
      turret(c, 39, 18, 0.87 + tier * 0.08, tier > 1 ? roof : undefined);
      banner(c, 32, -35, p.clay);
      break;
    case 'houses':
      room(c, -40, 2, 33, 18, roof, true);
      room(c, 1, -4, 33, 23, roof, true);
      room(c, -10, 20, 31, 15, mix(roof, p.sand, 0.37), true);
      fill(c, p.umber, 20, -42, 6, 11);
      fill(c, p.cream, 19, -43, 8, 2);
      if (tier > 1) room(c, 27, 16, 18, 13, roof);
      break;
    case 'farm':
      field(c, -44, 13, 45, 31, roof);
      field(c, -3, 24, 40, 30, p.leaf);
      room(c, 12, -11, 24, 14, p.clay, true);
      if (tier > 1) field(c, -39, -22, 37, 12, p.wheat);
      break;
    case 'woodcutter':
      palm(c, -26, 5, 1.1);
      palm(c, 29, 0, 1.2);
      room(c, -16, 10, 31, 20, roof, true);
      for (let i = 0; i < 4; i++) {
        line(c, p.walnut, 4, [
          [13 + i * 4, 13 + i * 2],
          [38 + i * 3, 12 + i * 2],
        ]);
        ellipse(c, p.stone, 13 + i * 4, 13 + i * 2, 2, 2);
      }
      break;
    case 'quarry':
      for (let i = 0; i < 7 + tier; i++) stone(c, -35 + i * 9, 14 - (i % 3) * 15, 8 + (i % 4) * 2);
      line(c, p.walnut, 3, [
        [-14, 10],
        [-8, -29],
        [23, -22],
        [20, -8],
      ]);
      break;
    case 'mine':
      for (let i = 0; i < 5; i++) stone(c, -26 + i * 13, -4 + (i % 2) * 5, 13, roof);
      arch(c, 0, 7, 31, 34, p.wood);
      arch(c, 0, 7, 24, 28, p.night);
      for (const dx of [-6, 6])
        line(c, p.umber, 2.3, [
          [dx * 0.7, -4],
          [dx, 26],
        ]);
      for (let i = 0; i < 4; i++)
        line(c, p.adobe, 2, [
          [-9, 5 + i * 6],
          [9, 5 + i * 6],
        ]);
      break;
    case 'market':
      stall(c, -41, -3, p.clay);
      stall(c, 7, -3, p.tile);
      stall(c, -17, 17, roof);
      if (tier > 1) stall(c, 23, 16, p.olive);
      break;
    case 'granary':
      for (let i = 0; i < 2 + (tier > 1 ? 1 : 0); i++) {
        const bx = -32 + 25 * i;
        room(c, bx, 12 - i * 3, 20, 22, p.sand);
        dome(c, bx + 13, -14 - i * 3, 24, 16, roof);
      }
      break;
    case 'storehouse':
      room(c, -37, 12, 65, 25, roof, true);
      for (let i = 0; i < 4 + tier; i++) {
        const bx = -25 + i * 9;
        ellipse(c, p.umber, bx, 19, 4, 5);
        ellipse(c, p.stone, bx, 16, 3, 2);
      }
      break;
    case 'stud_farm':
    case 'stable':
      field(c, -42, 19, 75, 23, p.sand);
      room(c, -33, -4, 55, type === 'stable' ? 25 : 15, roof, true);
      for (const bx of [-23, 15]) {
        ellipse(c, type === 'stable' ? p.umber : p.cream, bx, 8, 9, 3);
        line(c, p.umber, 2, [
          [bx - 6, 13],
          [bx - 6, 9],
          [bx + 5, 8],
          [bx + 8, 2],
          [bx + 10, 4],
        ]);
      }
      break;
    case 'archery_range':
      room(c, -34, -1, 55, 18, roof, true);
      for (const bx of [-25, 0, 25]) {
        line(c, p.umber, 2, [
          [bx, 15],
          [bx, 2],
        ]);
        ellipse(c, p.cream, bx, 7, 7, 7);
        ellipse(c, p.rust, bx, 7, 4, 4);
        ellipse(c, p.sun, bx, 7, 2, 2);
      }
      break;
    case 'barracks':
      room(c, -37, 17, 69, 28, roof);
      turret(c, -32, 14, 0.57);
      turret(c, 37, 10, 0.57);
      banner(c, 14, -32, roof);
      break;
    case 'siege_workshop':
    case 'blacksmith':
      room(c, -37, 6, 61, 24, roof, true);
      if (type === 'siege_workshop') {
        line(c, p.walnut, 4, [
          [-17, 15],
          [-2, -6],
          [13, 17],
          [33, 17],
        ]);
        line(c, p.wood, 3, [
          [-12, 10],
          [19, -5],
        ]);
        for (const bx of [-12, 23]) ellipse(c, p.umber, bx, 19, 7, 7);
      } else {
        ellipse(c, p.clay, 20, 12, 9, 6);
        ellipse(c, p.sun, 19, 10, 4, 3);
        fill(c, p.ash, 15, -42, 8, 15);
      }
      break;
    case 'watchtower':
      turret(c, 0, 16, 1.44, tier > 1 ? p.tile : undefined);
      banner(c, 13, -39, p.clay);
      break;
    case 'fort':
      room(c, -34, 14, 64, 25, roof);
      turret(c, -31, 14, 0.9);
      turret(c, 34, 14, 0.9);
      break;
    case 'spy_den':
      room(c, -32, 9, 59, 18, roof, true);
      palm(c, 24, 7, 0.89);
      break;
    case 'healer':
    case 'embassy':
    case 'hero_hall':
      room(c, -34, 12, 63, 23, p.wheat);
      dome(c, 0, -18, type === 'hero_hall' ? 50 : 37, 26, roof);
      if (type === 'embassy') banner(c, -29, -21, roof);
      if (type === 'healer') {
        dome(c, -29, -17, 13, 10, roof);
        dome(c, 31, -17, 13, 10, roof);
      }
      break;
  }
  if (tier >= 2) {
    const trim = tier === 3 ? p.sun : p.tile;
    line(c, p.walnut, 2, [
      [-34, 25],
      [32, 25],
      [42, 19],
    ]);
    for (let i = -31; i <= 32; i += 7) fill(c, trim, i, 23, 5, 2);
    banner(c, -40, 4, tier === 3 ? p.clay : roof);
    if (tier === 3) banner(c, 38, 4, roof);
  }
  c.restore();
}

export function scaffold(c: Pen, x: number, y: number, width: number) {
  const lip = width * 0.36;
  const height = width * 0.31;
  for (const d of [-lip, 0, lip]) {
    line(c, p.walnut, 5, [
      [x + d, y + 14],
      [x + d, y - height],
    ]);
    line(c, p.stone, 1.45, [
      [x + d - 1, y + 13],
      [x + d - 1, y - height],
    ]);
  }
  for (const dy of [0, -height * 0.75]) {
    line(c, p.walnut, 5, [
      [x - lip - 4, y + dy],
      [x + lip + 5, y + dy],
    ]);
    line(c, p.sand, 2, [
      [x - lip - 4, y + dy - 1],
      [x + lip + 5, y + dy - 1],
    ]);
  }
  line(c, p.adobe, 2.5, [
    [x - lip, y + 10],
    [x, y - height],
    [x + lip, y + 10],
  ]);
}
