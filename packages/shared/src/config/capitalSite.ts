/**
 * Capital site (M5 step 3): deposits on the capital map and what placement does to output.
 * Every number is a first-pass value. Logic lives in `kingdom/capitalSite.ts`.
 */
import type { BuildingId } from './buildings.ts';

/** Order matters: the kinds that need the most room pick their site first. */
export const DEPOSIT_KINDS = ['fertile', 'forest', 'stone', 'iron', 'water'] as const;
export type DepositKind = (typeof DEPOSIT_KINDS)[number];

export interface Rect {
  readonly col: number;
  readonly row: number;
  readonly w: number;
  readonly h: number;
}

export interface DepositDef {
  readonly nameAr: string;
  /** Full size; a deposit is cropped to the site it lands on. */
  readonly w: number;
  readonly h: number;
  /** Smallest patch (inside the walls) that still leaves room for its building. */
  readonly minW: number;
  readonly minH: number;
}

export const DEPOSITS: Readonly<Record<DepositKind, DepositDef>> = {
  forest: { nameAr: 'غابة', w: 4, h: 3, minW: 3, minH: 2 },
  fertile: { nameAr: 'أرض خصبة', w: 4, h: 3, minW: 3, minH: 3 },
  stone: { nameAr: 'حجر', w: 3, h: 2, minW: 2, minH: 2 },
  iron: { nameAr: 'حديد', w: 2, h: 2, minW: 2, minH: 2 },
  water: { nameAr: 'مية', w: 2, h: 2, minW: 2, minH: 2 },
};

/** Sites inside the walls (safe). Each hosts at most one deposit; none touches a fixed building slot. */
export const INNER_SITES: readonly Rect[] = [
  { col: 3, row: 2, w: 5, h: 4 },
  { col: 8, row: 2, w: 4, h: 3 },
  { col: 14, row: 2, w: 3, h: 3 },
  { col: 2, row: 6, w: 2, h: 3 },
  { col: 2, row: 11, w: 5, h: 2 },
  { col: 15, row: 11, w: 3, h: 3 },
];

/** Sites on the ring outside the walls: the same deposits, but a raid can reach them. */
export const OUTER_SITES: readonly Rect[] = [
  { col: 3, row: 0, w: 5, h: 2 },
  { col: 9, row: 0, w: 5, h: 2 },
  { col: 14, row: 0, w: 3, h: 2 },
  { col: 0, row: 3, w: 2, h: 5 },
  { col: 0, row: 11, w: 2, h: 2 },
  { col: 18, row: 8, w: 2, h: 5 },
  { col: 3, row: 18, w: 5, h: 2 },
  { col: 9, row: 18, w: 5, h: 2 },
  { col: 15, row: 18, w: 4, h: 2 },
];

/** Kinds that get a second, outside patch. Water only comes inside the walls. */
export const OUTER_KINDS: readonly DepositKind[] = ['forest', 'fertile', 'stone', 'iron'];

export interface PlacedBuildingDef {
  readonly deposit: DepositKind;
  readonly size: number;
  /** Where the goods are carried: the granary for food, the storehouse for the rest. */
  readonly stockpile: 'granary' | 'storehouse';
}

/** Capital production buildings: placed by the player, fed by a deposit. */
export const PLACED_BUILDINGS: Readonly<Partial<Record<BuildingId, PlacedBuildingDef>>> = {
  farm: { deposit: 'fertile', size: 3, stockpile: 'granary' },
  woodcutter: { deposit: 'forest', size: 2, stockpile: 'storehouse' },
  quarry: { deposit: 'stone', size: 2, stockpile: 'storehouse' },
  mine: { deposit: 'iron', size: 2, stockpile: 'storehouse' },
};

export const CAPITAL_SITE = {
  /** Farthest gap (cells of open ground) between a building and its deposit. */
  maxDepositGap: 2,
  /** Output lost for each cell of gap, down to the floor. */
  depositFalloffPerGap: 0.15,
  depositFloor: 0.5,
  /** Carrying distance (cells, centre to centre) with no loss. */
  haulFreeCells: 5,
  haulFalloffPerCell: 0.04,
  haulFloor: 0.55,
  /** The stockpile is not built yet: goods pile up by hand. */
  noStockpileFactor: 0.85,
  /** Outside the walls: more output as the reward for the raid risk (hook for M5 step 8). */
  outsideWallsBonus: 1.1,
  /** Farms next to water are irrigated. */
  waterBonus: 1.15,
  waterNearCells: 3,
  /** Footprint centre inside this box (cells, max exclusive) counts as inside the walls. */
  walls: { minCol: 2, minRow: 2, maxCol: 18, maxRow: 18 },
} as const;
