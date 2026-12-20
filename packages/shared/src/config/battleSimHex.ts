/**
 * Combat Hex primary simulator config (`sim_version: 11`).
 * 7x10 hex board, 12v12 single fighters, all 7 V6 roles, levels 1-4, defender edge, and symmetric terrain modifiers.
 * All balance numbers live here (architecture rule 7).
 */
import { BATTLE_SIM_V6X, type V6xType } from './battleSimV6x.ts';

export interface HexTypeCfg {
  readonly hp: number;
  readonly armor: number;
  readonly atk: number;
  readonly heal?: number;
  /** Attack/heal range in hex cells (1 = adjacent). */
  readonly range: number;
  readonly cycleMs: number;
  readonly windupMs: number;
  readonly stepMs: number;
}

export const BATTLE_SIM_HEX = {
  simVersion: 11 as const,
  /** Approved 10% defender damage edge (matches Combat V6). */
  defenderEdge: BATTLE_SIM_V6X.defenderEdge,
  cols: 7,
  rows: 10,
  deployRows: 4,
  maxUnits: 12,
  tickMs: 50,
  startMs: 900,
  startJitterMs: 500,
  cycleJitter: 0.18,
  maxMs: 45_000,
  rageFromMs: 20_000,
  rageEveryMs: 3_000,
  ragePerStep: 0.25,
  variance: 0.08,
  arrowMsPerCell: 85,
  retargetMs: 120,
  levels: BATTLE_SIM_V6X.levels,
  types: {
    shieldbearer: { hp: 780, armor: 0.35, atk: 112, range: 1, cycleMs: 2500, windupMs: 500, stepMs: 520 },
    swordsman: { hp: 640, armor: 0.12, atk: 164, range: 1, cycleMs: 2200, windupMs: 480, stepMs: 480 },
    halberdier: { hp: 560, armor: 0.15, atk: 144, range: 2, cycleMs: 2600, windupMs: 500, stepMs: 500 },
    cavalry: { hp: 590, armor: 0.15, atk: 168, range: 1, cycleMs: 2000, windupMs: 420, stepMs: 320 },
    archer: { hp: 370, armor: 0, atk: 196, range: 4, cycleMs: 2700, windupMs: 600, stepMs: 500 },
    sapper: { hp: 400, armor: 0.05, atk: 148, range: 3, cycleMs: 2600, windupMs: 560, stepMs: 500 },
    hakim: { hp: 410, armor: 0.05, atk: 0, heal: 135, range: 3, cycleMs: 2400, windupMs: 500, stepMs: 500 },
  } as Readonly<Record<V6xType, HexTypeCfg>>,
  taunt: { radius: 2, ms: 2600, takenMult: 0.6, cooldownMs: 9000, castMs: 350 },
  brace: { mult: 1.25, stunMs: 600, dashMult: 1.5, dashStunMs: 1600, cooldownMs: 7000 },
  ride: {
    startAtMs: 500,
    stepMs: 270,
    waitMs: 4000,
    nearEnemy: 2,
    inSpearReach: 3,
    backtrack: 5,
    closedAt: 26,
    recheckMs: 2500,
    charge: { minCells: 2, maxCells: 3, rearMs: 350, msPerCell: 110, mult: 1.1, stunMs: 350, cooldownMs: 6000 },
    stopMult: 1.4,
    stopStunMs: 1500,
  },
  push: { on: true, stunMs: 600, stepMs: 380, cooldownMs: 3000 },
  energy: {
    on: true,
    max: 100,
    start: {
      shieldbearer: 100,
      swordsman: 40,
      halberdier: 100,
      cavalry: 100,
      archer: 20,
      sapper: 20,
      hakim: 20,
    } as Readonly<Record<V6xType, number>>,
    perHit: {
      shieldbearer: 20,
      swordsman: 25,
      halberdier: 20,
      cavalry: 25,
      archer: 25,
      sapper: 25,
      hakim: 25,
    } as Readonly<Record<V6xType, number>>,
    perLife: 60,
  },
  stage: { on: true, tauntMs: 900, sweepMs: 650, antidoteMs: 650, afterMs: 150 },
  guard: { rows: 2, wakeRange: 3 },
  volley: { firstMs: 4500, cooldownMs: 9000, aimMs: 450, fallMs: 650, range: 5, minEnemies: 2, mult: 0.8 },
  haddam: { armorIgnore: 0.2, sweepMult: 1.35, shredAmount: 0.25, shredMs: 4000, windupMs: 420, cooldownMs: 8000 },
  shoela: {
    splashMult: 0.5,
    firstMs: 4500,
    cooldownMs: 9000,
    aimMs: 450,
    fallMs: 550,
    range: 4,
    minEnemies: 2,
    burnDurMs: 3600,
    burnTickMs: 900,
    burnTickDmg: 58,
    burnArmorIgnore: 0.5,
  },
  balsam: { firstMs: 4000, cooldownMs: 8500, castMs: 350, radius: 2, minMissing: 160, heal: 185, shield: 110, shieldMs: 3500 },
};

export type BattleSimHexConfig = typeof BATTLE_SIM_HEX;
