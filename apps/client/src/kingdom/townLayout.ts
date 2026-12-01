/**
 * Top-down capital (M4 step 4): where everything stands on the Tiny Swords ground.
 * Pure data and maths, no Phaser, so it is tested. The 20×20 grid and the slots come from `@mamalik/shared`.
 */
import { BUILDING_SLOTS, GRID } from '@mamalik/shared';
import { BUILDING_SIZE, type TsBuilding } from '../ui/tsAssets.ts';

/** One grid cell is one tile of the pack (64 px); sprites are drawn at their native size or smaller. */
export const CELL = 64;
/** Cells of open ground around the grid (trees, bushes, rocks). */
export const PAD = 2;
export const TOWN_PX = GRID * CELL;
export const WORLD_PX = (GRID + PAD * 2) * CELL;
/** Camera zoom at which a single cell is big enough to tap while designing the defence. */
export const EDIT_ZOOM = 0.8;

export type Point = readonly [number, number];

export const cellOrigin = (col: number, row: number): Point => [(col + PAD) * CELL, (row + PAD) * CELL];
export const cellCentre = (col: number, row: number): Point => [
  (col + PAD + 0.5) * CELL,
  (row + PAD + 0.5) * CELL,
];
/** World point from a position in cells (fractions allowed) measured from the grid's top-left. */
export const at = (col: number, row: number): Point => [(col + PAD) * CELL, (row + PAD) * CELL];

export function cellAt(x: number, y: number): { col: number; row: number } | null {
  const col = Math.floor(x / CELL) - PAD;
  const row = Math.floor(y / CELL) - PAD;
  return col >= 0 && row >= 0 && col < GRID && row < GRID ? { col, row } : null;
}

/** The open parade ground south of the castle, where soldiers gather and townsfolk stroll. */
export const PLAZA = { left: 6.7, right: 13.3, top: 12.15, bottom: 13.7 } as const;
/** Where the castle door opens onto the plaza, in cells. */
export const CASTLE_DOOR: Point = [10, 12.05];

export type Job = 'axe' | 'pickaxe' | 'wood' | 'gold' | 'meat' | 'stroll';

export interface Piece {
  /** A pack building sprite (faction coloured). */
  building?: TsBuilding;
  /** Or any texture key (trees, rocks, sheep, gold ...). */
  texture?: string;
  frame?: string;
  /** Foot point in cells, measured from the slot's top-left corner. */
  x: number;
  y: number;
  scale: number;
  animated?: boolean;
  tint?: number;
  flip?: boolean;
  /** Looping fire sprite (forge) instead of a still image. */
  fire?: boolean;
}

export interface Look {
  pieces: Piece[];
  /** Foot point (cells from the slot's top-left) where the worker stands, and what the worker does. */
  worker?: { job: Job; x: number; y: number };
  /** Cells from the slot's top-left where a chimney smoke puff rises. */
  smoke?: Point;
  /** How many sheep graze here. */
  sheep?: number;
}

const fit = (b: TsBuilding, size: number, mul = 1): number =>
  Math.min(1, (size * CELL * 0.94) / BUILDING_SIZE[b].w) * mul;

/** Houses grow from one to three as the level rises. */
export const houseCount = (level: number): number => (level >= 6 ? 3 : level >= 3 ? 2 : 1);

/**
 * What a slot looks like once its building exists (level 1+). The pack has no farm, mine or market sprites,
 * so those are a pack house plus the props that say what they do (sheep, gold, tools, fire).
 * Returns null for an empty plot.
 */
export function lookFor(type: string, level: number, size: number): Look | null {
  if (level < 1) return null;
  const mid = size / 2;
  const base = size - 0.1;
  const one = (building: TsBuilding, mul = 1): Piece => ({
    building,
    x: mid,
    y: base,
    scale: fit(building, size, mul),
  });
  switch (type) {
    case 'castle':
      return { pieces: [one('castle')], smoke: [mid + 0.9, 1.2] };
    case 'houses': {
      const spots: [number, number, TsBuilding][] = [
        [0.85, 1.75, 'house1'],
        [2.15, 1.85, 'house2'],
        [1.5, 2.95, 'house3'],
      ];
      return {
        pieces: spots
          .slice(0, houseCount(level))
          .map(([x, y, b]) => ({ building: b, x, y, scale: 0.7 }) satisfies Piece),
        worker: { job: 'stroll', x: 1.5, y: 2.3 },
        smoke: [1.1, 0.7],
      };
    }
    case 'storehouse':
      return {
        pieces: [
          { building: 'house3', x: mid, y: base - 0.1, scale: 0.85 },
          { texture: 'ts:woodpile', x: 0.5, y: 2.75, scale: 0.7 },
        ],
        worker: { job: 'wood', x: 2.3, y: 2.7 },
      };
    case 'granary':
      return {
        pieces: [
          { building: 'house1', x: mid, y: base - 0.1, scale: 0.85 },
          { texture: 'ts:meat', x: 0.35, y: 1.9, scale: 0.6 },
        ],
        worker: { job: 'meat', x: 1.8, y: 1.9 },
      };
    case 'farm':
      return {
        pieces: [
          { building: 'house2', x: 0.9, y: 1.6, scale: 0.7 },
          { texture: 'ts:bush:2', x: 2.5, y: 0.9, scale: 0.5, animated: true },
          { texture: 'ts:bush:3', x: 2.4, y: 2.9, scale: 0.5, animated: true },
        ],
        sheep: 3,
        worker: { job: 'meat', x: 1.4, y: 2.6 },
        smoke: [0.6, 0.55],
      };
    case 'woodcutter':
      return {
        pieces: [
          { texture: 'ts:tree:3', x: 0.55, y: 1.35, scale: 0.55, animated: true },
          { texture: 'ts:tree:4', x: 1.5, y: 1.25, scale: 0.55, animated: true },
          { texture: 'ts:stump:2', x: 0.45, y: 1.95, scale: 0.6 },
          { texture: 'ts:woodpile', x: 1.65, y: 1.95, scale: 0.55 },
        ],
        worker: { job: 'axe', x: 1.0, y: 1.9 },
      };
    case 'quarry':
      return {
        pieces: [
          { texture: 'ts:rock:1', x: 0.5, y: 1.4, scale: 1 },
          { texture: 'ts:rock:3', x: 1.55, y: 1.35, scale: 1 },
          { texture: 'ts:rock:2', x: 0.4, y: 1.95, scale: 0.8 },
        ],
        worker: { job: 'pickaxe', x: 1.1, y: 1.9 },
      };
    case 'mine':
      return {
        pieces: [
          { texture: 'ts:goldstone:1', x: 0.5, y: 1.4, scale: 0.8 },
          { texture: 'ts:goldstone:4', x: 1.55, y: 1.3, scale: 0.8 },
          { texture: 'ts:goldglow', x: 1.0, y: 1.3, scale: 0.6, animated: true },
        ],
        worker: { job: 'gold', x: 1.1, y: 1.9 },
      };
    case 'stud_farm':
      return {
        pieces: [{ building: 'house1', x: 0.9, y: 1.7, scale: 0.7 }],
        sheep: 3,
        worker: { job: 'stroll', x: 1.8, y: 2.8 },
      };
    case 'barracks':
      return { pieces: [one('barracks')] };
    case 'archery_range':
      return { pieces: [one('archery')] };
    case 'stable':
      return { pieces: [one('archery', 0.9)], sheep: 2 };
    case 'siege_workshop':
      return {
        pieces: [
          { building: 'house3', x: 1.5, y: 2.1, scale: 0.8 },
          { texture: 'ts:tool:1', x: 0.4, y: 2.8, scale: 0.7 },
          { texture: 'ts:woodpile', x: 2.6, y: 2.8, scale: 0.6 },
        ],
        worker: { job: 'axe', x: 1.5, y: 2.75 },
      };
    case 'blacksmith':
      return {
        pieces: [
          { building: 'house2', x: 0.95, y: 1.65, scale: 0.7 },
          { texture: 'ts:tool:3', x: 1.65, y: 1.9, scale: 0.7 },
          { x: 0.35, y: 1.85, scale: 0.7, fire: true },
        ],
        smoke: [0.75, 0.6],
      };
    case 'healer':
      return { pieces: [one('monastery', 0.82)] };
    case 'market':
      return {
        pieces: [
          { building: 'house1', x: 0.9, y: 1.55, scale: 0.7 },
          { texture: 'ts:gold', x: 1.65, y: 1.9, scale: 0.5 },
          { texture: 'ts:meat', x: 0.4, y: 1.95, scale: 0.5 },
        ],
        worker: { job: 'stroll', x: 1.3, y: 1.9 },
      };
    case 'embassy':
      return { pieces: [{ building: 'house3', x: mid, y: base, scale: 0.9 }] };
    case 'spy_den':
      return { pieces: [{ building: 'house2', x: mid, y: base, scale: 0.85, tint: 0x8a8aa8 }] };
    case 'hero_hall':
      return { pieces: [{ building: 'castle', x: mid, y: base, scale: 0.4 }] };
    case 'watchtower':
    case 'fort':
      return { pieces: [{ building: 'tower', x: mid, y: base, scale: 0.9 }] };
    default:
      return { pieces: [one('house1', 0.8)] };
  }
}

/** Door of a building in cells from the grid's top-left (where soldiers and builders come out). */
export function doorOf(type: string, spot?: { col: number; row: number; size: number }): Point | null {
  const slot = spot ?? BUILDING_SLOTS[type];
  return slot ? [slot.col + slot.size / 2, slot.row + slot.size + 0.1] : null;
}

/** Wall pieces use stone-face tiles of the pack's ground sheet (frame = row × 9 + column). */
export const WALL_FRAMES = { stoneFace: 4 * 9 + 6, stoneCap: 3 * 9 + 6, grass: 1 * 9 + 1 } as const;

/** A walkable straight route with a stop at the plaza, so walkers do not cut through buildings. */
export function routeVia(from: Point, to: Point, via: Point = [CASTLE_DOOR[0], PLAZA.top + 0.3]): Point[] {
  return [from, via, to];
}

/** `n` points spread evenly along the plaza, for parade soldiers. */
export function paradeSpot(i: number, n: number): Point {
  const cols = Math.max(1, Math.min(n, 8));
  const row = Math.floor(i / cols);
  const col = i % cols;
  const width = PLAZA.right - PLAZA.left;
  return [PLAZA.left + ((col + 0.5) * width) / cols, PLAZA.top + 0.45 + row * 0.55];
}

/** How many pack soldiers stand for `count` troops: one per ten, between 1 and `cap`. */
export const soldiersFor = (count: number, cap = 4): number =>
  count <= 0 ? 0 : Math.min(cap, Math.max(1, Math.ceil(count / 10)));

// ---- the people (M5 step 4): how many villagers walk about, how fast, and where they stroll ----

export type FolkMood = 'thrilled' | 'happy' | 'content' | 'unhappy' | 'angry';
const FOLK_SHARE: Record<FolkMood, number> = {
  thrilled: 1,
  happy: 1,
  content: 0.75,
  unhappy: 0.45,
  angry: 0.25,
};
const FOLK_SPEED: Record<FolkMood, number> = { thrilled: 80, happy: 68, content: 54, unhappy: 34, angry: 26 };

/** One villager per five people, fewer when they are unhappy (they stay indoors or leave): 2 to 12. */
export function folkCount(population: number, mood: FolkMood): number {
  const base = Math.round(population / 5);
  return Math.max(2, Math.min(12, Math.round(base * FOLK_SHARE[mood])));
}
export const folkSpeed = (mood: FolkMood): number => FOLK_SPEED[mood];

/** A resting place for villager `i`, spread over the square. */
export function folkSpot(i: number, random: number): Point {
  const width = PLAZA.right - PLAZA.left;
  const x = PLAZA.left + 0.3 + ((i * 0.618 + random * 0.2) % 1) * (width - 0.6);
  const y = PLAZA.top + 0.25 + ((i * 0.37 + random) % 1) * (PLAZA.bottom - PLAZA.top - 0.35);
  return [x, y];
}

/** Where villagers come from and go to when they arrive or leave the kingdom (south of the walls). */
export const FOLK_GATE: Point = [10, GRID + 1.4];

/** A building drawn on the battle board (the replay draws the capital town it was fought in). */
export interface Placed {
  type: string;
  level: number;
  col: number;
  row: number;
  size: number;
}
