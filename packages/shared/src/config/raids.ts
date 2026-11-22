/**
 * Attack goals, damage and repair (M5 step 8). First-pass values: change here, never in the logic.
 * The battle sim itself is untouched; a goal only decides what a won fight does afterwards.
 */
import type { ResourceCost, ResourceId } from './resources.ts';

export const ATTACK_GOALS = ['capture', 'plunder', 'burn', 'siege'] as const;
export type AttackGoal = (typeof ATTACK_GOALS)[number];

export const GOAL_NAMES_AR: Readonly<Record<AttackGoal, string>> = {
  capture: 'احتلال',
  plunder: 'نهب',
  burn: 'حرق',
  siege: 'حصار',
};

export const WAR_CARD = {
  oddsSteps: [
    { at: 0.9, label: 'مضمونة تقريباً' },
    { at: 0.65, label: 'كويسة' },
    { at: 0.35, label: 'متقاربة' },
    { at: 0, label: 'ضعيفة' },
    { at: 0, label: 'خسارة أكيدة' },
  ],
  holdToConfirmMs: 800,
  enoughStepShare: 0.1,
  enoughTarget: 'كويسة',
} as const;

/** What a won plunder carries off: a share of each stored resource, never the whole stock. */
export const PLUNDER = {
  /** Share of the stock taken from a capital's storehouse. */
  capitalShare: 0.2,
  /** A capital keeps its stores safe for this long after a successful plunder. */
  capitalProtectionHours: 12,
  /** Share of the stock taken when the plunder hits an ordinary region. */
  regionShare: 0.1,
  /** The owner always keeps at least this many hours of production (rule 3: a raid never empties you). */
  keepHours: 3,
  /** A plunder cannot carry more than this many troops × per-head load. */
  loadPerTroop: 12,
  /** Resources a plunder can take. Horses stay home. */
  resources: ['wood', 'stone', 'iron', 'food', 'gold'] as readonly ResourceId[],
} as const;

/** Damage levels of a building or a site. */
export const DAMAGE_LEVELS = [0, 1, 2] as const;
export type DamageLevel = (typeof DAMAGE_LEVELS)[number];

export const BURN = {
  /** Survivors at or above this share of the army when the fight ends burn the target to the ground (level 2). */
  fullShare: 0.5,
  /** A burned site also stands idle this long, like a raided one. */
  siteIdleHours: 8,
} as const;

export const DAMAGE = {
  /** Output factor by damage level (index = level). Never zero: the capital keeps a minimum output (rule 3). */
  outputFactor: [1, 0.6, 0.3] as readonly number[],
  /** The whole capital never drops below this share of what it would make undamaged. */
  capitalMinShare: 0.3,
  nameAr: ['سليم', 'متضرر', 'محروق'] as readonly string[],
} as const;

export const REPAIR = {
  /** Cost per level of damage, for buildings and sites (stone and wood). */
  cost: { stone: 40, wood: 30 } as ResourceCost,
  /** Fortification pieces: cost per 10% of max hp lost, wall and gate. */
  fortCostPerTenth: { stone: 12, wood: 6 } as ResourceCost,
  /** Rule 4: kingdoms in the bottom group (catch-up) pay this share. */
  bottomGroupCostShare: 0.5,
  /** Hours of work per damage level, including during the night truce. */
  hoursPerLevel: 2,
  /** Fortifications: hours per 10% of max hp lost, with a floor. */
  fortHoursPerTenth: 0.5,
  minHours: 1,
  /** Bottom group builds faster too, like CATCH_UP.buildTimeFactor. */
  bottomGroupTimeShare: 0.75,
} as const;
