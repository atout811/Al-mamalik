/**
 * Fortifications (GDD § الدفاع والتحصينات). First-pass balance values; logic never hard-codes them.
 * Every piece fills exactly one cell of the 20×20 capital grid.
 */
import type { ResourceCost } from './resources.ts';

export const FORT_KINDS = ['wall_wood', 'wall_stone', 'gate', 'tower', 'moat', 'spikes', 'oil'] as const;
export type FortKind = (typeof FORT_KINDS)[number];

export type FortLimitGroup = 'wall' | 'gate' | 'tower' | 'moat' | 'trap';

export interface FortDef {
  readonly id: FortKind;
  readonly nameAr: string;
  readonly cost: ResourceCost;
  /** Build time per piece; a batch takes FORT_BATCH_BASE_SECONDS plus the sum. */
  readonly buildSeconds: number;
  /** Starting HP (the battle sim of M2 step 4 reads it; 0 = cannot be hit). */
  readonly hp: number;
  /** Must touch (orthogonally) one of these kinds in the final layout, so pieces "snap together". */
  readonly snapTo?: readonly FortKind[];
  /** Upgrade: may be placed over an existing piece of this kind instead of an empty cell. */
  readonly replaces?: FortKind;
  readonly limitGroup: FortLimitGroup;
}

export const FORTS: Readonly<Record<FortKind, FortDef>> = {
  wall_wood: {
    id: 'wall_wood',
    nameAr: 'سور خشب',
    cost: { wood: 8 },
    buildSeconds: 60,
    hp: 300,
    limitGroup: 'wall',
  },
  wall_stone: {
    id: 'wall_stone',
    nameAr: 'سور حجر',
    cost: { stone: 16 },
    buildSeconds: 150,
    hp: 900,
    replaces: 'wall_wood',
    limitGroup: 'wall',
  },
  gate: {
    id: 'gate',
    nameAr: 'بوابة',
    cost: { wood: 60, iron: 20 },
    buildSeconds: 300,
    hp: 400,
    snapTo: ['wall_wood', 'wall_stone'],
    limitGroup: 'gate',
  },
  tower: {
    id: 'tower',
    nameAr: 'برج',
    cost: { stone: 80, wood: 30 },
    buildSeconds: 420,
    hp: 700,
    snapTo: ['wall_wood', 'wall_stone', 'gate'],
    limitGroup: 'tower',
  },
  moat: {
    id: 'moat',
    nameAr: 'خندق',
    cost: { food: 10 },
    buildSeconds: 90,
    hp: 0,
    limitGroup: 'moat',
  },
  spikes: {
    id: 'spikes',
    nameAr: 'حفرة خوازيق',
    cost: { wood: 25 },
    buildSeconds: 90,
    hp: 0,
    limitGroup: 'trap',
  },
  oil: {
    id: 'oil',
    nameAr: 'زيت مغلي',
    cost: { wood: 20, gold: 25 },
    buildSeconds: 180,
    hp: 0,
    snapTo: ['gate'],
    limitGroup: 'trap',
  },
};

/** Pieces allowed per group = base + perCastleLevel × castle level. */
export const FORT_LIMITS: Readonly<Record<FortLimitGroup, { base: number; perCastleLevel: number }>> = {
  wall: { base: 60, perCastleLevel: 20 },
  gate: { base: 1, perCastleLevel: 1 },
  tower: { base: 4, perCastleLevel: 2 },
  moat: { base: 40, perCastleLevel: 20 },
  trap: { base: 6, perCastleLevel: 4 },
};

/** A batch takes FORT_BATCH_BASE_SECONDS + the pieces' times, never more than FORT_MAX_SECONDS. */
export const FORT_BATCH_BASE_SECONDS = 30;
export const FORT_MAX_SECONDS = 8 * 3600;
/** Most pieces one command may place or remove (keeps requests small). */
export const FORT_MAX_EDIT = 200;
/** Fortifications need the castle at this level. */
export const FORT_MIN_CASTLE_LEVEL = 1;

/** Presentation estimates in troop equivalents. These weights never affect combat. */
export const DEFENCE_ESTIMATE = {
  attackMargin: 1.25,
  wall_wood: 3,
  wall_stone: 7,
  gate: 4,
  tower: 12,
  moat: 2,
  spikes: 2,
  oil: 3,
} as const;
