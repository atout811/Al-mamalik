/**
 * World resource sites (M5 step 5). Regions carry sites you staff with people and tools; staffed sites
 * add to the lazy resource rates, and an enemy can raid them. All numbers are first-pass values.
 * Logic lives in `sites/sites.ts`.
 */
import type { ResourceCost, ResourceId } from './resources.ts';
import type { TerrainId } from './terrain.ts';

export const SITE_KINDS = ['mine', 'quarry', 'forest', 'pasture', 'gold'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export interface SiteDef {
  readonly nameAr: string;
  readonly resource: ResourceId;
  /** Per hour with a full crew and no tools. */
  readonly fullRatePerHour: number;
  /** A crew of this many fills the site; more people cannot work it. */
  readonly maxWorkers: number;
  /** One-time cost of the tools; they raise output by `SITES.toolsBoost` and stay when the crew leaves. */
  readonly tools: ResourceCost;
}

export const SITE_DEFS: Readonly<Record<SiteKind, SiteDef>> = {
  mine: {
    nameAr: 'منجم حديد',
    resource: 'iron',
    fullRatePerHour: 10,
    maxWorkers: 8,
    tools: { wood: 50, iron: 20 },
  },
  quarry: {
    nameAr: 'محجر',
    resource: 'stone',
    fullRatePerHour: 24,
    maxWorkers: 8,
    tools: { wood: 50, iron: 15 },
  },
  forest: {
    nameAr: 'غابة',
    resource: 'wood',
    fullRatePerHour: 32,
    maxWorkers: 8,
    tools: { wood: 30, iron: 15 },
  },
  pasture: {
    nameAr: 'مرعى',
    resource: 'horses',
    fullRatePerHour: 1.5,
    maxWorkers: 6,
    tools: { wood: 60, iron: 10 },
  },
  gold: {
    nameAr: 'منجم دهب',
    resource: 'gold',
    fullRatePerHour: 14,
    maxWorkers: 8,
    tools: { wood: 60, iron: 30 },
  },
};

export const SITES = {
  /** Output multiplier once the tools are bought. */
  toolsBoost: 1.5,
  /** Rule 4: the first site you ever staff gets its tools at this share of the price. */
  firstSiteToolsShare: 0.5,
  /** Distance from the region centre where a site is drawn, as a share of the region's radius. */
  drawRadius: [0.3, 0.62],
} as const;

/** Which sites a terrain can carry, and how many. The first entries are the likeliest. */
export const SITE_TERRAIN: Readonly<
  Partial<Record<TerrainId, { pool: readonly SiteKind[]; count: readonly [number, number] }>>
> = {
  plains: { pool: ['forest', 'pasture', 'pasture'], count: [1, 2] },
  forest: { pool: ['forest', 'forest', 'pasture'], count: [2, 3] },
  mountain: { pool: ['quarry', 'quarry', 'mine'], count: [2, 3] },
  river: { pool: ['pasture', 'forest', 'quarry'], count: [1, 2] },
  gold_mine: { pool: ['gold', 'gold', 'quarry'], count: [2, 3] },
  pasture: { pool: ['pasture', 'pasture', 'forest'], count: [2, 3] },
  ruins: { pool: ['quarry', 'gold', 'mine'], count: [1, 2] },
};

/** Raiding a site (the full raid system is M5 step 8). */
export const SITE_RAID = {
  /** The attacker carries off this many hours of the site's output, never more than the owner holds. */
  stealHours: 6,
  /** The site stands idle this long after a raid. */
  idleHours: 8,
} as const;
