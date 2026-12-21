/**
 * Combat unit vocabulary, training and per-type upgrade numbers (`combatV6` / Tactical Ranks `sim_version: 13`).
 *
 * Economy scaling (owner decision 2026-12-21): distributes the previous 12-fighter total cost, training time,
 * and hourly upkeep across 100 soldiers (`÷ ~8.3` per soldier) so weaker kingdoms can refill a 100-man army
 * easily while upgrades (`+5%` per level, 1 → 4) and tactics decide battles.
 */
import { ALL_SIM_UNITS } from './battleSim.ts';
import { V6X_TYPES, type V6xType } from './battleSimHex.ts';
import type { StockCost } from './economy.ts';

/** The seven active unit types. Same strings as `V6X_TYPES`. */
export const V6_UNITS = V6X_TYPES;
export type V6Unit = V6xType;
/** Ids that only exist in the active 7-character roster. */
export const V6_ONLY_UNITS = ['shieldbearer', 'halberdier', 'sapper', 'hakim'] as const;
/**
 * Every unit id the database may hold or a command may name.
 */
export const ALL_STORED_UNITS = [...ALL_SIM_UNITS, ...V6_ONLY_UNITS] as const;
export type StoredUnitId = (typeof ALL_STORED_UNITS)[number];
export const isStoredUnitId = (s: unknown): s is StoredUnitId =>
  (ALL_STORED_UNITS as readonly unknown[]).includes(s);

export const isV6Unit = (s: unknown): s is V6Unit => (V6_UNITS as readonly unknown[]).includes(s);

/**
 * The one place that maps id to Arabic name and art id (art ids from `docs/characters/`).
 * `swordsman` = Axe (هدّام), `halberdier` = Spear (صخر), `sapper` = Naffat (شعلة).
 */
export const V6_UNIT_NAMES: Readonly<
  Record<V6Unit, { nameAr: string; pluralAr: string; character: string; art: string }>
> = {
  shieldbearer: {
    nameAr: 'حامل الترس',
    pluralAr: 'حاملين الترس',
    character: 'Shieldbearer',
    art: 'shieldbearer',
  },
  swordsman: { nameAr: 'هدّام', pluralAr: 'هدّامين', character: 'Axe', art: 'axeman' },
  halberdier: { nameAr: 'صخر', pluralAr: 'صخور', character: 'Spear', art: 'spearman' },
  cavalry: { nameAr: 'برق', pluralAr: 'برق', character: 'Cavalry', art: 'cavalry' },
  archer: { nameAr: 'وتر', pluralAr: 'أوتار', character: 'Archer', art: 'archer' },
  sapper: { nameAr: 'شعلة', pluralAr: 'شعل', character: 'Naffat', art: 'naffat' },
  hakim: { nameAr: 'بلسم', pluralAr: 'بلاسم', character: 'Hakim', art: 'hakim' },
};

export interface V6TrainDef {
  readonly cost: StockCost;
  /** Seconds to train one soldier at barracks level 1 (batch = count × this × the level's speed factor). */
  readonly seconds: number;
  /** Barracks level that unlocks it. Every type is open from level 1 so a weak player can fill 100 soldiers. */
  readonly unlockLevel: number;
  readonly upkeep: { readonly food: number; readonly gold: number };
}

/** Fast batch presets for mobile training UI (owner decision 2026-12-21). */
export const V6_TRAIN_BATCH_PRESETS = [5, 10, 25, 50] as const;

/**
 * Per-soldier training cost, time, and upkeep scaled for 100-soldier armies (owner decision 2026-12-21).
 * A balanced 100-man army (40 shield, 10 spear, 20 cav, 30 bow) costs ~190 food, 110 wood, 40 iron, 20 gold,
 * trains in ~220s at ×1 (~73s in a 7d season), and eats ~6.0 food/hr + 1.46 gold/hr.
 * Basic units (shieldbearer, swordsman, halberdier, archer) remain gold-free to recruit (GDD §5).
 */
export const V6_TRAIN: Readonly<Record<V6Unit, V6TrainDef>> = {
  shieldbearer: {
    cost: { food: 2, wood: 1 },
    seconds: 2,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.012 },
  },
  swordsman: {
    cost: { food: 2, iron: 1 },
    seconds: 2,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.012 },
  },
  halberdier: {
    cost: { food: 2, wood: 1 },
    seconds: 2,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.012 },
  },
  cavalry: {
    cost: { food: 3, iron: 2, gold: 1 },
    seconds: 3,
    unlockLevel: 1,
    upkeep: { food: 0.1, gold: 0.025 },
  },
  archer: {
    cost: { food: 1, wood: 2 },
    seconds: 2,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.012 },
  },
  sapper: {
    cost: { food: 2, wood: 1, gold: 1 },
    seconds: 2.5,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.018 },
  },
  hakim: {
    cost: { food: 2, wood: 1, gold: 1 },
    seconds: 3,
    unlockLevel: 1,
    upkeep: { food: 0.05, gold: 0.025 },
  },
};

/** Kingdom-wide level per type: 1..4 (+5% HP & damage/heal per level in Tactical Ranks). */
export const V6_LEVELS = { min: 1, max: 4 } as const;
export const V6_START_LEVEL = 1;

export interface V6UpgradeDef {
  /** Cost of the first step (level 1 → 2). Later steps multiply it by `V6_UPGRADE_STEPS`. */
  readonly cost: StockCost;
  /** Seconds of the first step. */
  readonly seconds: number;
}

/** Step multipliers for 1→2, 2→3, 3→4 on both cost and time. */
export const V6_UPGRADE_STEPS: readonly { readonly cost: number; readonly time: number }[] = [
  { cost: 1, time: 1 },
  { cost: 2, time: 2 },
  { cost: 4, time: 4 },
];

/** 1→2 costs about one full army's recruitment; one upgrade runs at a time per kingdom. */
export const V6_UPGRADES: Readonly<Record<V6Unit, V6UpgradeDef>> = {
  shieldbearer: { cost: { food: 120, wood: 60, iron: 60 }, seconds: 1800 },
  swordsman: { cost: { food: 120, iron: 90 }, seconds: 1800 },
  halberdier: { cost: { food: 120, wood: 80, iron: 50 }, seconds: 1800 },
  cavalry: { cost: { food: 160, iron: 100, gold: 60 }, seconds: 2700 },
  archer: { cost: { food: 100, wood: 110, iron: 40 }, seconds: 1800 },
  sapper: { cost: { food: 130, wood: 80, gold: 60 }, seconds: 2400 },
  hakim: { cost: { food: 130, wood: 70, gold: 80 }, seconds: 2700 },
};
