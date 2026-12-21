/**
 * Combat Hex primary simulator config (`sim_version: 11`, loadout `12`).
 * 7x10 hex board, 12v12 single fighters, all 7 V6 roles, levels 1-4, defender edge, and symmetric terrain modifiers.
 * All balance numbers live here (architecture rule 7).
 */

export const V6X_TYPES = [
  'shieldbearer',
  'swordsman',
  'halberdier',
  'cavalry',
  'archer',
  'sapper',
  'hakim',
] as const;
export type V6xType = (typeof V6X_TYPES)[number];
export type V6xStance = 'advance' | 'hold';
export type V6xPriority = 'auto' | 'nearest' | 'backline' | 'lowest_hp';
export const V6X_TERRAINS = ['plain', 'forest', 'mountain', 'river'] as const;
export type V6xTerrain = (typeof V6X_TERRAINS)[number];
export type V6xTerrainStat = 'dmg' | 'chargeDmg' | 'heal' | 'range' | 'speed';

export interface V6xTerrainMod {
  readonly type: V6xType;
  readonly stat: V6xTerrainStat;
  readonly mult: number;
}

export interface V6xTerrainConfig {
  readonly id: V6xTerrain;
  readonly nameAr: string;
  readonly mods: readonly V6xTerrainMod[];
}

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
  /** Approved 10% defender damage edge. */
  defenderEdge: 1.1,
  arenaWidth: 100,
  arenaHeight: 200,
  deploy: {
    zoneDepth: 95,
    rowDepths: [88, 74, 60] as readonly number[],
    maxHalfWidth: 36,
    columns: [-1, -1 / 3, 1 / 3, 1] as readonly number[],
    slotRadius: 5.5,
  },
  terrains: {
    plain: {
      id: 'plain',
      nameAr: 'سهل',
      mods: [
        { type: 'cavalry', stat: 'chargeDmg', mult: 1.1 },
        { type: 'hakim', stat: 'heal', mult: 1.1 },
      ],
    },
    forest: {
      id: 'forest',
      nameAr: 'غابة',
      mods: [
        { type: 'swordsman', stat: 'dmg', mult: 1.1 },
        { type: 'archer', stat: 'dmg', mult: 0.85 },
      ],
    },
    mountain: {
      id: 'mountain',
      nameAr: 'جبل',
      mods: [
        { type: 'archer', stat: 'range', mult: 1.15 },
        { type: 'swordsman', stat: 'speed', mult: 0.9 },
      ],
    },
    river: {
      id: 'river',
      nameAr: 'نهر',
      mods: [
        { type: 'halberdier', stat: 'dmg', mult: 1.1 },
        { type: 'cavalry', stat: 'speed', mult: 0.9 },
      ],
    },
  } as Readonly<Record<V6xTerrain, V6xTerrainConfig>>,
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
  levels: {
    min: 1,
    max: 4,
    base: 2,
    defaultLevel: 2,
    hpDmgPerLevel: 0.09,
    flatPerLevel: 0.08,
    passiveFromLevel: 3,
  },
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
    charge: {
      minCells: 2,
      maxCells: 3,
      rearMs: 350,
      msPerCell: 110,
      mult: 1.1,
      stunMs: 350,
      cooldownMs: 6000,
    },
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
  haddam: {
    armorIgnore: 0.2,
    sweepMult: 1.35,
    shredAmount: 0.25,
    shredMs: 4000,
    windupMs: 420,
    cooldownMs: 8000,
  },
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
  balsam: {
    firstMs: 4000,
    cooldownMs: 8500,
    castMs: 350,
    radius: 2,
    minMissing: 160,
    heal: 185,
    shield: 110,
    shieldMs: 3500,
  },
};

export type BattleSimHexConfig = typeof BATTLE_SIM_HEX;
