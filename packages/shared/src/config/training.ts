/**
 * v2 training, garrison and upkeep (GDD §5, §7). First-pass balance values; logic lives in `training/*.ts`.
 * Units are the five of the v2 sim (`SIM_UNITS`) plus Combat V2 `catapult` and Combat V3 `cavalry` (`ALL_SIM_UNITS`).
 */
import type { SimUnit } from './battleSim.ts';
import type { StockAmounts, StockCost } from './economy.ts';
import { V6_TRAIN, V6_UNIT_NAMES, type StoredUnitId, type V6Unit } from './v6Units.ts';

export interface TrainUnitDef {
  readonly id: StoredUnitId;
  readonly nameAr: string;
  /** Plural, for counts ("30 رماحة"). */
  readonly pluralAr: string;
  /** Cost of one soldier. */
  readonly cost: StockCost;
  /** Seconds to train one soldier at barracks level 1. A batch takes count × this × the level's speed factor. */
  readonly seconds: number;
  /** Barracks level that unlocks it. */
  readonly unlockLevel: number;
  /** Per soldier per hour while standing on own land. Food doubles abroad (`TRAIN_ABROAD_FOOD_MULTIPLIER`). */
  readonly upkeep: { readonly food: number; readonly gold: number };
}

function v6Def(id: V6Unit): TrainUnitDef {
  const d = V6_TRAIN[id];
  const n = V6_UNIT_NAMES[id];
  return { id, nameAr: n.nameAr, pluralAr: n.pluralAr, ...d };
}

export const TRAIN_UNITS: Readonly<Record<SimUnit, TrainUnitDef>> = {
  levy: {
    id: 'levy',
    nameAr: 'حشد',
    pluralAr: 'حشد',
    cost: { food: 12, wood: 6 },
    seconds: 20,
    unlockLevel: 1,
    upkeep: { food: 0.3, gold: 0 },
  },
  spearman: {
    id: 'spearman',
    nameAr: 'رماحة',
    pluralAr: 'رماحة',
    cost: { food: 18, wood: 15, iron: 4 },
    seconds: 45,
    unlockLevel: 1,
    upkeep: { food: 0.6, gold: 0.15 },
  },
  swordsman: {
    id: 'swordsman',
    nameAr: 'سيّاف',
    pluralAr: 'سيافة',
    cost: { food: 18, iron: 10 },
    seconds: 50,
    unlockLevel: 1,
    upkeep: { food: 0.6, gold: 0.15 },
  },
  archer: {
    id: 'archer',
    nameAr: 'رامي',
    pluralAr: 'رماة',
    cost: { food: 15, wood: 20, iron: 3 },
    seconds: 50,
    unlockLevel: 1,
    upkeep: { food: 0.6, gold: 0.15 },
  },
  /**
   * Combat V2+ seasons only (`planTrain` refuses it elsewhere). A squad is 5 men (`FORMATION.squadMaxByUnit`);
   * 5 catapults cost food 175, wood 300, iron 90, gold 50 and take 750 s at barracks L1.
   */
  catapult: {
    id: 'catapult',
    nameAr: 'منجنيق',
    pluralAr: 'مجانيق',
    cost: { food: 35, wood: 60, iron: 18, gold: 10 },
    seconds: 150,
    unlockLevel: 2,
    upkeep: { food: 1.8, gold: 0.45 },
  },
  healer: {
    id: 'healer',
    nameAr: 'حكيم',
    pluralAr: 'حكماء',
    cost: { food: 25, wood: 12, gold: 12 },
    seconds: 90,
    unlockLevel: 2,
    upkeep: { food: 0.6, gold: 0.3 },
  },
  /** Combat V3+ seasons only (`planTrain` refuses it elsewhere). */
  cavalry: {
    id: 'cavalry',
    nameAr: 'فارس',
    pluralAr: 'فرسان',
    cost: { food: 28, iron: 15, gold: 12 },
    seconds: 100,
    unlockLevel: 2,
    upkeep: { food: 1.2, gold: 0.45 },
  },
};

/** All seven V6 types as train defs (use this, not `TRAIN_UNITS`, in a `combatV6` season). */
export const V6_TRAIN_UNITS: Readonly<Record<V6Unit, TrainUnitDef>> = {
  shieldbearer: v6Def('shieldbearer'),
  swordsman: v6Def('swordsman'),
  halberdier: v6Def('halberdier'),
  cavalry: v6Def('cavalry'),
  archer: v6Def('archer'),
  sapper: v6Def('sapper'),
  hakim: v6Def('hakim'),
};

export interface BarracksLevelDef {
  /** Most soldiers in one batch. */
  readonly maxBatch: number;
  /** Multiplies training time (lower = faster). */
  readonly speedFactor: number;
}

/** Barracks level 1..3 (`SLOT_BUILDING_DEFS.barracks`) for legacy tests. */
export const BARRACKS_LEVELS: readonly BarracksLevelDef[] = [
  { maxBatch: 20, speedFactor: 1 },
  { maxBatch: 40, speedFactor: 0.8 },
  { maxBatch: 80, speedFactor: 0.6 },
];

/** Barracks level 1..3 for Tactical Ranks 100-man armies (owner decision 2026-12-21). */
export const V6_BARRACKS_LEVELS: readonly BarracksLevelDef[] = [
  { maxBatch: 25, speedFactor: 1 },
  { maxBatch: 50, speedFactor: 0.8 },
  { maxBatch: 100, speedFactor: 0.6 },
];

/** Batches that may wait behind the running one, per barracks (one running at a time). */
export const TRAIN_QUEUE_WAITING = 3;
/** Share of the price a cancel gives back: all of a waiting batch, half of a running one. */
export const TRAIN_REFUND = { queued: 1, inProgress: 0.5 } as const;

/** GDD §7: soldiers outside your own land eat double. Salary does not double. */
export const TRAIN_ABROAD_FOOD_MULTIPLIER = 2;
/** Share of each garrison stack lost per hour while the kingdom has no food (GDD §7: 5%). Applied by event. */
export const STARVATION_HOURLY_LOSS = 0.05;

/** GDD §7: while gold is 0 and wages go unpaid, every garrison stack and marching army loses this share per hour (min 1). Applied by event. */
export const DESERTION_HOURLY_LOSS = 0.02;
/** The player is warned (inbox + push) this long before gold is projected to hit 0. */
export const GOLD_WARNING_HOURS = 3;

/** GDD §8: a free militia of levy stands in every owned region whose garrison is smaller. It costs no upkeep and never marches. */
export const HOME_GUARD = { base: 40, perFortLevel: 12 } as const;

/** Moving troops between two own regions joined by a road (GDD §7). Troops are in neither garrison meanwhile. */
export const GARRISON_MOVE_MINUTES = 30;

export type UpkeepPerHour = Pick<StockAmounts, 'food' | 'gold'>;
