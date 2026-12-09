/**
 * Combat V4 (continuous tactical combat, owner-approved 2026-12-06; GDD §8 "Combat V4"): an isolated
 * simulator with independently timed squad actions on the hidden formation grid. Unit stats, counters,
 * abilities, synergies, terrain, forts and luck come from `BATTLE_SIM_V3` so V4 starts from the same unit
 * identities; only the clock and continuous event model change.
 */
import {
  BATTLE_SIM_V3,
  COHESION,
  COHESION_V3,
  type BattleSimConfig,
  type SimCohesionConfig,
  type SimUnit,
} from './battleSim.ts';

export interface SimV4UnitTiming {
  /** Milliseconds to step one orthogonal cell (a diagonal step costs `diagonalPermille` / 1000 of this). */
  readonly moveMs: number;
  /** Milliseconds between two attacks (or heals) of this squad. */
  readonly attackMs: number;
  /** Milliseconds from the start of an attack to its impact (swing / release). */
  readonly windupMs: number;
  /** Extra impact delay per cell of distance (projectiles); 0 for melee. */
  readonly flightMsPerCell: number;
}

export interface BattleSimV4Config {
  /** Log format tag stored in `battles.sim_version`. */
  readonly simVersion: 7;
  /** Unit stats, counters, luck, board size and squad limits (shared with Combat V3). */
  readonly base: BattleSimConfig;
  /** Side cohesion parameters (start, casualty drain, rout/breach/wall losses, pursuit, flank). */
  readonly cohesion: SimCohesionConfig;
  /**
   * The V3 round this clock is calibrated against: a squad attacking every `roundMs` deals the V3 per-round
   * damage (heal likewise). Damage and heal per action scale with `attackMs / roundMs`.
   */
  readonly roundMs: number;
  /** The battle stops here; nobody wiped = the defender holds (same rule as the V3 round limit). */
  readonly maxDurationMs: number;
  /** Diagonal step cost in thousandths of an orthogonal step (integer maths keeps the clock exact). */
  readonly diagonalPermille: number;
  /** A squad with nothing useful to do looks again after this long. */
  readonly idleMs: number;
  /** Extra delay added when stepping onto river water (not the ford). */
  readonly wadeDelayMs: number;
  /** Delay before a reserve squad enters a vacated cell. */
  readonly reserveEnterMs: number;
  /**
   * Open reserves (owner-approved 2026-12-09): squads on the board stay capped at `base.maxSquads`, but a side
   * may bring any number of reserve squads up to this safety ceiling (it only bounds sim cost; formations are
   * built to fit under it, so every soldier fights).
   */
  readonly maxSquadsPerSide: number;
  /** Duration of Spearman's Brace buff once cast. */
  readonly braceDurationMs: number;
  /** Duration of Archer Volley's damage suppression debuff. */
  readonly suppressDurationMs: number;
  /** Interval for periodic cohesion snapshots in the log (breaks fire immediately on event). */
  readonly cohesionIntervalMs: number;
  /** Interval for checking rout rolls on squads below `routBelow`. */
  readonly routCheckMs: number;
  readonly timing: Readonly<Record<SimUnit, SimV4UnitTiming>>;
}

/** Combat V4 ruleset (`simVersion: 7`). */
export const BATTLE_SIM_V4: BattleSimV4Config = {
  simVersion: 7,
  base: BATTLE_SIM_V3,
  cohesion: { ...COHESION, ...COHESION_V3 },
  roundMs: 1000,
  maxDurationMs: 90_000,
  diagonalPermille: 1414,
  idleMs: 250,
  wadeDelayMs: 2000,
  reserveEnterMs: 1000,
  maxSquadsPerSide: 96,
  braceDurationMs: 1500,
  suppressDurationMs: 1500,
  cohesionIntervalMs: 1000,
  routCheckMs: 1000,
  timing: {
    levy: { moveMs: 1000, attackMs: 1000, windupMs: 300, flightMsPerCell: 0 },
    swordsman: { moveMs: 1100, attackMs: 1000, windupMs: 300, flightMsPerCell: 0 },
    spearman: { moveMs: 1100, attackMs: 1100, windupMs: 350, flightMsPerCell: 0 },
    archer: { moveMs: 1000, attackMs: 1200, windupMs: 400, flightMsPerCell: 120 },
    healer: { moveMs: 1000, attackMs: 1000, windupMs: 300, flightMsPerCell: 0 },
    // V3: the catapult moves every 2nd round; cavalry 2 cells per round.
    catapult: { moveMs: 2000, attackMs: 2000, windupMs: 600, flightMsPerCell: 150 },
    cavalry: { moveMs: 500, attackMs: 1000, windupMs: 250, flightMsPerCell: 0 },
  },
};
