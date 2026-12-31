/**
 * The "districts" map (owner decision 2026-12-31, next season's map): rivers split one land into districts of 3 to 6
 * kingdoms, each with its own tower, and the castle stands in the lake where the rivers meet.
 */
type Pt = readonly [number, number];

/** One finished drawing (`tools/map/build_districts.ts`), in world units. Regions go district by district, the castle last. */
export interface DistrictLayout {
  readonly players: number;
  /** Side of the world square; the castle stands in its middle. */
  readonly size: number;
  /** The land of each district, and how many regions it holds. */
  readonly outlines: readonly (readonly Pt[])[];
  readonly counts: readonly number[];
  /** The point each region grows from; the castle has none. */
  readonly points: readonly Pt[];
  readonly capitals: readonly number[];
  /** The two lands held for the kingdom of the same number in `capitals`. */
  readonly reserved: readonly (readonly [number, number])[];
  readonly towers: readonly number[];
  readonly roads: readonly (readonly [number, number])[];
  /** Borders closed by rocks. */
  readonly walls: readonly (readonly [number, number])[];
  /** Roads over water, with the feet of the bridge on `a` and on `b`. */
  readonly bridges: readonly { readonly a: number; readonly b: number; readonly from: Pt; readonly to: Pt }[];
}

export const DISTRICTS_MAP = {
  /** Regions for each kingdom: the capital, its two held lands and the ones to fight over. Each district adds a tower. */
  perPlayer: 8,
  /** The castle's lake and island: half width and half height, in world units. */
  lake: { x: 190, y: 138 },
  isle: { x: 112, y: 70 },
  /** What each land draws its richness, sites, slots and bandits from (`KINGDOMS_MAP`). The castle and towers are rich. */
  like: { besideTower: 'heart', other: 'gate' },
} as const;

/** How many roads further from the castle one kingdom may start than another. Four districts are crowded. */
export const castleSpread = (players: number): number => (players > 15 ? 3 : 2);
