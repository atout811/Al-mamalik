import { BUILDING_SLOTS, GRID } from '@mamalik/shared';

export type IsoPoint = readonly [number, number];

export const ISO_HALF_WIDTH = 32;
export const ISO_HALF_HEIGHT = 16;

export function projectIso(col: number, row: number, z = 0, [ox, oy]: IsoPoint = [0, 0]): IsoPoint {
  return [ox + ISO_HALF_WIDTH * (col - row), oy + ISO_HALF_HEIGHT * (col + row) - z];
}

export function unprojectGround(x: number, y: number, [ox, oy]: IsoPoint = [0, 0]): IsoPoint {
  const across = (x - ox) / ISO_HALF_WIDTH;
  const down = (y - oy) / ISO_HALF_HEIGHT;
  return [(down + across) / 2, (down - across) / 2];
}

export const CAPITAL_WIDTH = GRID * 64 + 112;
export const CAPITAL_HEIGHT = GRID * 32 + 144;
export const CAPITAL_ORIGIN: IsoPoint = [CAPITAL_WIDTH / 2, 112];

export function isoQuad(col: number, row: number, width: number, depth: number, z = 0, origin?: IsoPoint) {
  return [
    projectIso(col, row, z, origin),
    projectIso(col + width, row, z, origin),
    projectIso(col + width, row + depth, z, origin),
    projectIso(col, row + depth, z, origin),
  ] as const;
}

export function pickCapitalCell(x: number, y: number, origin: IsoPoint = CAPITAL_ORIGIN) {
  const [u, v] = unprojectGround(x, y, origin);
  const col = Math.floor(u);
  const row = Math.floor(v);
  return col >= 0 && row >= 0 && col < GRID && row < GRID ? { col, row } : null;
}

export const EDIT_ZOOM = 44 / (2 * ISO_HALF_HEIGHT);

/** A front ground vertex orders structures. A person's foot uses the same axis. */
export function capitalDepth(col: number, row: number, tie: number) {
  return 10 + (col + row) * ISO_HALF_HEIGHT + tie * 0.000001;
}

interface Pickable<T> {
  readonly value: T;
  readonly depth: number;
  readonly contains: (x: number, y: number) => boolean;
}

export function pickCapitalArt<T>(x: number, y: number, surfaces: readonly Pickable<T>[]) {
  let front: Pickable<T> | undefined;
  for (const surface of surfaces) {
    if ((!front || surface.depth > front.depth) && surface.contains(x, y)) front = surface;
  }
  return front?.value;
}

const keepSlot = BUILDING_SLOTS.castle;
if (!keepSlot) throw new Error('Missing capital keep slot');
export const KEEP_SLOT = keepSlot;
export const KEEP_CENTER = {
  col: KEEP_SLOT.col + KEEP_SLOT.size / 2,
  row: KEEP_SLOT.row + KEEP_SLOT.size / 2,
};

export const KEEP_PREVIEW_LEVELS = [1, 2, 3] as const;
export type KeepPreviewLevel = (typeof KEEP_PREVIEW_LEVELS)[number];

/** Footprints are relative to the keep slot centre. Heights are logical pixels above the courtyard. */
export interface KeepBlock {
  readonly col: number;
  readonly row: number;
  readonly width: number;
  readonly depth: number;
  readonly base: number;
  readonly top: number;
  readonly material: 'mudbrick' | 'limestone';
  readonly crown?: 'parapet' | 'merlons' | 'glazed';
  readonly entrance?: 'hall' | 'gate';
  readonly banner?: boolean;
}

export type KeepSpec = readonly [foundation: KeepBlock, ...upper: KeepBlock[]];

const KEEP_SPECS = {
  1: [
    {
      col: -1.125,
      row: -1.125,
      width: 2.25,
      depth: 2.25,
      base: 0,
      top: 30,
      material: 'mudbrick',
      crown: 'parapet',
      entrance: 'hall',
    },
  ],
  2: [
    { col: -1.3125, row: -1.3125, width: 2.625, depth: 2.625, base: 0, top: 7, material: 'limestone' },
    {
      col: -1.12,
      row: -1.12,
      width: 1.58,
      depth: 1.75,
      base: 7,
      top: 44,
      material: 'mudbrick',
      crown: 'parapet',
      entrance: 'hall',
    },
    {
      col: 0.46,
      row: -1.12,
      width: 0.8,
      depth: 1.03,
      base: 7,
      top: 67,
      material: 'limestone',
      crown: 'glazed',
      banner: true,
    },
    { col: -1.22, row: 0.93, width: 0.84, depth: 0.28, base: 7, top: 16, material: 'limestone' },
    { col: 0.31, row: 0.93, width: 0.92, depth: 0.28, base: 7, top: 16, material: 'limestone' },
  ],
  3: [
    { col: -1.40625, row: -1.40625, width: 2.8125, depth: 2.8125, base: 0, top: 7, material: 'limestone' },
    {
      col: -1.13,
      row: -1.22,
      width: 2.28,
      depth: 1.88,
      base: 7,
      top: 65,
      material: 'limestone',
      crown: 'glazed',
    },
    {
      col: -1.31,
      row: 0.57,
      width: 0.71,
      depth: 0.76,
      base: 7,
      top: 72,
      material: 'limestone',
      crown: 'merlons',
      banner: true,
    },
    {
      col: -0.6,
      row: 0.68,
      width: 1.15,
      depth: 0.58,
      base: 7,
      top: 38,
      material: 'limestone',
      crown: 'merlons',
      entrance: 'gate',
    },
    {
      col: 0.55,
      row: 0.53,
      width: 0.74,
      depth: 0.8,
      base: 7,
      top: 83,
      material: 'limestone',
      crown: 'merlons',
      banner: true,
    },
  ],
} as const satisfies Record<KeepPreviewLevel, KeepSpec>;

export function keepSpec(level: number): KeepSpec {
  if (level < 4) return KEEP_SPECS[level >= 3 ? 3 : level >= 2 ? 2 : 1];
  const scale = level >= 7 ? 1.24 : 1.1;
  const rise = level >= 7 ? 1.36 : 1.16;
  const upgrade = (block: KeepBlock): KeepBlock => ({
    ...block,
    col: block.col * scale,
    row: block.row * scale,
    width: block.width * scale,
    depth: block.depth * scale,
    base: block.base * rise,
    top: block.top * rise + (block.base ? Math.min(level, 10) - (level >= 7 ? 7 : 4) : 0),
  });
  const [base, hall, ...front] = KEEP_SPECS[3];
  const upperHall = upgrade(hall);
  const upperCourt: KeepBlock = {
    col: -0.76 * scale,
    row: -1.07 * scale,
    width: 1.22 * scale,
    depth: 0.78 * scale,
    base: upperHall.top,
    top: level >= 7 ? 130 : 101,
    material: 'limestone',
    crown: level >= 7 ? 'glazed' : 'merlons',
  };
  return [upgrade(base), upperHall, upperCourt, ...front.map(upgrade)];
}

export function keepFrontVertex(level: number): IsoPoint {
  const [{ col, row, width, depth }] = keepSpec(level);
  return projectIso(col + width, row + depth);
}
