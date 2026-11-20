import { BUILDING_SLOTS } from '@mamalik/shared';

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
}

type KeepSpec = readonly [foundation: KeepBlock, ...upper: KeepBlock[]];

const KEEP_SPECS: Record<KeepPreviewLevel, KeepSpec> = {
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
    { col: -1.25, row: -1.25, width: 2.5, depth: 2.5, base: 0, top: 7, material: 'limestone' },
    {
      col: -1.12,
      row: -1.12,
      width: 1.58,
      depth: 2.23,
      base: 7,
      top: 42,
      material: 'mudbrick',
      crown: 'parapet',
      entrance: 'hall',
    },
    {
      col: 0.46,
      row: -1.12,
      width: 0.68,
      depth: 0.83,
      base: 7,
      top: 63,
      material: 'limestone',
      crown: 'glazed',
    },
  ],
  3: [
    { col: -1.40625, row: -1.40625, width: 2.8125, depth: 2.8125, base: 0, top: 7, material: 'limestone' },
    {
      col: -1.13,
      row: -1.22,
      width: 2.28,
      depth: 1.88,
      base: 7,
      top: 58,
      material: 'limestone',
      crown: 'glazed',
    },
    {
      col: -1.31,
      row: 0.57,
      width: 0.71,
      depth: 0.76,
      base: 7,
      top: 63,
      material: 'limestone',
      crown: 'merlons',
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
      top: 72,
      material: 'limestone',
      crown: 'merlons',
    },
  ],
};

export function keepSpec(level: KeepPreviewLevel): KeepSpec {
  return KEEP_SPECS[level];
}

export function keepFrontVertex(level: KeepPreviewLevel): IsoPoint {
  const [{ col, row, width, depth }] = keepSpec(level);
  return projectIso(col + width, row + depth);
}
