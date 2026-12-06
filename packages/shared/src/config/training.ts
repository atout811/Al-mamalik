/**
 * v2 training, garrison and upkeep (GDD §5, §7). First-pass balance values; logic lives in `training/*.ts`.
 * Units are the five of the v2 sim (`SIM_UNITS`) plus Combat V2 `catapult` and Combat V3 `cavalry` (`ALL_SIM_UNITS`).
 */
import type { SimUnit } from './battleSim.ts';
import type { StockAmounts, StockCost } from './economy.ts';

export interface TrainUnitDef {
  readonly id: SimUnit;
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

export const TRAIN_UNITS: Readonly<Record<SimUnit, TrainUnitDef>> = {
  levy: {
    id: 'levy',
    nameAr: 'حشد',
    pluralAr: 'حشد',
    cost: { food: 20, wood: 10 },
    seconds: 20,
    unlockLevel: 1,
    upkeep: { food: 0.5, gold: 0 },
  },
  spearman: {
    id: 'spearman',
    nameAr: 'رماحة',
    pluralAr: 'رماحة',
    cost: { food: 30, wood: 25, iron: 5, gold: 5 },
    seconds: 45,
    unlockLevel: 1,
    upkeep: { food: 1, gold: 0.25 },
  },
  swordsman: {
    id: 'swordsman',
    nameAr: 'سيّاف',
    pluralAr: 'سيافة',
    cost: { food: 30, iron: 15, gold: 5 },
    seconds: 50,
    unlockLevel: 1,
    upkeep: { food: 1, gold: 0.25 },
  },
  archer: {
    id: 'archer',
    nameAr: 'رامي',
    pluralAr: 'رماة',
    cost: { food: 25, wood: 35, iron: 5, gold: 5 },
    seconds: 50,
    unlockLevel: 1,
    upkeep: { food: 1, gold: 0.25 },
  },
  /**
   * Combat V2 seasons only (`planTrain` refuses it elsewhere). A squad is 5 men (`FORMATION.squadMaxByUnit`);
   * 5 catapults cost about the same as the 15-man archer squad (batch of 5: food 300, wood 500, iron 150, gold 75
   * against 375/525/75/75), take the same barracks time (750 s) and the same upkeep (food 15, gold 3.75 per hour).
   */
  catapult: {
    id: 'catapult',
    nameAr: 'منجنيق',
    pluralAr: 'مجانيق',
    cost: { food: 60, wood: 100, iron: 30, gold: 15 },
    seconds: 150,
    unlockLevel: 2,
    upkeep: { food: 3, gold: 0.75 },
  },
  healer: {
    id: 'healer',
    nameAr: 'حكيم',
    pluralAr: 'حكماء',
    cost: { food: 40, wood: 20, gold: 20 },
    seconds: 90,
    unlockLevel: 2,
    upkeep: { food: 1, gold: 0.5 },
  },
  /** Combat V3 seasons only (`planTrain` refuses it elsewhere). */
  cavalry: {
    id: 'cavalry',
    nameAr: 'فارس',
    pluralAr: 'فرسان',
    cost: { food: 45, iron: 25, gold: 20 },
    seconds: 100,
    unlockLevel: 2,
    upkeep: { food: 2, gold: 0.75 },
  },
};

export interface BarracksLevelDef {
  /** Most soldiers in one batch. */
  readonly maxBatch: number;
  /** Multiplies training time (lower = faster). */
  readonly speedFactor: number;
}

/** Barracks level 1..3 (`SLOT_BUILDING_DEFS.barracks`). */
export const BARRACKS_LEVELS: readonly BarracksLevelDef[] = [
  { maxBatch: 20, speedFactor: 1 },
  { maxBatch: 40, speedFactor: 0.8 },
  { maxBatch: 80, speedFactor: 0.6 },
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
