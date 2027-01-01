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
export const SLOT_BUILDINGS = [
  'barracks',
  'fort',
  'watchtower',
  'storehouse',
  'farmland',
  'forest',
  'quarry',
  'iron_mine',
] as const;
export type SlotBuilding = (typeof SLOT_BUILDINGS)[number];

/**
 * Resource buildings a free slot can hold, named after the site kind they copy (owner decision 2026-12-16).
 * Gold stays on the map's rare veins only.
 */
export const SLOT_PRODUCERS = [
  'farmland',
  'forest',
  'quarry',
  'iron_mine',
] as const satisfies readonly (SlotBuilding & MapSiteKind)[];
export type SlotProducer = (typeof SLOT_PRODUCERS)[number];
/** A resource building in a slot makes what a site with this many stars makes. */
export const SLOT_PRODUCER_STARS = 1;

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
  farmland: { nameAr: 'مزرعة', resource: 'food', perStar: 14, baseCost: { wood: 50, stone: 20 } },
  forest: { nameAr: 'حطّاب', resource: 'wood', perStar: 12, baseCost: { wood: 30, stone: 30 } },
  quarry: { nameAr: 'محجر', resource: 'stone', perStar: 7, baseCost: { wood: 60, stone: 10 } },
  iron_mine: { nameAr: 'منجم حديد', resource: 'iron', perStar: 9, baseCost: { wood: 70, stone: 40 } },
  // v2 has no horses: a pasture feeds the kingdom at ~half a farm's rate (decisions.md, step 4).
  pasture: { nameAr: 'زريبة', resource: 'food', perStar: 8, baseCost: { wood: 40, stone: 10 } },
  gold_vein: {
    nameAr: 'منجم دهب',
    resource: 'gold',
    perStar: 18,
    baseCost: { wood: 80, stone: 60, iron: 20 },
  },
};

/** Highest site building level in this loop (the schema allows 10). */
export const SITE_MAX_LEVEL = 5;
/** Output multiplier by level (index = level; level 0 = nothing built). */
export const SITE_LEVEL_OUTPUT: readonly number[] = [0, 1, 1.8, 2.6, 3.4, 4.2];
export const SITE_COST_GROWTH = 2.6;
/** Share of rounded wood/stone upgrade costs paid in gold (L2+ only; 0 = gold-free construction). */
export const SITE_UPGRADE_GOLD_SHARE = 0;
/** Build time by target level, minutes (index = level). Level 1 takes minutes, high levels hours (GDD §6). */
export const SITE_BUILD_MINUTES: readonly number[] = [0, 3, 20, 60, 150, 300];

export interface SlotBuildingDef {
  readonly nameAr: string;
  /** Cost of each level (index 0 = level 1). Its length is the max level. */
  readonly costs: readonly StockCost[];
  /** Build time of each level, minutes (index 0 = level 1). */
  readonly minutes: readonly number[];
}

/** A resource building in a slot costs and takes the same as on a site. */
const producerDef = (kind: SlotProducer): SlotBuildingDef => {
  const levels = Array.from({ length: SITE_MAX_LEVEL }, (_, i) => i + 1);
  return {
    nameAr: SITE_BUILDINGS[kind].nameAr,
    costs: levels.map((l) =>
      Object.fromEntries(
        Object.entries(SITE_BUILDINGS[kind].baseCost).map(([r, n]) => [
          r,
          Math.round((n * SITE_COST_GROWTH ** (l - 1)) / 5) * 5,
        ]),
      ),
    ),
    minutes: levels.map((l) => SITE_BUILD_MINUTES[l] ?? 0),
  };
};

export const SLOT_BUILDING_DEFS: Readonly<Record<SlotBuilding, SlotBuildingDef>> = {
  barracks: {
    nameAr: 'ثكنة',
    costs: [
      { wood: 120, stone: 80 },
      { wood: 250, stone: 180, iron: 40 },
      { wood: 500, stone: 350, iron: 100 },
    ],
    minutes: [10, 60, 180],
  },
  fort: {
    nameAr: 'حصن',
    costs: [
      { wood: 100, stone: 150 },
      { wood: 200, stone: 400, iron: 60 },
      { wood: 350, stone: 750, iron: 150 },
    ],
    minutes: [15, 90, 240],
  },
  watchtower: {
    nameAr: 'برج مراقبة',
    costs: [
      { wood: 120, stone: 60 },
      { wood: 240, stone: 140, iron: 40 },
    ],
    minutes: [20, 75],
  },
  storehouse: {
    nameAr: 'مخزن',
    costs: [
      { wood: 100, stone: 60 },
      { wood: 220, stone: 150 },
      { wood: 450, stone: 320, iron: 50 },
    ],
    minutes: [8, 45, 150],
  },
  farmland: producerDef('farmland'),
  forest: producerDef('forest'),
  quarry: producerDef('quarry'),
  iron_mine: producerDef('iron_mine'),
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
  /** Soldiers in the capital, in equal parts of the first era's kinds (owner decision 2027-01-01). Only with `startSoldiers`. */
  soldiers: 60,
} as const;
