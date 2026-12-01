/**
 * Battle simulator v2 tuning (GDD §7–§8). Every number the auto-chess sim uses lives here, so balance
 * changes never touch logic. Tuned against the seed sweep in `battle/sweep.test.ts`.
 */

export const SIM_UNITS = ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const;
export type SimUnit = (typeof SIM_UNITS)[number];

export type SimTerrain = 'plain' | 'forest' | 'mountain' | 'river';
export type SimPieceKind = 'fence' | 'wall' | 'tower';
export type SimFeatureKind = 'tree' | 'rock' | 'water';

export interface SimUnitStats {
  /** Hit points of one soldier. A squad's pool is size × hp. */
  readonly hp: number;
  /** Damage one soldier deals per hit. 0 = never attacks. */
  readonly attack: number;
  /** Reach in cells (Chebyshev distance: diagonals count as 1). */
  readonly range: number;
  /** Share of its damage that lands on a fence or wall. */
  readonly siege: number;
  /** Hit points one soldier restores per round to one neighbour (healer only). */
  readonly heal: number;
}

export interface SimPieceStats {
  readonly hp: number;
  /** Share of a hit on the squad standing here that still reaches it while the piece stands. */
  readonly bleed: number;
  /** Arrow multiplier for a friendly squad further back in the same row while the piece stands. */
  readonly arrowCoverBehind: number;
  /** The squad standing here never routs while the piece stands (GDD §8: defenders on a wall). */
  readonly noRout: boolean;
  /** Enemies cannot step onto it while it stands. */
  readonly blocksEnemy: boolean;
}

export interface BattleSimConfig {
  /** Log format tag, stored in `battles.sim_version`. Bump when the log shape or the rules change. */
  readonly simVersion: number;
  readonly board: {
    /** Columns per side (0 = front line) and rows (lanes) per side: GDD §8, 3 × 5. */
    readonly cols: number;
    readonly rows: number;
    /** Empty columns between the two halves (no-man's land, where terrain lives). */
    readonly gap: number;
  };
  readonly maxSquads: number;
  readonly maxRounds: number;
  readonly units: Readonly<Record<SimUnit, SimUnitStats>>;
  /** attacker unit → unit it beats (×counterMultiplier). */
  readonly counters: Readonly<Partial<Record<SimUnit, SimUnit>>>;
  readonly counterMultiplier: number;
  /** Units an archer shoots first when any is in range (GDD §7: archers target healers). */
  readonly archerPriority: readonly SimUnit[];
  readonly luck: {
    readonly rollMin: number;
    readonly rollMax: number;
    readonly critChance: number;
    readonly critMultiplier: number;
    /** A squad below this share of its starting soldiers may rout… */
    readonly routBelow: number;
    /** …with this chance each round. */
    readonly routChance: number;
  };
  readonly pieces: Readonly<Record<SimPieceKind, SimPieceStats>>;
  readonly tower: { readonly rangeBonus: number; readonly damageMultiplier: number };
  /** Arrow multiplier for a squad standing on a tree cell. */
  readonly treeArrowCover: number;
  /** Rounds a squad loses after stepping into water. */
  readonly waterDelay: number;
  /** Terrain features by global cell (x across the whole board, y = row). */
  readonly terrain: Readonly<
    Record<SimTerrain, readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[]>
  >;
  /** GDD §10 joint attack: the attacker's damage × this. */
  readonly jointAttackMultiplier: number;
  /** Fort pieces each fort level may place (GDD §8). Level 3's trap is not built yet. */
  readonly fortPieces: Readonly<Record<number, Readonly<Partial<Record<SimPieceKind, number>>>>>;
}

export const BATTLE_SIM: BattleSimConfig = {
  simVersion: 2,
  board: { cols: 3, rows: 5, gap: 2 },
  maxSquads: 8,
  maxRounds: 30,
  units: {
    levy: { hp: 15, attack: 2, range: 1, siege: 1, heal: 0 },
    swordsman: { hp: 24, attack: 4, range: 1, siege: 1, heal: 0 },
    spearman: { hp: 24, attack: 3.5, range: 2, siege: 0.35, heal: 0 },
    archer: { hp: 14, attack: 3, range: 4, siege: 0.03, heal: 0 },
    healer: { hp: 14, attack: 0, range: 1, siege: 0, heal: 3 },
  },
  counters: { spearman: 'swordsman', swordsman: 'archer', archer: 'spearman' },
  counterMultiplier: 1.5,
  archerPriority: ['healer'],
  luck: {
    rollMin: 0.9,
    rollMax: 1.1,
    critChance: 0.05,
    critMultiplier: 1.5,
    routBelow: 0.25,
    routChance: 0.15,
  },
  pieces: {
    fence: { hp: 80, bleed: 0.6, arrowCoverBehind: 1, noRout: false, blocksEnemy: true },
    wall: { hp: 250, bleed: 0.35, arrowCoverBehind: 0.5, noRout: true, blocksEnemy: true },
    tower: { hp: 0, bleed: 1, arrowCoverBehind: 1, noRout: false, blocksEnemy: false },
  },
  tower: { rangeBonus: 1, damageMultiplier: 1.3 },
  treeArrowCover: 0.5,
  waterDelay: 1,
  // Board x: attacker cols 2..0 at x 0..2, gap at x 3..4, defender cols 0..2 at x 5..7.
  terrain: {
    plain: [],
    forest: [
      { kind: 'tree', x: 3, y: 0 },
      { kind: 'tree', x: 4, y: 0 },
      { kind: 'tree', x: 5, y: 0 },
      { kind: 'tree', x: 3, y: 4 },
      { kind: 'tree', x: 4, y: 4 },
      { kind: 'tree', x: 5, y: 4 },
    ],
    mountain: [
      { kind: 'rock', x: 3, y: 1 },
      { kind: 'rock', x: 4, y: 1 },
      { kind: 'rock', x: 3, y: 3 },
      { kind: 'rock', x: 4, y: 3 },
    ],
    river: [0, 1, 2, 3, 4].map((y) => ({ kind: 'water' as const, x: 4, y })),
  },
  jointAttackMultiplier: 1.1,
  fortPieces: {
    0: {},
    1: { fence: 3 },
    2: { wall: 3, tower: 1 },
    3: { wall: 3, tower: 2 },
  },
};
