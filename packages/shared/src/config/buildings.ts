/**
 * Buildings (GDD § المملكة والمباني). Costs and times are first-pass values.
 *
 *   level N cost = baseCost × BUILD_COST_GROWTH^(N-1), rounded to the nearest 5
 *   level N time = baseBuildSeconds × BUILD_TIME_GROWTH^(N-1), rounded to the second
 *   level N rate = ratePerHourAtLevel1 × PRODUCTION_GROWTH^(N-1)
 *
 * With base 120 s, level 1 takes 2 minutes and level 10 about 8 hours, as the GDD asks.
 */
import { REGION_DEFENCE } from './regionField.ts';
import type { ResourceCost, ResourceId } from './resources.ts';
import type { TerrainId } from './terrain.ts';

export const BUILDING_IDS = [
  'castle',
  'houses',
  'storehouse',
  'granary',
  'farm',
  'woodcutter',
  'quarry',
  'mine',
  'stud_farm',
  'barracks',
  'archery_range',
  'stable',
  'siege_workshop',
  'blacksmith',
  'healer',
  'watchtower',
  'fort',
  'market',
  'embassy',
  'spy_den',
  'hero_hall',
] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];

/** `capital`: only in the capital region. `region`: only outside it. `any`: either. */
export type BuildingLocation = 'capital' | 'region' | 'any';

export interface ProductionRule {
  readonly terrain: TerrainId;
  readonly resource: ResourceId;
  /** Units per hour at level 1. */
  readonly ratePerHourAtLevel1: number;
  /** Mountains only yield iron when the region is flagged `has_iron`. */
  readonly requiresIron?: boolean;
}

export interface BuildingEffects {
  /** Added to the kingdom's max population per level. */
  readonly populationCapPerLevel?: number;
  /** Added to the storage-cap floor of `storesResources` per level. */
  readonly storageFloorPerLevel?: number;
  /** Share of `storesResources` stock that cannot be plundered, per level (capped by MAX_PROTECTED_SHARE). */
  readonly protectedSharePerLevel?: number;
  readonly storesResources?: readonly ResourceId[];
  /** Gold per hour per level paid by the people who live here (GDD: taxes are a gold source). */
  readonly goldPerLevel?: number;
}

export interface BuildingDef {
  readonly id: BuildingId;
  readonly nameAr: string;
  readonly nameEn: string;
  readonly location: BuildingLocation;
  readonly maxLevel: number;
  /** Every building except the castle is capped at the castle's level. */
  readonly cappedByCastle: boolean;
  readonly baseCost: ResourceCost;
  readonly baseBuildSeconds: number;
  /** Production buildings only: the rule matching the region's terrain applies. */
  readonly production?: readonly ProductionRule[];
  readonly effects?: BuildingEffects;
  /** First milestone in which the building does anything. Config exists early so the balance sheet is whole. */
  readonly milestone: 1 | 2 | 3;
}

export const BUILD_COST_GROWTH = 1.6;
export const BUILD_TIME_GROWTH = 1.84;
export const PRODUCTION_GROWTH = 1.3;
export const MAX_PROTECTED_SHARE = 0.5;

/** GDD § إيقاع اللعب: two builds run at once, three more can wait in the queue. */
export const BUILD_SLOTS = 2;
export const BUILD_QUEUE_LENGTH = 3;

const FARM_RATE = 50;
/** Round 2 retune: houses bring tax gold, so a standing army can be paid without selling stock. */
export const HOUSES_TAX_GOLD_PER_LEVEL = 5;
const CASTLE_CAPPED = { maxLevel: 10, cappedByCastle: true } as const;

export const BUILDINGS: Readonly<Record<BuildingId, BuildingDef>> = {
  castle: {
    id: 'castle',
    nameAr: 'القلعة',
    nameEn: 'Castle',
    location: 'capital',
    maxLevel: 10,
    cappedByCastle: false,
    baseCost: { wood: 200, stone: 200, gold: 100 },
    baseBuildSeconds: 120,
    milestone: 1,
  },
  houses: {
    id: 'houses',
    nameAr: 'بيوت',
    nameEn: 'Houses',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 80, stone: 20 },
    baseBuildSeconds: 90,
    effects: { populationCapPerLevel: 50, goldPerLevel: HOUSES_TAX_GOLD_PER_LEVEL },
    milestone: 1,
  },
  storehouse: {
    id: 'storehouse',
    nameAr: 'مخزن',
    nameEn: 'Storehouse',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 120, stone: 40 },
    baseBuildSeconds: 90,
    effects: {
      storageFloorPerLevel: 500,
      protectedSharePerLevel: 0.04,
      storesResources: ['wood', 'stone', 'iron', 'gold', 'horses'],
    },
    milestone: 1,
  },
  granary: {
    id: 'granary',
    nameAr: 'صومعة',
    nameEn: 'Granary',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 120, stone: 20 },
    baseBuildSeconds: 90,
    effects: { storageFloorPerLevel: 500, protectedSharePerLevel: 0.04, storesResources: ['food'] },
    milestone: 1,
  },
  farm: {
    id: 'farm',
    nameAr: 'مزرعة',
    nameEn: 'Farm',
    location: 'any',
    ...CASTLE_CAPPED,
    baseCost: { wood: 60, food: 20 },
    baseBuildSeconds: 60,
    production: [
      { terrain: 'plains', resource: 'food', ratePerHourAtLevel1: FARM_RATE },
      // GDD: riverbanks give double food.
      { terrain: 'river', resource: 'food', ratePerHourAtLevel1: FARM_RATE * 2 },
    ],
    milestone: 1,
  },
  woodcutter: {
    id: 'woodcutter',
    nameAr: 'حطّاب',
    nameEn: 'Woodcutter',
    location: 'any',
    ...CASTLE_CAPPED,
    baseCost: { wood: 40, food: 40 },
    baseBuildSeconds: 60,
    production: [{ terrain: 'forest', resource: 'wood', ratePerHourAtLevel1: 40 }],
    milestone: 1,
  },
  quarry: {
    id: 'quarry',
    nameAr: 'محجر',
    nameEn: 'Quarry',
    location: 'any',
    ...CASTLE_CAPPED,
    baseCost: { wood: 80, food: 40 },
    baseBuildSeconds: 75,
    production: [{ terrain: 'mountain', resource: 'stone', ratePerHourAtLevel1: 30 }],
    milestone: 1,
  },
  mine: {
    id: 'mine',
    nameAr: 'منجم',
    nameEn: 'Mine',
    location: 'any',
    ...CASTLE_CAPPED,
    baseCost: { wood: 100, stone: 40, food: 40 },
    baseBuildSeconds: 90,
    production: [
      { terrain: 'mountain', resource: 'iron', ratePerHourAtLevel1: 15, requiresIron: true },
      { terrain: 'gold_mine', resource: 'gold', ratePerHourAtLevel1: 25 },
    ],
    milestone: 1,
  },
  stud_farm: {
    id: 'stud_farm',
    nameAr: 'مربط خيل',
    nameEn: 'Stud farm',
    location: 'region',
    ...CASTLE_CAPPED,
    baseCost: { wood: 100, food: 80 },
    baseBuildSeconds: 90,
    production: [{ terrain: 'pasture', resource: 'horses', ratePerHourAtLevel1: 2 }],
    milestone: 2,
  },
  barracks: {
    id: 'barracks',
    nameAr: 'ثكنة',
    nameEn: 'Barracks',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 150, stone: 60 },
    baseBuildSeconds: 120,
    milestone: 1,
  },
  archery_range: {
    id: 'archery_range',
    nameAr: 'ميدان رماية',
    nameEn: 'Archery range',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 180, stone: 40 },
    baseBuildSeconds: 120,
    milestone: 1,
  },
  stable: {
    id: 'stable',
    nameAr: 'إسطبل',
    nameEn: 'Stable',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 200, stone: 80, iron: 40 },
    baseBuildSeconds: 150,
    milestone: 2,
  },
  siege_workshop: {
    id: 'siege_workshop',
    nameAr: 'ورشة حصار',
    nameEn: 'Siege workshop',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 250, stone: 100, iron: 50 },
    baseBuildSeconds: 180,
    milestone: 2,
  },
  blacksmith: {
    id: 'blacksmith',
    nameAr: 'الحداد',
    nameEn: 'Blacksmith',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 150, stone: 100, iron: 60 },
    baseBuildSeconds: 150,
    milestone: 1,
  },
  healer: {
    id: 'healer',
    nameAr: 'المعالج',
    nameEn: 'Healer',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 120, food: 120, gold: 60 },
    baseBuildSeconds: 120,
    milestone: 2,
  },
  watchtower: {
    id: 'watchtower',
    nameAr: 'برج مراقبة',
    nameEn: 'Watchtower',
    location: 'any',
    ...CASTLE_CAPPED,
    baseCost: { wood: 100, stone: 60 },
    baseBuildSeconds: 90,
    milestone: 2,
  },
  fort: {
    id: 'fort',
    nameAr: 'حصن',
    nameEn: 'Fort',
    location: 'region',
    maxLevel: REGION_DEFENCE.fort.stoneLevel,
    cappedByCastle: false,
    baseCost: { wood: 120, stone: 150 },
    baseBuildSeconds: 120,
    milestone: 1,
  },
  market: {
    id: 'market',
    nameAr: 'السوق',
    nameEn: 'Market',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 150, stone: 50, gold: 50 },
    baseBuildSeconds: 120,
    milestone: 3,
  },
  embassy: {
    id: 'embassy',
    nameAr: 'السفارة',
    nameEn: 'Embassy',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 120, stone: 80, gold: 80 },
    baseBuildSeconds: 120,
    milestone: 2,
  },
  spy_den: {
    id: 'spy_den',
    nameAr: 'وكر الجواسيس',
    nameEn: 'Spy den',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 100, stone: 60, gold: 100 },
    baseBuildSeconds: 120,
    milestone: 3,
  },
  hero_hall: {
    id: 'hero_hall',
    nameAr: 'قاعة الأبطال',
    nameEn: 'Hero hall',
    location: 'capital',
    ...CASTLE_CAPPED,
    baseCost: { wood: 200, stone: 150, gold: 100 },
    baseBuildSeconds: 150,
    milestone: 3,
  },
};
