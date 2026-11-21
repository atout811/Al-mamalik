/**
 * World map generation (GDD § الخريطة والأراضي). First-pass values.
 *
 * The map is built from one identical "wedge" per player, rotated around the Great Citadel, so every
 * start position is the same distance from the centre and from its neighbours. Each wedge has 6
 * regions, so a map has 6 × players + 1 regions (GDD: about 6 per player).
 */
import type { TerrainId } from './terrain.ts';
import type { UnitId } from './units.ts';

export const MIN_SEASON_PLAYERS = 3;
export const MAX_SEASON_PLAYERS = 16;

/** Distance from the centre of each ring, 0..1. Used for drawing only. */
export const RING_RADIUS = {
  citadel: 0,
  inner: 0.27,
  middle: 0.5,
  frontier: 0.72,
  outer: 0.93,
} as const;
export type Ring = keyof typeof RING_RADIUS;

/** Random wobble added to drawn positions so the map doesn't look like a perfect clock face. */
export const LAYOUT_JITTER = 0.012;

/** One gold mine for roughly every three players, never fewer than one. */
export const PLAYERS_PER_GOLD_MINE = 3;

/** Terrain decks, repeated to length and shuffled (inner, middle) or used in order (frontier). */
export const INNER_RING_TERRAIN: readonly TerrainId[] = ['ruins', 'pasture', 'mountain', 'river'];
export const MIDDLE_RING_TERRAIN: readonly TerrainId[] = ['forest', 'plains', 'pasture', 'mountain'];
/** Alternates around the frontier, so each player borders one of each when the player count is even. */
export const FRONTIER_RING_TERRAIN: readonly TerrainId[] = ['mountain', 'river'];
/** The two regions a player starts with besides the capital, in random order. */
export const STARTING_REGION_TERRAIN: readonly [TerrainId, TerrainId] = ['plains', 'forest'];
export const CAPITAL_TERRAIN: TerrainId = 'plains';
/** Mountains in these rings have iron; frontier mountains are stone only. */
export const IRON_RINGS: readonly Ring[] = ['inner', 'middle'];

export type Garrison = Readonly<Partial<Record<UnitId, number>>>;

/** Bandits on neutral land. Richer land, closer to the centre, is guarded harder (GDD). */
export const BANDIT_GARRISON: Readonly<Record<Ring, Garrison>> = {
  citadel: { spearman: 150, swordsman: 120, archer: 120 },
  inner: { spearman: 40, swordsman: 15, archer: 25 },
  middle: { spearman: 25, archer: 12 },
  frontier: { spearman: 15, archer: 6 },
  outer: { spearman: 8 },
};
/** Start-slot regions nobody has claimed yet get this light garrison. */
export const UNCLAIMED_START_GARRISON: Garrison = { spearman: 8 };
/** Multiplier on bandit numbers by terrain. */
export const BANDIT_TERRAIN_MULTIPLIER: Readonly<Partial<Record<TerrainId, number>>> = {
  gold_mine: 1.5,
  ruins: 1.25,
  mountain: 1.1,
};

export const SCOUTING = {
  banditRangeStep: 5,
  adjacentRangeStep: 10,
  freshHours: 6,
  borderScoutGold: 5,
  banditArcherShares: [0, 0.33],
  adjacentArcherShares: [0, 0.5],
  sampleSeeds: ['recon:1', 'recon:2', 'recon:3'],
} as const;
/** Camps recruit a little between fights, then level off (round 2: the old +14 left every camp at 55-60 by day 12). */
export const BANDIT_REINFORCEMENTS = { intervalHours: 24, spearmen: 1, maxIntervals: 3 } as const;

export const CITADEL_NAME = 'القلعة الكبرى';

export const REGION_NAME_PREFIXES: Readonly<Record<Exclude<TerrainId, 'great_citadel'>, readonly string[]>> =
  {
    plains: ['سهل', 'مرج'],
    forest: ['غابة', 'أحراش'],
    mountain: ['جبل', 'تل'],
    river: ['ضفة', 'وادي'],
    gold_mine: ['منجم'],
    pasture: ['مرعى', 'واحة'],
    ruins: ['أطلال'],
  };

export const REGION_NAME_SUFFIXES: readonly string[] = [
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
  'الجوهرة',
  'الكرمة',
  'السوسن',
  'النجوم',
  'المرجان',
  'الشفق',
  'الأرز',
  'الخزامى',
  'العنبر',
  'الصبار',
  'الطواحين',
  'الأبراج',
  'الفرسان',
  'الحصى',
  'الينابيع',
  'الرماح',
  'الضباب',
  'السواقي',
];
