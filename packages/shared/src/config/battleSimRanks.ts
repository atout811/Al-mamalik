/**
 * Tactical Ranks combat simulator config (`sim_version: 15`, owner decision 2026-12-23).
 * Up to 100v100 soldiers in 1–8 squads on a 400×540 vertical battlefield with 4 hybrid spatial terrains.
 * All balance numbers live here (Architecture Rule 7).
 */
import { BATTLE_BRAIN, type RanksBrain } from './battleBrain.ts';
import type { V6xTerrain, V6xType } from './battleSimHex.ts';

export interface RanksUnitStats {
  readonly hp: number;
  readonly speed: number;
  readonly reach: number;
  readonly power: number;
  readonly melee: boolean;
  readonly healPerMan?: number;
  readonly moraleHeal?: number;
}

export interface RanksTerrainConfig {
  readonly id: V6xTerrain;
  readonly nameAr: string;
  readonly shortRuleAr: string;
  readonly up: readonly V6xType[];
  readonly down: readonly V6xType[];
  readonly xMin: number;
  readonly xMax: number;
  readonly water?: {
    readonly yMin: number;
    readonly yMax: number;
    readonly fordMin: number;
    readonly fordMax: number;
  };
  readonly trees?: {
    readonly leftMax: number;
    readonly rightMin: number;
  };
}

/**
 * Battle rules that can differ between the live config and an older one. A value of 0 (ticks/radius) or a
 * multiplier of 1 switches that rule off.
 */
export interface RanksRules {
  /** Front-rank files × this = men striking in melee (1 = front rank only). */
  readonly meleeRankFactor: number;
  /** Same, for halberdiers striking forward (long spears reach further). */
  readonly spearRankFactor: number;
  /** How many ranks of a ranged squad can shoot. */
  readonly shootRanks: number;
  /** Volleys each ranged squad carries; a missing unit is unlimited. Empty quiver = knives. */
  readonly quiver: Readonly<Partial<Record<V6xType, number>>>;
  readonly knife: { readonly powerMult: number; readonly reach: number; readonly speedMult: number };
  /** Ranged damage falls linearly from `startShare` × reach down to `minMult` at full reach. */
  readonly rangeFalloff: { readonly startShare: number; readonly minMult: number };
  /** Ranged damage against an enemy locked in melee with the shooter's own side. */
  readonly meleeLockMult: number;
  readonly shieldWall: {
    /** Ticks standing still before the wall is up (0 = off). */
    readonly standTicks: number;
    /** Movement per tick that still counts as standing. */
    readonly stillMove: number;
    /** A shooter within its reach + this, in front of the squad, makes it raise the wall. */
    readonly threatSlack: number;
    /** Shooters whose projectiles the wall stops (oil passes over it). */
    readonly blocks: readonly V6xType[];
    readonly selfMult: number;
    readonly coverMult: number;
    readonly coverDepth: number;
    readonly coverSlack: number;
    /** Ticks the wall stays down after a flank or rear strike. */
    readonly breakTicks: number;
  };
  /** Ticks an axe charge keeps a shield / spear squad's brace and wall broken (0 = off). */
  readonly breachTicks: number;
  /** Archer aimed volley at an exposed target (cooldown 0 = off). */
  readonly aimed: { readonly cooldownTicks: number; readonly firstTick: number; readonly mult: number };
  /** Halberdiers stop and face cavalry charging at them inside `radius` (0 = off). */
  readonly spearSet: { readonly radius: number; readonly minCharge: number; readonly turnRate: number };
  /** Spears moving less than this per tick count as braced. */
  readonly braceMaxMove: number;
  /**
   * Where a charge can hit spears and still meet the brace: near the front centre only, anywhere along the
   * frontage, or from any side but the rear.
   */
  readonly braceArc: 'front' | 'frontage' | 'notRear';
  /** A squad ordered to hold walks out to an enemy closer than this. */
  readonly holdSally: number;
  /** A squad told to protect another guards only once enemy horse is this close to its ward; 0 = always. */
  readonly guardAlert: number;
  /**
   * Cavalry rides past the line for the enemy backline, whatever wing it was sent to. `unpinned`: until any enemy holds it;
   * `unlessSpears`: only spears to the front can stop it.
   */
  readonly cavalryRaid: 'off' | 'unpinned' | 'unlessSpears';
  /**
   * Zone of control: a standing squad of this type strikes cavalry charging past within `radius`, even when
   * it is not the rider's target, and stops the charge.
   */
  readonly zone: Readonly<Partial<Record<V6xType, { readonly radius: number; readonly mult: number }>>>;
  /** Extra damage multiplier of attacker type (outer) against defender type. Missing = 1. */
  readonly matchup: Readonly<Partial<Record<V6xType, Readonly<Partial<Record<V6xType, number>>>>>>;
  /** Extra damage multiplier of a type on a terrain. Missing = 1. */
  readonly terrainDamage: Readonly<Partial<Record<V6xTerrain, Readonly<Partial<Record<V6xType, number>>>>>>;
  /** A ranged squad struck by cavalry drops its missiles and fights with knives from then on. */
  readonly cavalryOverrun: boolean;
  /** Cavalry charging into sappers who still throw: their fire pots burst among them. `share` of the squad's starting health. */
  readonly potBurst: { readonly share: number; readonly morale: number };
  /** How fast a type loses heart, everywhere and per terrain. Missing = 1. */
  readonly moraleLossMult: Readonly<Partial<Record<V6xType, number>>>;
  readonly terrainMorale: Readonly<Partial<Record<V6xTerrain, Readonly<Partial<Record<V6xType, number>>>>>>;
  /** Multiplier on all melee damage. */
  readonly meleeScale: number;
  /**
   * From `startTick` every squad loses morale each volley, growing by `moraleStep` (0 = off). Same rule for
   * both sides; a squad that lost share L of its men tires (1 + `lossWeight` × L) times as fast.
   */
  readonly fatigue: { readonly startTick: number; readonly moraleStep: number; readonly lossWeight: number };
  /** Both armies breaking at once: the one with more HP left holds, instead of the defender winning. */
  readonly tieByHpShare: boolean;
  /** Both sides sidestep obstacles the same way in their own frame (exact 180-degree symmetry). */
  readonly mirroredDetours: boolean;
  /** Squads that think by role, divide and wait for a cue (sim_version 15). */
  readonly brain?: RanksBrain;
}

/** The first rules: exactly the behaviour of `sim_version: 13` as released. */
export const RANKS_RULES_V13: RanksRules = {
  meleeRankFactor: 1.45,
  spearRankFactor: 2,
  shootRanks: 3.5,
  quiver: {},
  knife: { powerMult: 1, reach: 6, speedMult: 1 },
  rangeFalloff: { startShare: 1, minMult: 1 },
  meleeLockMult: 1,
  shieldWall: {
    standTicks: 0,
    stillMove: 0.5,
    threatSlack: 40,
    blocks: ['archer'],
    selfMult: 1,
    coverMult: 1,
    coverDepth: 0,
    coverSlack: 0,
    breakTicks: 0,
  },
  breachTicks: 0,
  aimed: { cooldownTicks: 0, firstTick: 0, mult: 1 },
  spearSet: { radius: 0, minCharge: 0.15, turnRate: 0 },
  braceMaxMove: 1.2,
  braceArc: 'front',
  holdSally: 0,
  guardAlert: 0,
  cavalryRaid: 'off',
  zone: {},
  matchup: {},
  terrainDamage: {},
  meleeScale: 1,
  moraleLossMult: {},
  terrainMorale: {},
  cavalryOverrun: false,
  potBurst: { share: 0, morale: 0 },
  fatigue: { startTick: 0, moraleStep: 0, lossWeight: 0 },
  tieByHpShare: false,
  mirroredDetours: false,
};

/** The first Tactical Ranks numbers (`sim_version: 13`): the base of the current ones, not used by new battles. */
export const BATTLE_SIM_RANKS_V13 = {
  simVersion: 13 as const,
  width: 400,
  height: 540,
  deploy: {
    yMin: 282,
    yMax: 520,
    pad: 6,
  },
  maxSquads: 8,
  maxSoldiers: 100,
  minSquadSize: 5,
  maxRows: 20,
  maxCols: 42,
  fileWidth: 9,
  rankDepth: 10,
  maxTicks: 450,
  tickMs: 100,
  volleyEveryTicks: 8,
  /** Keyframe sampling interval stored in the compact replay log (4 ticks = 0.4 s; shots/events always recorded). */
  frameSampleTicks: 4,
  /** Seeded ±4% volley variance (owner decision 2026-12-21). */
  seedVariance: 0.04 as number,
  /** Approved 8% defender damage edge (owner decision 2026-12-21). */
  defenderEdge: 1.08 as number,
  /** Kingdom-wide unit levels 1..4: +5% HP & damage/heal per level only (owner decision 2026-12-21). */
  levels: {
    min: 1,
    max: 4,
    base: 1,
    hpDmgPerLevel: 0.05,
  },
  /** Region Fort L0..L3 morale loss resistance for the defender (+10% / +20% / +30%). */
  fortMoraleResilience: [0, 0.1, 0.2, 0.3] as readonly number[],
  units: {
    shieldbearer: { hp: 155, speed: 19, reach: 6, power: 14.5, melee: true },
    halberdier: { hp: 108, speed: 21, reach: 13, power: 15.5, melee: true },
    archer: { hp: 72, speed: 18, reach: 155, power: 10.5, melee: false },
    cavalry: { hp: 118, speed: 45, reach: 8, power: 18.5, melee: true },
    swordsman: { hp: 108, speed: 25, reach: 7, power: 19, melee: true },
    sapper: { hp: 74, speed: 17, reach: 102, power: 10, melee: false },
    hakim: { hp: 78, speed: 20, reach: 118, power: 8, melee: false, healPerMan: 12, moraleHeal: 14 },
  } as Readonly<Record<V6xType, RanksUnitStats>>,
  combat: {
    volleyScale: 0.8,
    flankMult: 1.4,
    rearMult: 1.85,
    pursuitMult: 1.45,
    rangedPinnedMult: 0.4,
    shakenThreshold: 40,
    shakenMult: 0.72,
    frontBracePerRank: 0.08,
    frontBraceMaxExtraRanks: 5,
    spearVsCav: 2.2,
    axeVsShield: 1.65,
    cavVsSpear: 0.45,
    cavVsShield: 0.75,
    cavVsAxe: 1.25,
    cavVsBack: 1.65,
    bowVsShieldFront: 0.55,
    bowVsSoft: 1.25,
    bowVsAxe: 1.25,
    oilBase: 0.7,
    oilPerEnemyDiv: 28,
    oilMaxMult: 1.55,
    oilMoraleMinEnemies: 12,
    oilMoraleDrop: 5,
    chargeMin: 0.4,
    cavChargeMult: 1.15,
    axeChargeMult: 0.5,
    bracedCavMult: 0.35,
    bracedSpearCounterMult: 0.65,
    bracedCavMoraleLoss: 24,
    cavShockFlankOrSoft: 36,
    cavShockFront: 16,
    axeShock: 10,
    shieldMoraleResilience: 0.78,
    depthMoraleResiliencePerRank: 0.05,
    depthMoraleMaxExtraRanks: 4,
    chainRoutRadius: 115,
    chainRoutMoraleLoss: 16,
    rallyMoraleThreshold: 55,
    rallyMinSizeShare: 0.35,
  },
  terrainMods: {
    plainCavChargeBoost: 1.15,
    plainHealBoost: 1.1,
    forestAxeDmg: 1.12,
    forestBowDmg: 0.88,
    forestBowVsBowDmg: 0.95,
    forestTreeArrowCover: 0.62,
    forestTreeCavSpeed: 0.7,
    forestTreeCavChargeCap: 0.35,
    mountainBowRange: 1.15,
    mountainAxeSpeed: 0.9,
    riverSpearDmg: 1.1,
    riverCavSpeed: 0.9,
    riverWaterSpeed: 0.6,
    riverWaterDmg: 0.8,
  },
  terrains: {
    plain: {
      id: 'plain',
      nameAr: 'سهل',
      shortRuleAr: 'أرض مفتوحة • صدمة فرسان +15% • حكيم +10%',
      up: ['cavalry', 'hakim'],
      down: [],
      xMin: 0,
      xMax: 400,
    },
    forest: {
      id: 'forest',
      nameAr: 'غابة',
      shortRuleAr: 'شجر الجنبين يحمي من السهام • الرماة والفرسان أضعف • هدّام أقوى',
      up: ['swordsman'],
      down: ['archer', 'cavalry'],
      xMin: 0,
      xMax: 400,
      trees: { leftMax: 92, rightMin: 308 },
    },
    mountain: {
      id: 'mountain',
      nameAr: 'جبل',
      shortRuleAr: 'ممر ضيّق بين الجروف • الرماة أقوى وأبعد • هدّام أضعف وأبطأ',
      up: ['archer'],
      down: ['swordsman'],
      xMin: 60,
      xMax: 340,
    },
    river: {
      id: 'river',
      nameAr: 'نهر',
      shortRuleAr: 'مخاضة ناشفة بالنص • المية تبطّئ وتلغي الصدمة • صخر أقوى',
      up: ['halberdier'],
      down: ['cavalry'],
      xMin: 0,
      xMax: 400,
      water: { yMin: 232, yMax: 308, fordMin: 126, fordMax: 274 },
    },
  } as Readonly<Record<V6xTerrain, RanksTerrainConfig>>,
  rules: RANKS_RULES_V13,
} as const;

type Widen<T> = T extends number
  ? number
  : T extends boolean
    ? boolean
    : T extends string
      ? T
      : { readonly [K in keyof T]: Widen<T[K]> };

export type BattleSimRanksConfig = Omit<Widen<typeof BATTLE_SIM_RANKS_V13>, 'simVersion' | 'rules'> & {
  readonly simVersion: 13 | 14 | 15;
  readonly rules: RanksRules;
};

/** The numbers of `sim_version: 14`: the base of the current rules, not used by new battles. */
export const BATTLE_SIM_RANKS_V14: BattleSimRanksConfig = {
  ...BATTLE_SIM_RANKS_V13,
  simVersion: 14,
  /** Volleys already record a frame every 8 ticks; this keeps the log small. */
  frameSampleTicks: 8,
  units: {
    shieldbearer: { hp: 174, speed: 19, reach: 6, power: 15.97, melee: true },
    halberdier: { hp: 94, speed: 21, reach: 13, power: 10.88, melee: true },
    archer: { hp: 66, speed: 18, reach: 155, power: 8.84, melee: false },
    cavalry: { hp: 89, speed: 46, reach: 8, power: 10.73, melee: true },
    swordsman: { hp: 87, speed: 25, reach: 7, power: 12.6, melee: true },
    sapper: { hp: 77, speed: 17, reach: 102, power: 11.84, melee: false },
    hakim: { hp: 67, speed: 20, reach: 118, power: 5.83, melee: false, healPerMan: 6.8, moraleHeal: 6 },
  },
  combat: {
    ...BATTLE_SIM_RANKS_V13.combat,
    rangedPinnedMult: 0.25,
    spearVsCav: 3,
    axeVsShield: 2.6,
    cavVsSpear: 0.7,
    cavVsShield: 0.7,
    cavVsAxe: 0.35,
    cavVsBack: 2.4,
    bowVsShieldFront: 0.45,
    bowVsAxe: 1.6,
    oilPerEnemyDiv: 25,
    oilMaxMult: 1.65,
  },
  terrainMods: { ...BATTLE_SIM_RANKS_V13.terrainMods, forestTreeCavSpeed: 0.45 },
  rules: {
    ...RANKS_RULES_V13,
    shootRanks: 20,
    quiver: { archer: 11, sapper: 16 },
    knife: { powerMult: 0.45, reach: 6, speedMult: 1.15 },
    rangeFalloff: { startShare: 0.45, minMult: 0.65 },
    meleeLockMult: 0.6,
    shieldWall: {
      standTicks: 10,
      stillMove: 0.5,
      threatSlack: 40,
      blocks: ['archer'],
      selfMult: 0.45,
      coverMult: 0.65,
      coverDepth: 110,
      coverSlack: 10,
      breakTicks: 24,
    },
    breachTicks: 80,
    aimed: { cooldownTicks: 40, firstTick: 16, mult: 1.6 },
    spearSet: { radius: 100, minCharge: 0.15, turnRate: 28 },
    braceArc: 'notRear',
    holdSally: 70,
    guardAlert: 120,
    cavalryRaid: 'unpinned',
    zone: { halberdier: { radius: 50, mult: 1.2 } },
    /** Kept below x5: bigger hidden multipliers did not change who wins in mixed armies (measured 2026-12-22). */
    matchup: {
      shieldbearer: { archer: 2, cavalry: 1.45, swordsman: 0.68, sapper: 0.55 },
      archer: { shieldbearer: 0.55, cavalry: 0.45, swordsman: 2.2, sapper: 5 },
      cavalry: { shieldbearer: 0.64, halberdier: 0.91, archer: 3.6, sapper: 2.65, hakim: 2.65 },
      swordsman: { shieldbearer: 1.48, halberdier: 1.8, archer: 0.5, cavalry: 1.73 },
      halberdier: { swordsman: 0.55, cavalry: 0.95, sapper: 0.55 },
      sapper: { cavalry: 0.3, archer: 0.35, shieldbearer: 3.2, halberdier: 1.82 },
      hakim: { cavalry: 0.45 },
    },
    terrainDamage: {
      forest: { swordsman: 1.02, archer: 0.6, cavalry: 0.6 },
      mountain: { archer: 1.6, swordsman: 0.6 },
      river: { halberdier: 1.6, cavalry: 0.6 },
    },
    meleeScale: 2.2,
    moraleLossMult: { cavalry: 1.1 },
    terrainMorale: {
      plain: { cavalry: 0.85 },
      forest: { cavalry: 2.4, archer: 1.46, swordsman: 1.14 },
      river: { cavalry: 2.2, halberdier: 0.7 },
      mountain: { archer: 0.75, swordsman: 1.24 },
    },
    cavalryOverrun: true,
    potBurst: { share: 0.5, morale: 45 },
    fatigue: { startTick: 280, moraleStep: 2, lossWeight: 1 },
    tieByHpShare: true,
    mirroredDetours: true,
  },
};

/** The rules of every new battle (`sim_version: 15`, owner decision 2026-12-23): the same numbers, squads that think. */
export const BATTLE_SIM_RANKS: BattleSimRanksConfig = {
  ...BATTLE_SIM_RANKS_V14,
  simVersion: 15,
  rules: { ...BATTLE_SIM_RANKS_V14.rules, brain: BATTLE_BRAIN },
};

export function inWaterRanks(
  x: number,
  y: number,
  terrain: V6xTerrain,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): boolean {
  const w = cfg.terrains[terrain].water;
  if (!w) return false;
  return y >= w.yMin && y <= w.yMax && (x < w.fordMin || x > w.fordMax);
}

export function inTreesRanks(
  x: number,
  terrain: V6xTerrain,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): boolean {
  const t = cfg.terrains[terrain].trees;
  if (!t) return false;
  return x <= t.leftMax || x >= t.rightMin;
}

export function terrainBoundsRanks(
  terrain: V6xTerrain,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): { xMin: number; xMax: number } {
  const spec = cfg.terrains[terrain];
  return { xMin: spec.xMin, xMax: spec.xMax };
}

export function ranksLevelMultiplier(level: number, cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS): number {
  const clamped = Math.max(cfg.levels.min, Math.min(cfg.levels.max, Math.round(level)));
  return 1 + (clamped - cfg.levels.base) * cfg.levels.hpDmgPerLevel;
}

export function fortMoraleMultiplier(
  fortLevel: number,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): number {
  const idx = Math.max(0, Math.min(cfg.fortMoraleResilience.length - 1, Math.round(fortLevel)));
  return 1 - (cfg.fortMoraleResilience[idx] ?? 0);
}
