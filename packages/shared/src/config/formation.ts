/**
 * Formations (GDD §8 "الدفاع" and "الهجوم", step 8): squad sizes, how many squads stand on the board, where fort
 * pieces may go, and the built-in formation a region uses before its owner sets one. Logic: `formation/*.ts`.
 */
import { BATTLE_SIM, type SimPieceKind, type SimUnit } from './battleSim.ts';

export interface TemplateCellDef {
  readonly unit: SimUnit;
  /** Share of the garrison's soldiers of this unit that go into this squad (0 < share ≤ 1). */
  readonly share: number;
  readonly col: number;
  readonly row: number;
}

/** Largest squad of a unit. */
export const squadMaxFor = (unit: SimUnit): number => FORMATION.squadMaxByUnit[unit] ?? FORMATION.squadMax;

export const FORMATION = {
  /** Smallest squad a player may set (stops 1-soldier decoys). */
  squadMin: 5,
  /** Largest squad (equals the training arena's cap, so a formation can always be tried there). */
  squadMax: 60,
  /** Units with a squad cap below `squadMax` (catapult = 5 in V2+, cavalry = 10 in V3). */
  squadMaxByUnit: { catapult: 5, cavalry: 10 } as Readonly<Partial<Record<SimUnit, number>>>,
  /** Size a new squad gets when dropped from the tray (or what is left of that unit, if less). */
  squadDefault: 20,
  /** All squads of one side, reserves included (GDD §8: up to 8). */
  maxSquads: BATTLE_SIM.maxSquads,
  /** V4 deploys one squad in each legal starting cell. */
  deploymentCells: BATTLE_SIM.board.cols * BATTLE_SIM.board.rows,
  /** Defender squads on the board by fort level (GDD §8: 6 to 8 by fort level); the rest wait in reserve. */
  defenceBoard: { 0: 6, 1: 6, 2: 7, 3: 8 } as Readonly<Record<number, number>>,
  /** Attacker squads on the board. */
  attackBoard: 8,
  /** Named templates per kingdom (GDD §8). */
  templatesMax: 5,
  templateNameMax: 24,
  /** Board columns (0 = front line) where each fort piece may stand. */
  pieceCols: {
    fence: [0],
    wall: [0, 1, 2],
    tower: [0, 1, 2],
  } as Readonly<Record<SimPieceKind, readonly number[]>>,
} as const;

/**
 * Extra auto-formation cells used only when the garrison holds catapults (Combat V2): the back column, never a
 * wall or tower cell (towers are for archers). The first sits right after the front line in priority.
 */
export const AUTO_CATAPULT_CELLS: readonly TemplateCellDef[] = [
  { unit: 'catapult', share: 0.5, col: 2, row: 2 },
  { unit: 'catapult', share: 0.5, col: 2, row: 1 },
];

/**
 * Extra auto-formation cells used only when the garrison holds cavalry (Combat V3): flank cells in column 1,
 * leaving the front melee line and centre archers/healer intact.
 */
export const AUTO_CAVALRY_CELLS: readonly TemplateCellDef[] = [
  { unit: 'cavalry', share: 0.5, col: 1, row: 0 },
  { unit: 'cavalry', share: 0.5, col: 1, row: 4 },
];

/**
 * The formation a region fights with before its owner sets one (and the starting shape in the editor):
 * melee in front, archers behind, the healer in the middle. Units the garrison lacks simply stay out.
 */
export const AUTO_TEMPLATE: readonly TemplateCellDef[] = [
  { unit: 'levy', share: 0.5, col: 0, row: 0 },
  { unit: 'spearman', share: 0.5, col: 0, row: 1 },
  { unit: 'swordsman', share: 1, col: 0, row: 2 },
  { unit: 'spearman', share: 0.5, col: 0, row: 3 },
  { unit: 'levy', share: 0.5, col: 0, row: 4 },
  { unit: 'archer', share: 0.5, col: 1, row: 1 },
  { unit: 'healer', share: 1, col: 1, row: 2 },
  { unit: 'archer', share: 0.5, col: 1, row: 3 },
];

/**
 * Combat V5 formations: free-form cells `{unit, size, x, y}` in fine arena cells (see `formation/formationV5.ts`).
 * `maxSquads` is the hard storage and command limit (the database CHECK uses the same number); the real cap
 * of a battlefield is its own `squadCap` (30..48, derived from the deployment-band area).
 */
export const FORMATION_V5 = {
  maxSquads: 48,
  /** Highest x / y a stored cell may have (the database CHECK uses the same number). */
  maxCoord: 63,
  /** Fort pieces stored per region (one fort level never gives more than a handful). */
  maxPieces: 12,
} as const;

/** Where each kind of unit prefers to stand in a V5 deployment band: depth 0 = front line, 1 = rear. */
export const AUTO_V5_DEPTH: Readonly<Record<SimUnit, number>> = {
  levy: 0,
  spearman: 0,
  swordsman: 0,
  cavalry: 0.22,
  archer: 0.4,
  healer: 0.58,
  catapult: 0.85,
};

/**
 * Combat V6 formations (owner-approved 2026-12-19): single fighters on the diagonal field, in the side's own
 * deploy frame (the defender's world frame; an attacker is the same frame turned 180 degrees about the field
 * centre). A region's barracks hold `garrisonMax` fighters: `maxFighters` placed in the formation, the rest
 * (up to `reserveMax`) in reserve. An attack army is `maxFighters` at most.
 */
export const FORMATION_V6 = {
  maxFighters: 12,
  reserveMax: 6,
  garrisonMax: 18,
  /** Two fighters may not stand closer than this (twice the 12v12 slot radius, `battleSimV6x`). */
  minDistance: 11,
  /** Highest x / y a stored fighter may have (the database CHECK uses the same numbers). */
  maxX: 100,
  maxY: 200,
} as const;
