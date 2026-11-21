/**
 * Units (GDD § الجيش والوحدات). Stats are first-pass values for the battle simulator (M1 step 7).
 * `speed` is relative: 1 = normal infantry pace. An army moves at its slowest unit's speed.
 */
import type { BuildingId } from './buildings.ts';
import type { ResourceCost, ResourceId } from './resources.ts';

export const UNIT_IDS = [
  'spearman',
  'swordsman',
  'archer',
  'knight',
  'digger',
  'catapult',
  'ram',
  'ladders',
] as const;
export type UnitId = (typeof UNIT_IDS)[number];

export type UnitClass = 'infantry' | 'ranged' | 'cavalry' | 'siege' | 'support';
export type StructureTarget = 'walls' | 'low_walls' | 'towers' | 'gates' | 'moat';

export interface UnitDef {
  readonly id: UnitId;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly class: UnitClass;
  readonly trainedAt: BuildingId;
  readonly cost: ResourceCost;
  readonly trainSeconds: number;
  /** Population each unit takes out of the workforce. */
  readonly populationCost: number;
  /**
   * Per unit per hour inside own territory. Resources in ARMY_ABROAD_UPKEEP_RESOURCES are multiplied by
   * ARMY_ABROAD_UPKEEP_MULTIPLIER outside it.
   */
  readonly upkeepPerHour: ResourceCost;
  readonly attack: number;
  readonly defence: number;
  readonly hp: number;
  readonly speed: number;
  /** Units this one deals COUNTER_DAMAGE_MULTIPLIER damage to. Copied from the GDD table. */
  readonly strongAgainst: readonly UnitId[];
  /** Units that counter this one. Copied from the GDD table; not forced to mirror `strongAgainst`. */
  readonly weakAgainst: readonly UnitId[];
  /** Structures this unit is built to break or get past. */
  readonly structureTargets: readonly StructureTarget[];
  readonly canClimbWalls: boolean;
  /** Multiplier when defending from a wall or tower. */
  readonly onWallMultiplier: number;
  readonly milestone: 1 | 2;
}

export const COUNTER_DAMAGE_MULTIPLIER = 1.5;
export const ARMY_ABROAD_UPKEEP_MULTIPLIER = 1.35;
/**
 * What the abroad surcharge applies to. GDD: an army outside your land "eats double". Pay (gold) does not
 * double, because a soldier's salary is the same wherever he stands (round 2 retune, docs/decisions.md).
 */
export const ARMY_ABROAD_UPKEEP_RESOURCES: readonly ResourceId[] = ['food'];
/** Share of an army lost per hour while its kingdom is out of food (GDD: 5%). */
export const STARVATION_LOSS_PER_HOUR = 0.05;

const INFANTRY = ['spearman', 'swordsman', 'digger'] as const;

export const UNITS: Readonly<Record<UnitId, UnitDef>> = {
  spearman: {
    id: 'spearman',
    nameAr: 'حامل رمح',
    nameEn: 'Spearman',
    class: 'infantry',
    trainedAt: 'barracks',
    cost: { wood: 20, food: 30 },
    trainSeconds: 60,
    populationCost: 1,
    upkeepPerHour: { food: 1 },
    attack: 8,
    defence: 10,
    hp: 50,
    speed: 1,
    strongAgainst: ['knight'],
    weakAgainst: ['archer', 'swordsman'],
    structureTargets: [],
    canClimbWalls: true,
    onWallMultiplier: 1,
    milestone: 1,
  },
  swordsman: {
    id: 'swordsman',
    nameAr: 'سياف',
    nameEn: 'Swordsman',
    class: 'infantry',
    trainedAt: 'barracks',
    cost: { iron: 30, gold: 20 },
    trainSeconds: 180,
    populationCost: 1,
    upkeepPerHour: { food: 1, gold: 0.5 },
    attack: 16,
    defence: 14,
    hp: 70,
    speed: 0.8,
    strongAgainst: [...INFANTRY],
    weakAgainst: ['knight'],
    structureTargets: [],
    canClimbWalls: true,
    onWallMultiplier: 1,
    milestone: 1,
  },
  archer: {
    id: 'archer',
    nameAr: 'رامي',
    nameEn: 'Archer',
    class: 'ranged',
    trainedAt: 'archery_range',
    cost: { wood: 40 },
    trainSeconds: 120,
    populationCost: 1,
    upkeepPerHour: { food: 1, gold: 0.25 },
    attack: 12,
    defence: 5,
    hp: 40,
    speed: 1,
    strongAgainst: [...INFANTRY],
    weakAgainst: ['knight'],
    structureTargets: [],
    canClimbWalls: true,
    onWallMultiplier: 1.75,
    milestone: 1,
  },
  knight: {
    id: 'knight',
    nameAr: 'فارس',
    nameEn: 'Knight',
    class: 'cavalry',
    trainedAt: 'stable',
    cost: { horses: 1, iron: 40 },
    trainSeconds: 300,
    populationCost: 1,
    upkeepPerHour: { food: 2, gold: 0.5 },
    attack: 18,
    defence: 12,
    hp: 90,
    speed: 1.6,
    strongAgainst: ['archer', 'catapult', 'ram', 'ladders'],
    weakAgainst: ['spearman'],
    structureTargets: [],
    canClimbWalls: false,
    onWallMultiplier: 1,
    milestone: 2,
  },
  digger: {
    id: 'digger',
    nameAr: 'حفّار',
    nameEn: 'Digger',
    class: 'support',
    trainedAt: 'barracks',
    cost: { food: 25 },
    trainSeconds: 45,
    populationCost: 1,
    upkeepPerHour: { food: 1 },
    attack: 1,
    defence: 2,
    hp: 30,
    speed: 1,
    strongAgainst: [],
    weakAgainst: ['spearman', 'swordsman', 'archer', 'knight'],
    structureTargets: ['moat'],
    canClimbWalls: false,
    onWallMultiplier: 1,
    milestone: 2,
  },
  catapult: {
    id: 'catapult',
    nameAr: 'منجنيق',
    nameEn: 'Catapult',
    class: 'siege',
    trainedAt: 'siege_workshop',
    cost: { wood: 150, stone: 100 },
    trainSeconds: 900,
    populationCost: 4,
    upkeepPerHour: { food: 2, gold: 1 },
    attack: 40,
    defence: 2,
    hp: 120,
    speed: 0.4,
    strongAgainst: [],
    weakAgainst: ['knight'],
    structureTargets: ['walls', 'low_walls', 'towers'],
    canClimbWalls: false,
    onWallMultiplier: 1,
    milestone: 2,
  },
  ram: {
    id: 'ram',
    nameAr: 'كبش',
    nameEn: 'Battering ram',
    class: 'siege',
    trainedAt: 'siege_workshop',
    cost: { wood: 120, iron: 40 },
    trainSeconds: 600,
    populationCost: 4,
    upkeepPerHour: { food: 2, gold: 0.5 },
    attack: 30,
    defence: 8,
    hp: 160,
    speed: 0.6,
    strongAgainst: [],
    weakAgainst: ['archer'],
    structureTargets: ['gates'],
    canClimbWalls: false,
    onWallMultiplier: 1,
    milestone: 2,
  },
  ladders: {
    id: 'ladders',
    nameAr: 'سلالم',
    nameEn: 'Ladders',
    class: 'siege',
    trainedAt: 'siege_workshop',
    cost: { wood: 60 },
    trainSeconds: 240,
    populationCost: 2,
    upkeepPerHour: { food: 1 },
    attack: 0,
    defence: 4,
    hp: 60,
    speed: 0.9,
    strongAgainst: [],
    weakAgainst: [],
    structureTargets: ['low_walls'],
    canClimbWalls: false,
    onWallMultiplier: 1,
    milestone: 2,
  },
};
