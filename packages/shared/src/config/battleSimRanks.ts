/**
 * Tactical Ranks combat simulator config (`sim_version: 13`, owner decision 2026-12-21).
 * Up to 100v100 soldiers in 1–8 squads on a 400×540 vertical battlefield with 4 hybrid spatial terrains.
 * All balance numbers live here (Architecture Rule 7).
 */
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

export const BATTLE_SIM_RANKS = {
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
      shortRuleAr: 'شجر الجنبين يحمي من السهام ويعطّل الفرسان • هدّام +12%',
      up: ['swordsman'],
      down: ['archer', 'cavalry'],
      xMin: 0,
      xMax: 400,
      trees: { leftMax: 92, rightMin: 308 },
    },
    mountain: {
      id: 'mountain',
      nameAr: 'جبل',
      shortRuleAr: 'ممر ضيّق بين الجروف • مدى الرماة +15% • هدّام −10% سرعة',
      up: ['archer'],
      down: ['swordsman'],
      xMin: 60,
      xMax: 340,
    },
    river: {
      id: 'river',
      nameAr: 'نهر',
      shortRuleAr: 'مخاضة ناشفة بالنص • المية تبطّئ وتلغي الصدمة • صخر +10%',
      up: ['halberdier'],
      down: ['cavalry'],
      xMin: 0,
      xMax: 400,
      water: { yMin: 232, yMax: 308, fordMin: 126, fordMax: 274 },
    },
  } as Readonly<Record<V6xTerrain, RanksTerrainConfig>>,
} as const;

export type BattleSimRanksConfig = typeof BATTLE_SIM_RANKS;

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
