/**
 * v2 economy and building (GDD §5, §6): production per site, build costs and times, the stockpile cap and
 * the build queue. All numbers are first-pass balance values; logic lives in `economy/*.ts`.
 */
import type { MapSiteKind } from './mapgen.ts';

/** The five stockpiled resources of v2 (GDD §5). The kingdom row has one lazy column set per resource. */
export const STOCK_RESOURCES = ['food', 'wood', 'stone', 'iron', 'gold'] as const;
export type StockResource = (typeof STOCK_RESOURCES)[number];
export type StockAmounts = Readonly<Record<StockResource, number>>;
export type StockCost = Readonly<Partial<Record<StockResource, number>>>;

export const STOCK_RESOURCE_NAMES: Readonly<Record<StockResource, string>> = {
  food: 'أكل',
  wood: 'خشب',
  stone: 'حجر',
  iron: 'حديد',
  gold: 'دهب',
};

/** Slot buildings v2 can build. `houses` (still allowed by the schema) is dropped: v2 has no population. */
export const SLOT_BUILDINGS = ['barracks', 'fort', 'watchtower', 'storehouse'] as const;
export type SlotBuilding = (typeof SLOT_BUILDINGS)[number];

export interface SiteBuildingDef {
  readonly nameAr: string;
  readonly resource: StockResource;
  /** Output per hour for each star at building level 1; level multiplies via `SITE_LEVEL_OUTPUT`. */
  readonly perStar: number;
  /** Level-1 cost; level L costs this × `SITE_COST_GROWTH`^(L-1), rounded to 5. */
  readonly baseCost: StockCost;
}

/** The building that stands on each site kind, and what it makes. */
export const SITE_BUILDINGS: Readonly<Record<MapSiteKind, SiteBuildingDef>> = {
  farmland: { nameAr: 'مزرعة', resource: 'food', perStar: 12, baseCost: { wood: 50, stone: 20 } },
  forest: { nameAr: 'حطّاب', resource: 'wood', perStar: 8, baseCost: { wood: 30, stone: 30 } },
  quarry: { nameAr: 'محجر', resource: 'stone', perStar: 5, baseCost: { wood: 60, stone: 10 } },
  iron_mine: { nameAr: 'منجم حديد', resource: 'iron', perStar: 5, baseCost: { wood: 70, stone: 40 } },
  // v2 has no horses: a pasture feeds the kingdom at half a farm's rate (decisions.md, step 4).
  pasture: { nameAr: 'زريبة', resource: 'food', perStar: 6, baseCost: { wood: 40, stone: 10 } },
  gold_vein: {
    nameAr: 'منجم دهب',
    resource: 'gold',
    perStar: 14,
    baseCost: { wood: 80, stone: 60, iron: 20 },
  },
};

/** Highest site building level in this loop (the schema allows 10). */
export const SITE_MAX_LEVEL = 5;
/** Output multiplier by level (index = level; level 0 = nothing built). */
export const SITE_LEVEL_OUTPUT: readonly number[] = [0, 1, 1.8, 2.6, 3.4, 4.2];
export const SITE_COST_GROWTH = 2.6;
/** Share of rounded wood/stone upgrade costs paid in gold (L2+ only). */
export const SITE_UPGRADE_GOLD_SHARE = 0.1;
/** Build time by target level, minutes (index = level). Level 1 takes minutes, high levels hours (GDD §6). */
export const SITE_BUILD_MINUTES: readonly number[] = [0, 3, 20, 60, 150, 300];

export interface SlotBuildingDef {
  readonly nameAr: string;
  /** Cost of each level (index 0 = level 1). Its length is the max level. */
  readonly costs: readonly StockCost[];
  /** Build time of each level, minutes (index 0 = level 1). */
  readonly minutes: readonly number[];
}

export const SLOT_BUILDING_DEFS: Readonly<Record<SlotBuilding, SlotBuildingDef>> = {
  barracks: {
    nameAr: 'ثكنة',
    costs: [
      { wood: 110, stone: 70, gold: 20 },
      { wood: 225, stone: 160, iron: 40, gold: 45 },
      { wood: 450, stone: 315, iron: 100, gold: 145 },
    ],
    minutes: [10, 60, 180],
  },
  fort: {
    nameAr: 'حصن',
    costs: [
      { wood: 90, stone: 135, gold: 25 },
      { wood: 180, stone: 360, iron: 60, gold: 60 },
      { wood: 315, stone: 675, iron: 150, gold: 210 },
    ],
    minutes: [15, 90, 240],
  },
  watchtower: {
    nameAr: 'برج مراقبة',
    costs: [
      { wood: 110, stone: 55, gold: 15 },
      { wood: 215, stone: 125, iron: 40, gold: 40 },
    ],
    minutes: [20, 75],
  },
  storehouse: {
    nameAr: 'مخزن',
    costs: [
      { wood: 90, stone: 55, gold: 15 },
      { wood: 200, stone: 135, gold: 35 },
      { wood: 405, stone: 290, iron: 50, gold: 75 },
    ],
    minutes: [8, 45, 150],
  },
};

export const STOCKPILE = {
  /** The cap is this many hours of production (GDD §3). */
  hours: 12,
  /** Each storehouse level in the kingdom adds this many hours. */
  storehouseHoursPerLevel: 2,
  /** No cap falls below this, so a small kingdom can still save for its next build. */
  minCap: 800,
  /** Each storehouse level raises that floor by this much. */
  storehouseFloorPerLevel: 250,
} as const;

export interface LaneLimits {
  readonly active: number;
  readonly queued: number;
}

/** GDD §6: two builds at once plus three waiting; the capital has a second lane of its own. */
export const BUILD_LANES: Readonly<Record<'main' | 'capital', LaneLimits>> = {
  main: { active: 2, queued: 3 },
  capital: { active: 1, queued: 3 },
};

/** Share of the paid cost a cancel gives back. */
export const BUILD_REFUND = { queued: 1, inProgress: 0.5 } as const;

/** GDD §4: a region cut off from the capital produces this share. */
export const SUPPLY_CUT_OFF_FACTOR = 0.5;

/** Day one (GDD §4): what every kingdom starts with. */
export const ECONOMY_START = {
  stockpile: { food: 400, wood: 500, stone: 400, iron: 150, gold: 200 } satisfies StockAmounts,
  /** The capital's sites start with their building at this level. */
  capitalSiteLevel: 1,
  /** The capital's free wall (GDD §4.2): a fort at this level in its first slot. */
  capitalFortLevel: 1,
} as const;
