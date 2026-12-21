/**
 * Map generation v2 (GDD §4): every number the generator uses. See `map/mapgenV2.ts` for how they are used
 * and `docs/decisions.md` (2026-12-01, step 3) for the calls behind them.
 */

export const MAP_TERRAINS = ['plains', 'forest', 'mountain', 'river'] as const;
export type MapTerrain = (typeof MAP_TERRAINS)[number];

export const RICHNESS_TIERS = ['poor', 'normal', 'rich'] as const;
export type Richness = (typeof RICHNESS_TIERS)[number];

export const MAP_SITE_KINDS = ['farmland', 'forest', 'quarry', 'iron_mine', 'gold_vein'] as const;
/** Stored maps can still contain pastures. New maps draw only from MAP_SITE_KINDS. */
export type MapSiteKind = (typeof MAP_SITE_KINDS)[number] | 'pasture';

/** v2 unit types (GDD §7), as in the `garrisons.unit_type` check. */
export const V2_UNITS = ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const;
export type V2Unit = (typeof V2_UNITS)[number];

export const MAPGEN = {
  minPlayers: 3,
  maxPlayers: 20,
  /** GDD §4: about 6 regions per player. */
  regionsPerPlayer: 6,
  /** Regions the player owns on day one: the capital plus this many neighbours (GDD §4). */
  startExtras: 2,
  /** Free slots: 1–2 per region, the capital gets this many more (schema allows 4 in all). */
  slots: { min: 1, max: 2, capitalBonus: 2 },
  /** Chance of the second free slot by tier. */
  secondSlotChance: { poor: 0.3, normal: 0.5, rich: 0.75 } as Record<Richness, number>,

  /**
   * Layout in the unit disk (radius 1); positions are mapped to 0..1 for drawing. The map is rotationally
   * symmetric: one wedge of `regionsPerPlayer` regions is laid out and copied once per player, plus one shared
   * region in the very middle. So every kingdom has the same roads and the same land around it.
   */
  layout: {
    /** Preferred radius for capitals; the capital is the wedge's region nearest to it that keeps capitals apart. */
    capitalRing: 0.7,
    /** Capitals must sit between these radii. */
    capitalBand: [0.45, 0.88] as const,
    /** From this many players, the capital and a border region are pinned near the coast (see the generator). */
    pinFrom: 13,
    pinRadius: 0.86,
    pinInner: 0.68,
    /** Neighbouring capitals are at least this many roads apart. */
    minCapitalHops: 2,
    /** Relaxation passes that even out region sizes. */
    relaxPasses: 14,
    /** Sample grid per side used by the relaxation. */
    relaxGrid: 80,
    /** Keep region centres inside this radius, so coastal regions keep some land around them. */
    maxRadius: 0.9,
    /** And outside this one (the middle region sits at 0). */
    minRadius: 0.2,
    /** A road longer than this many median road lengths is dropped (unless it would split the map). */
    maxRoadFactor: 1.8,
    /** Disk radius in drawing space (0..1 square), centre at 0.5. */
    drawRadius: 0.46,
  },

  /** Of the wedge's neutral regions: this many rich (the gap between neighbours) and poor (the coast); the rest are normal. The middle region is rich. */
  wedgeTiers: { rich: 1, poor: 1 },

  /** Neutral land within `nearHops` roads of a capital counts as near it (split on ties). Tests hold every seat to the same near stars. */
  balance: { nearHops: 2 },

  /** Sites per region by tier (inclusive). Rich regions also get one rare 3★ site on top of the regular ones. */
  sitesPerTier: {
    poor: { min: 2, max: 3 },
    normal: { min: 3, max: 4 },
    rich: { min: 4, max: 5 },
  } as Record<Richness, { min: number; max: number }>,
  /** Star weights for regular sites by tier: [1★, 2★, 3★]. */
  starWeights: {
    poor: [0.75, 0.25, 0],
    normal: [0.45, 0.45, 0.1],
    rich: [0.2, 0.5, 0.3],
  } as Record<Richness, readonly [number, number, number]>,
  /** Kind weights for regular sites (gold veins are uncommon on normal land, rich regions still get a 3★ rare site). */
  kindWeights: {
    farmland: 1,
    forest: 1.35,
    quarry: 0.85,
    iron_mine: 0.9,
    pasture: 0,
    gold_vein: 0.25,
  } as Record<MapSiteKind, number>,
  /** The rare 3★ site of a rich region. */
  rareKindWeights: {
    farmland: 0.5,
    forest: 0.5,
    quarry: 0.5,
    iron_mine: 1,
    pasture: 0,
    gold_vein: 1.4,
  } as Record<MapSiteKind, number>,

  /**
   * Every player's start area (capital + 2 extras) has exactly these sites, so it is the same for all
   * (kinds and stars). Dealt over the three regions; position inside a region is seeded.
   */
  startSites: {
    capital: [
      { kind: 'farmland', stars: 2 },
      { kind: 'forest', stars: 2 },
      { kind: 'quarry', stars: 2 },
      { kind: 'iron_mine', stars: 2 },
      { kind: 'gold_vein', stars: 2 },
    ],
    extras: [
      [
        { kind: 'farmland', stars: 1 },
        { kind: 'iron_mine', stars: 2 },
        { kind: 'farmland', stars: 1 },
      ],
      [
        { kind: 'forest', stars: 2 },
        { kind: 'quarry', stars: 1 },
        { kind: 'farmland', stars: 1 },
      ],
    ],
  } as {
    capital: readonly { kind: MapSiteKind; stars: 1 | 2 | 3 }[];
    extras: readonly (readonly { kind: MapSiteKind; stars: 1 | 2 | 3 }[])[];
  },
  /** Start regions are counted as this tier (schema needs one). */
  startTier: { capital: 'normal', extra: 'normal' } as Record<'capital' | 'extra', Richness>,

  /** Terrain weights; neighbours pull terrain into patches. Capitals are plains. */
  terrainWeights: { plains: 0.4, forest: 0.26, mountain: 0.18, river: 0.16 } as Record<MapTerrain, number>,
  terrainClump: 0.45,

  /** Bandits on neutral land: base troops by tier, plus `perStar` levy-equivalents for every star above the tier's floor. */
  bandits: {
    base: {
      poor: { levy: 12, spearman: 4 },
      normal: { levy: 14, swordsman: 6, spearman: 4, archer: 4 },
      rich: { levy: 16, swordsman: 10, spearman: 8, archer: 8, healer: 2 },
    } as Record<Richness, Partial<Record<V2Unit, number>>>,
    /** Extra troops per star above the tier floor (2 stars for poor, 3 normal, 4 rich + the rare site). */
    perStar: { levy: 2, archer: 1 } as Partial<Record<V2Unit, number>>,
  },

  /** Region names: terrain word + suffix. */
  namePrefixes: {
    plains: ['سهل', 'مرج', 'بر'],
    forest: ['غابة', 'أحراش', 'أيكة'],
    mountain: ['جبل', 'تل', 'هضبة'],
    river: ['ضفة', 'وادي', 'نهر'],
  } as Record<MapTerrain, readonly string[]>,
  nameSuffixes: [
    'الصقر',
    'الريح',
    'النخيل',
    'القمر',
    'الذئاب',
    'الرمان',
    'السراب',
    'النسور',
    'الزيتون',
    'الغزلان',
    'الصفصاف',
    'الفجر',
    'الندى',
    'العقيق',
    'اللؤلؤ',
    'السنديان',
    'الحمام',
    'البرق',
    'الأسود',
    'الفيروز',
    'الياسمين',
    'الرعد',
    'الكرمة',
    'التين',
    'الصنوبر',
    'المرجان',
    'الشهب',
    'العنبر',
    'الحجل',
    'الجميز',
    'الفضة',
    'النجوم',
    'الغيم',
    'المها',
    'البلوط',
    'الحنة',
  ] as readonly string[],
} as const;
