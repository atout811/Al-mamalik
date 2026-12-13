/**
 * Combat V5 "Free-form Warfare" (owner-approved design 2026-12-07; GDD §8). Experimental numbers: geometry and
 * tuning are candidates until playtested. V5 keeps every V4 unit rule and runs it on a fine grid: one V4 cell
 * is `scale` (K) fine cells, so all V4 timing and range figures are derived here from `BATTLE_SIM_V4`, never
 * copied. A squad's footprint is K x K fine cells (two squad centres must be at least `spacing` apart,
 * Chebyshev).
 *
 * Coordinates: fine cells, x to the right (0..width-1), y downwards (0..height-1). The attacker deploys in the
 * bottom band and advances towards y = 0; the defender deploys in the top band.
 */
import { BATTLE_SIM_V3, type BattleSimConfig, type SimCohesionConfig, type SimUnit } from './battleSim.ts';
import { BATTLE_SIM_V4 } from './battleSimV4.ts';

export interface SimV5UnitTiming {
  /** Milliseconds to step one orthogonal fine cell (a diagonal step costs `diagonalPermille` / 1000 of this). */
  readonly moveMs: number;
  readonly attackMs: number;
  readonly windupMs: number;
  /** Extra impact delay per fine cell of distance (projectiles); 0 for melee. */
  readonly flightMsPerCell: number;
}

export interface SimV5ArenaConfig {
  /** Geometry in fine cells (portrait). */
  readonly width: number;
  readonly height: number;
  /** Depth (rows) of each deployment band. */
  readonly zoneDepth: number;
  /** Rows of water in the river band (V4 river is one cell = K fine cells wide, so crossing time matches). */
  readonly riverRows: number;
  /** First water row of the river band (slightly on the attacker's side of the middle, as in V4). */
  readonly riverTopY: number;
  /** Bridge / ford / mountain-pass width in fine cells (at least two footprints). */
  readonly passWidth: number;
  /** Mountain high ground covers defender rows 0..highGroundMaxY. */
  readonly highGroundMaxY: number;
  /** Largest edge inset (blocked border cells) inside a deployment band / in the neutral middle. */
  readonly edgeInsetZone: number;
  readonly edgeInsetMiddle: number;
  /** Share of a deployment band's legal cells a full deployment may use; squad cap = cells x fill / spacing². */
  readonly deployFill: number;
  /** Share of the band depth (from the rear) that counts as the "back column" for the breach cohesion loss. */
  readonly breachDepthShare: number;
  /** Fences go within this many rows of the defender's front edge. */
  readonly fenceFrontRows: number;
}

export interface BattleSimV5Config {
  /** Log format tag stored in `battles.sim_version`. */
  readonly simVersion: 8;
  /** Unit stats, counters, luck, terrain rules, abilities and synergies (shared with Combat V3/V4). */
  readonly base: BattleSimConfig;
  readonly cohesion: SimCohesionConfig;
  /** Fine cells per V4 cell. */
  readonly scale: number;
  /** Minimum Chebyshev distance between two squad centres (footprint edge). */
  readonly spacing: number;
  /** Tolerance added to formation-geometry checks (guard, manned wall, phalanx) so touching is not exact-only. */
  readonly adjacencySlack: number;
  readonly roundMs: number;
  readonly maxDurationMs: number;
  readonly diagonalPermille: number;
  readonly idleMs: number;
  /** Extra delay per fine step into river water (V4 delay / K, so a K-row river costs what V4's did). */
  readonly wadeDelayMs: number;
  readonly braceDurationMs: number;
  readonly suppressDurationMs: number;
  readonly cohesionIntervalMs: number;
  readonly routCheckMs: number;
  /** A squad re-plans its route at least this often (steps), or earlier when blocked / its target moved. */
  readonly replanSteps: number;
  /** A route search gives up (the squad is jammed and sidesteps) after expanding this many fine cells. */
  readonly navMaxNodes: number;
  readonly timing: Readonly<Record<SimUnit, SimV5UnitTiming>>;
  /** Attack / heal reach in fine cells (V4 range x K). Catapult and cavalry included. */
  readonly rangeCells: Readonly<Record<SimUnit, number>>;
  /** Catapult minimum range in fine cells. */
  readonly minRangeCells: number;
  /** Distance scale for ability radii and bonuses: V4 cells x K. */
  readonly cleaveSplashCells: number;
  readonly volleySecondaryCells: number;
  readonly massMendCells: number;
  readonly treeArcherRangeCells: number;
  readonly towerRangeBonusCells: number;
  /** Cavalry steps (fine) needed to prime the charge. */
  readonly chargeMinSteps: number;
  /** Synergy and fort geometry in fine cells. */
  readonly geometry: {
    /** Phalanx: same-side spear/sword within this lateral distance at similar depth. */
    readonly phalanxLateral: number;
    readonly phalanxDepth: number;
    /** Guarded backline: a melee ally this far in front (forward distance) with overlapping lateral footprint. */
    readonly guardForward: number;
    readonly guardLateral: number;
    /** Healer sanctuary radius. */
    readonly sanctuaryRadius: number;
    /** Healer feeds its charge when an ally within this distance is hit. */
    readonly healerFeedRadius: number;
    /** A squad this close to a fence or tower centre stands on it. */
    readonly onPieceDistance: number;
    /** Wall manning: wall this far ahead (forward) and within this lateral offset of the defender's squad. */
    readonly wallMannedForward: number;
    readonly wallMannedLateral: number;
    /** Flank: attacker lateral offset above this, with a friend of the target this far ahead of it. */
    readonly flankLateral: number;
    readonly flankAhead: number;
    readonly flankNear: number;
  };
  readonly arena: SimV5ArenaConfig;
}

const K = 3;
const v4 = BATTLE_SIM_V4;
const baseV5: BattleSimConfig = BATTLE_SIM_V3;
const unitList = Object.keys(v4.timing) as SimUnit[];

const scaleMs = (ms: number): number => Math.round(ms / K);

const timing = Object.fromEntries(
  unitList.map((u) => {
    const t = v4.timing[u];
    return [
      u,
      {
        moveMs: scaleMs(t.moveMs),
        attackMs: t.attackMs,
        windupMs: t.windupMs,
        flightMsPerCell: scaleMs(t.flightMsPerCell),
      },
    ];
  }),
) as Record<SimUnit, SimV5UnitTiming>;

const statsRange = (u: SimUnit): number =>
  u === 'catapult' && baseV5.experiment?.siege
    ? baseV5.experiment.siege.stats.range
    : u === 'cavalry' && baseV5.cavalry
      ? baseV5.cavalry.stats.range
      : baseV5.units[u].range;

const rangeCells = Object.fromEntries(unitList.map((u) => [u, statsRange(u) * K])) as Record<SimUnit, number>;

/** Combat V5 ruleset (`simVersion: 8`). */
export const BATTLE_SIM_V5: BattleSimV5Config = {
  simVersion: 8,
  base: baseV5,
  cohesion: v4.cohesion,
  scale: K,
  spacing: K,
  adjacencySlack: 1,
  roundMs: v4.roundMs,
  maxDurationMs: 120_000,
  diagonalPermille: v4.diagonalPermille,
  idleMs: v4.idleMs,
  wadeDelayMs: scaleMs(v4.wadeDelayMs),
  braceDurationMs: v4.braceDurationMs,
  suppressDurationMs: v4.suppressDurationMs,
  cohesionIntervalMs: v4.cohesionIntervalMs,
  routCheckMs: v4.routCheckMs,
  replanSteps: 8,
  navMaxNodes: 600,
  timing,
  rangeCells,
  minRangeCells: (baseV5.experiment?.siege?.minRange ?? 0) * K,
  cleaveSplashCells: (baseV5.abilities?.cleave.splashRange ?? 1) * K,
  volleySecondaryCells: (baseV5.abilities?.volley.secondaryRange ?? 1) * K,
  massMendCells: (baseV5.abilities?.massMend.radius ?? 1) * K,
  treeArcherRangeCells: baseV5.terrainRules.treeArcherRange * K,
  towerRangeBonusCells: baseV5.tower.rangeBonus * K,
  chargeMinSteps: (baseV5.cavalry?.chargeMinSteps ?? 2) * K,
  geometry: {
    phalanxLateral: Math.floor(1.5 * K),
    phalanxDepth: K - 1,
    guardForward: K + 1,
    guardLateral: K - 1,
    sanctuaryRadius: Math.floor(1.5 * K),
    healerFeedRadius: K,
    onPieceDistance: Math.floor(K / 2),
    wallMannedForward: K + 1,
    wallMannedLateral: Math.floor(K / 2),
    flankLateral: Math.floor(K / 2),
    flankAhead: K,
    flankNear: 2 * K,
  },
  arena: {
    width: 36,
    height: 48,
    zoneDepth: 14,
    riverRows: K,
    riverTopY: 23,
    passWidth: 2 * K,
    highGroundMaxY: 4,
    edgeInsetZone: 2,
    edgeInsetMiddle: 4,
    deployFill: 0.9,
    breachDepthShare: 1 / 3,
    fenceFrontRows: 2 * K,
  },
};
