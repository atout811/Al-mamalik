/**
 * Combat V6 unit vocabulary, training and per-type upgrade numbers (`combatV6` season flag).
 *
 * ALL NUMBERS BELOW ARE PROPOSALS awaiting Hesham's approval (step 2 of the V6 integration plan,
 * 2026-12-19). Combat balance numbers live in `battleSimV6x.ts` and are frozen; only the economy numbers here are new.
 */
import { ALL_SIM_UNITS } from './battleSim.ts';
import { V6X_TYPES, type V6xType } from './battleSimHex.ts';
import type { StockCost } from './economy.ts';

/** The seven V6 types, as unit ids. Same strings as `V6X_TYPES`. */
export const V6_UNITS = V6X_TYPES;
export type V6Unit = V6xType;
/** Ids that only exist in a `combatV6` season. The other three V6 types reuse old ids (different stats in V6). */
export const V6_ONLY_UNITS = ['shieldbearer', 'halberdier', 'sapper', 'hakim'] as const;
/**
 * Every unit id the database may hold or a command may name: the V2-V5 `ALL_SIM_UNITS` plus `V6_ONLY_UNITS`.
 * `SimUnit` stays the legacy set so the V2-V5 simulators never see a V6-only id.
 */
export const ALL_STORED_UNITS = [...ALL_SIM_UNITS, ...V6_ONLY_UNITS] as const;
export type StoredUnitId = (typeof ALL_STORED_UNITS)[number];
export const isStoredUnitId = (s: unknown): s is StoredUnitId =>
  (ALL_STORED_UNITS as readonly unknown[]).includes(s);

export const isV6Unit = (s: unknown): s is V6Unit => (V6_UNITS as readonly unknown[]).includes(s);

/**
 * The one place that maps id to Arabic name and art id (art ids from `docs/characters/`).
 * Ids follow `battleSimV6x.ts`; `swordsman` = Axe (هدّام), `halberdier` = Spear (صخر), `sapper` = Naffat (شعلة).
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
  /** Seconds to train one fighter at barracks level 1 (batch = count × this × the level's speed factor). */
  readonly seconds: number;
  /** Barracks level that unlocks it. Every V6 type is open from level 1 so a weak player can fill 12 slots. */
  readonly unlockLevel: number;
  readonly upkeep: { readonly food: number; readonly gold: number };
}

/** PROPOSED: cheap and fast. Costs sit near the old cheapest units (levy 12 food + 6 wood, 20 s). */
export const V6_TRAIN: Readonly<Record<V6Unit, V6TrainDef>> = {
  shieldbearer: {
    cost: { food: 14, wood: 6, iron: 4 },
    seconds: 12,
    unlockLevel: 1,
    upkeep: { food: 0.4, gold: 0.1 },
  },
  swordsman: { cost: { food: 14, iron: 8 }, seconds: 14, unlockLevel: 1, upkeep: { food: 0.4, gold: 0.1 } },
  halberdier: {
    cost: { food: 14, wood: 10, iron: 3 },
    seconds: 14,
    unlockLevel: 1,
    upkeep: { food: 0.4, gold: 0.1 },
  },
  cavalry: {
    cost: { food: 20, iron: 10, gold: 6 },
    seconds: 25,
    unlockLevel: 1,
    upkeep: { food: 0.8, gold: 0.2 },
  },
  archer: {
    cost: { food: 12, wood: 14, iron: 2 },
    seconds: 14,
    unlockLevel: 1,
    upkeep: { food: 0.4, gold: 0.1 },
  },
  sapper: {
    cost: { food: 16, wood: 10, gold: 6 },
    seconds: 20,
    unlockLevel: 1,
    upkeep: { food: 0.4, gold: 0.15 },
  },
  hakim: {
    cost: { food: 16, wood: 8, gold: 8 },
    seconds: 25,
    unlockLevel: 1,
    upkeep: { food: 0.4, gold: 0.2 },
  },
};

/** Kingdom-wide level per type: 1..4 (matches `BATTLE_SIM_V6X.levels`). A kingdom with no row is at `V6_START_LEVEL`. */
export const V6_LEVELS = { min: 1, max: 4 } as const;
/** PROPOSED: a new kingdom starts at 1 (the sim baseline is 2, so two upgrades reach the baseline). */
export const V6_START_LEVEL = 1;

export interface V6UpgradeDef {
  /** Cost of the first step (level 1 → 2). Later steps multiply it by `V6_UPGRADE_STEPS`. */
  readonly cost: StockCost;
  /** Seconds of the first step. */
  readonly seconds: number;
}

/** PROPOSED: step multipliers for 1→2, 2→3, 3→4 on both cost and time. */
export const V6_UPGRADE_STEPS: readonly { readonly cost: number; readonly time: number }[] = [
  { cost: 1, time: 1 },
  { cost: 2, time: 2 },
  { cost: 4, time: 4 },
];

/** PROPOSED. 1→2 costs about a dozen fighters' training; one upgrade runs at a time per kingdom. */
export const V6_UPGRADES: Readonly<Record<V6Unit, V6UpgradeDef>> = {
  shieldbearer: { cost: { food: 120, wood: 60, iron: 60 }, seconds: 1800 },
  swordsman: { cost: { food: 120, iron: 90 }, seconds: 1800 },
  halberdier: { cost: { food: 120, wood: 80, iron: 50 }, seconds: 1800 },
  cavalry: { cost: { food: 160, iron: 100, gold: 60 }, seconds: 2700 },
  archer: { cost: { food: 100, wood: 110, iron: 40 }, seconds: 1800 },
  sapper: { cost: { food: 130, wood: 80, gold: 60 }, seconds: 2400 },
  hakim: { cost: { food: 130, wood: 70, gold: 80 }, seconds: 2700 },
};
