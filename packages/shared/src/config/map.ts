import type { TerrainId } from './terrain.ts';
import type { UnitId } from './units.ts';
import { LATE_JOIN, REGIONS_PER_PLAYER, SEASON_START } from './season.ts';

export const MIN_SEASON_PLAYERS = SEASON_START.minPlayers;
export const MAX_SEASON_PLAYERS = 20;

export const MAP_SCALING = {
  regionsPerPlayer: REGIONS_PER_PLAYER,
  citadel: { spearman: [60, 6], swordsman: [50, 4], archer: [50, 5] },
  drawRadius: { perPlayers: 6, min: 0.8, max: 1.85 },
  citadelSpriteScaleOver12: 1.3,
  citadelSpriteScaleThreshold: 12,
} as const;

export function reserveWedgeCount(players: number, seatsMax = MAX_SEASON_PLAYERS): number {
  const { perPlayers, min, max } = LATE_JOIN.reserve;
  return Math.max(
    0,
    Math.min(seatsMax - players, Math.max(min, Math.min(max, Math.floor(players / perPlayers)))),
  );
}

export function mapDrawRadius(wedges: number): number {
  const { perPlayers, min, max } = MAP_SCALING.drawRadius;
  return Math.max(min, Math.min(max, Math.sqrt(wedges / perPlayers)));
}

export function citadelGarrison(players: number): Garrison {
  return Object.fromEntries(
    Object.entries(MAP_SCALING.citadel).map(([unit, [base, perPlayer]]) => [
      unit,
      base + players * perPlayer,
    ]),
  );
}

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

export const WEDGE_TERRAIN = {
  capital: 'plains',
  start: ['plains', 'forest'],
  homeWild: { terrain: 'mountain', hasIron: true },
  homeCamp: 'river',
  frontier: ['forest', 'plains', 'mountain'],
  middle: 'pasture',
  inner: ['ruins', 'river', 'mountain'],
  innerIronTerrain: 'mountain',
} as const;
export const HOME_CAMP: Garrison = { spearman: 6, archer: 2 };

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
export const RESERVE_START_GARRISON_MULTIPLIER = 3;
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
export const BANDIT_REINFORCEMENTS = {
  intervalHours: 24,
  spearmen: 1,
  maxIntervals: 3,
  homeCampGraceHours: 72,
} as const;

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

  'الشمس',
  'السنابل',
  'السحاب',
  'الليمون',
  'التين',
  'الريحان',
  'الزعتر',
  'البردي',
  'الحور',
  'السدر',
  'النورس',
  'الكروان',
  'العصافير',
  'الظباء',
  'الأقواس',
  'القناديل',
  'الأهلة',
  'السلسبيل',
  'الشلال',
  'الزبرجد',
];
