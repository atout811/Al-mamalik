import { UNIT_IDS, UNITS, type Side, type UnitId } from '@mamalik/shared';
import type Phaser from 'phaser';
import { type Marker } from '../replay/isoReplay.ts';
import { ellipse, mix, paintTexture, pigment as p } from '../ui/sceneArt.ts';
import { line, polygon } from './capitalArt.ts';
import { isoQuad, projectIso } from './capitalIso.ts';

type Pen = CanvasRenderingContext2D;
export const SQUAD_ART = 'replay-squads';
export const EFFECT_ART = 'replay-effects';
export const ATTACK = 0xa8321f;
export const DEFEND = 0x2b4c9b;
const SQUAD_W = 56;
const SQUAD_H = 44;
const EFFECT_W = 96;
const EFFECT_H = 84;
export const SQUAD_FOOT = 35 / SQUAD_H;
export const EFFECT_FOOT = 55 / EFFECT_H;
export const squadFrame = (side: Side, unit: UnitId, near: boolean) => `${side}-${unit}-${near}`;

function soldier(c: Pen, unit: UnitId, cloth: number, near: boolean, x: number, y: number) {
  c.save();
  c.translate(x, y);
  c.globalAlpha = 0.4;
  ellipse(c, p.shadow, 3, 1, 8, 3);
  c.globalAlpha = 1;
  const mounted = unit === 'knight';
  if (mounted) {
    line(c, p.ink, 2.2, [
      [-8, -9],
      [-9, -1],
      [-5, 0],
    ]);
    line(c, p.night, 2.4, [
      [5, -9],
      [7, -3],
      [4, 1],
    ]);
    ellipse(c, p.walnut, -1, -9, 10, 5.5);
    polygon(
      c,
      p.wood,
      [
        [1, -11],
        [8, -20],
        [11, -19],
        [12, -13],
        [8, -12],
        [5, -6],
      ],
      0.6,
    );
    c.translate(0, -9);
  }
  line(c, p.ink, 2.4, [
    [-3, 0],
    [-3, -6],
    [3, -6],
    [4, 0],
  ]);
  polygon(
    c,
    cloth,
    [
      [-6, -5],
      [-4, -15],
      [2, -17],
      [6, -12],
      [5, -5],
    ],
    0.85,
  );
  line(c, mix(cloth, p.cream, 0.44), 1.4, [
    [-4, -13],
    [1, -15],
    [4, -12],
  ]);
  ellipse(c, near ? p.stone : p.shadow, 1.5, -18, 3.5, 4);
  ellipse(c, p.cream, 1, -21, 4.4, 2.35);
  if (near) ellipse(c, p.ink, 4, -18, 0.8, 0.85);
  if (unit === 'archer') {
    line(c, p.cream, 1, [
      [7, -21],
      [7, -7],
    ]);
    line(c, p.walnut, 1.7, [
      [7, -21],
      [11, -17],
      [11, -11],
      [7, -7],
    ]);
  } else {
    ellipse(c, p.ink, -4, -9, 4, 5.2);
    ellipse(c, near ? mix(cloth, p.gold, 0.27) : p.wood, -4.5, -9.5, 3.25, 4.35);
    const reach = unit === 'spearman' || mounted ? 27 : 17;
    line(c, p.umber, 2, [
      [6, -4],
      [9, -reach],
    ]);
    polygon(c, p.cream, [
      [8, -reach - 3],
      [7, -reach + 4],
      [10, -reach + 3],
    ]);
  }
  c.restore();
}

function engine(c: Pen, unit: UnitId, cloth: number, near: boolean) {
  c.save();
  c.globalAlpha = 0.33;
  ellipse(c, p.shadow, 4, 1, 22, 6);
  c.globalAlpha = 1;
  if (near) c.transform(1, 0.32, 0, 1, 0, 0);
  polygon(c, p.walnut, isoQuad(-0.27, -0.28, 0.62, 0.46, 5), 0.6);
  polygon(c, p.wood, isoQuad(-0.27, -0.28, 0.62, 0.46, 9), 0.6);
  for (const x of [-12, 10]) {
    ellipse(c, p.ink, x, -1, 4.5, 5.2);
    ellipse(c, p.adobe, x, -1, 2.1, 2.6);
  }
  if (unit === 'ladders') {
    line(c, p.walnut, 2.6, [
      [-14, -7],
      [17, -24],
    ]);
    line(c, p.wood, 2.6, [
      [-14, -2],
      [17, -19],
    ]);
    for (let i = -10; i < 17; i += 5)
      line(c, p.sand, 1.4, [
        [i, -15 - i * 0.55],
        [i, -10 - i * 0.55],
      ]);
  } else if (unit === 'ram') {
    polygon(
      c,
      cloth,
      [
        [-17, -10],
        [-13, -20],
        [8, -24],
        [18, -17],
        [14, -10],
      ],
      0.6,
    );
    line(c, p.walnut, 5, [
      [-12, -8],
      [20, -11],
    ]);
    ellipse(c, p.ash, 20, -11, 3, 2.5);
  } else {
    polygon(
      c,
      p.walnut,
      [
        [-12, -8],
        [-2, -19],
        [8, -8],
      ],
      0.7,
    );
    line(c, p.wood, 4, [
      [-14, -11],
      [15, -27],
    ]);
    ellipse(c, p.ash, 14, -26, 4.25, 2.3);
  }
  c.restore();
}

export function paintSquadAtlas(scene: Phaser.Scene) {
  const frames = (['attacker', 'defender'] as const).flatMap((side) =>
    UNIT_IDS.flatMap((unit) => [true, false].map((near) => ({ side, unit, near }))),
  );
  const atlas = paintTexture(scene, SQUAD_ART, SQUAD_W * 8, SQUAD_H * 4, (c) => {
    frames.forEach(({ side, unit, near }, i) => {
      c.save();
      c.translate((i % 8) * SQUAD_W + SQUAD_W / 2, Math.floor(i / 8) * SQUAD_H + 35);
      const cloth = side === 'attacker' ? ATTACK : DEFEND;
      if (UNITS[unit].class === 'siege') engine(c, unit, cloth, near);
      else {
        soldier(c, unit, mix(cloth, p.ink, 0.23), near, 9, -5);
        soldier(c, unit, cloth, near, -8, 1);
        soldier(c, unit, cloth, near, 7, 4);
      }
      line(c, p.ink, 1.6, [
        [-15, 2],
        [-15, -30],
      ]);
      polygon(
        c,
        cloth,
        [
          [-15, -29],
          [-3, -27],
          [-7, -22],
          [-15, -23],
        ],
        0.75,
      );
      line(c, p.cream, 1.25, [
        [-14, -28],
        [-6, -27],
      ]);
      c.restore();
    });
  });
  frames.forEach(({ side, unit, near }, i) => {
    atlas.add(
      squadFrame(side, unit, near),
      0,
      (i % 8) * SQUAD_W,
      Math.floor(i / 8) * SQUAD_H,
      SQUAD_W,
      SQUAD_H,
    );
  });
}

const markers: readonly Marker[] = [
  'melee',
  'wall_hit',
  'breach',
  'gate_open',
  'oil',
  'spikes',
  'squad_lost',
  'retreat',
];

function marker(c: Pen, kind: Marker) {
  const bright = kind === 'oil' || kind === 'wall_hit' ? p.sun : p.cream;
  const dark = kind === 'spikes' ? p.plum : kind === 'squad_lost' || kind === 'breach' ? p.rust : p.ink;
  if (kind === 'squad_lost') {
    ellipse(c, dark, 0, -12, 12, 9);
    line(c, p.cream, 3, [
      [-5, -17],
      [5, -7],
    ]);
    line(c, p.cream, 3, [
      [5, -17],
      [-5, -7],
    ]);
  } else if (kind === 'retreat') {
    for (const x of [-5, 5]) {
      const chevron = [
        [x - 5, -21],
        [x + 1, -15],
        [x - 5, -9],
      ] as const;
      line(c, dark, 6, chevron);
      line(c, bright, 3, chevron);
    }
  } else {
    const ring = isoQuad(-0.43, -0.43, 0.86, 0.86);
    line(c, dark, 5, [...ring, ring[0]]);
    line(c, bright, 2.4, [...ring, ring[0]]);
    if (kind === 'gate_open') {
      for (const sign of [-1, 1]) {
        const chevron = [
          [sign * 4, -19],
          [sign * 12, -13],
          [sign * 4, -7],
        ] as const;
        line(c, p.ink, 4.5, chevron);
        line(c, p.sun, 2, chevron);
      }
    } else if (kind !== 'melee') {
      for (const [col, row, z] of [
        [0.07, 0.19, 27],
        [-0.23, 0.12, 17],
        [0.28, 0, 12],
        [-0.12, -0.2, 33],
      ] as const) {
        const [x, y] = projectIso(col, row, z);
        polygon(c, bright, [
          [x - 2, y + 3],
          [x, y - 4],
          [x + 3, y],
          [x + 1, y + 3],
        ]);
      }
    }
  }
}

export function paintEffectAtlas(scene: Phaser.Scene) {
  const atlas = paintTexture(scene, EFFECT_ART, EFFECT_W * 4, EFFECT_H * 2 + 10, (c) => {
    markers.forEach((kind, i) => {
      c.save();
      c.translate((i % 4) * EFFECT_W + 48, Math.floor(i / 4) * EFFECT_H + 55);
      marker(c, kind);
      c.restore();
    });
    c.translate(0, EFFECT_H * 2 + 5);
    line(c, p.umber, 3, [
      [1, 0],
      [46, 0],
    ]);
    line(c, p.cream, 1.4, [
      [1, 0],
      [46, 0],
    ]);
    polygon(c, p.cream, [
      [40, -3],
      [48, 0],
      [40, 3],
    ]);
    polygon(c, p.cream, [
      [0, -3],
      [7, -1],
      [7, 1],
      [0, 3],
    ]);
  });
  markers.forEach((kind, i) => {
    atlas.add(kind, 0, (i % 4) * EFFECT_W, Math.floor(i / 4) * EFFECT_H, EFFECT_W, EFFECT_H);
  });
  atlas.add('arrow', 0, 0, EFFECT_H * 2, 49, 10);
}
