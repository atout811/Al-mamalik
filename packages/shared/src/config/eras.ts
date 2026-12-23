import type { V6xType } from './battleSimHex.ts';

export type SeasonEraId = 1 | 2 | 3;

export interface SeasonEraDef {
  readonly id: SeasonEraId;
  readonly nameAr: string;
  readonly subtitleAr: string;
  /** Inclusive start fraction of total season duration (0..1). */
  readonly startFraction: number;
  /** Units unlocked by this era (cumulative). */
  readonly unlockedUnits: readonly V6xType[];
  readonly ruinsOpen: boolean;
  readonly trapsAndRelicsOpen: boolean;
  /** Bottom-half players get +1 banked expedition charge when entering this era (Rule 4 comeback). */
  readonly comebackBonusCharge: number;
}

/**
 * Era 1 starters (5): سند، صخر، وتر، برق، شعلة. Shoela was added 2026-12-23 because nothing else in the first era
 * beats Sanad. Era 2 unlocks the remaining 2: هدّام، بلسم.
 */
export const ERA1_STARTER_UNITS: readonly V6xType[] = [
  'shieldbearer',
  'halberdier',
  'archer',
  'cavalry',
  'sapper',
];
export const ERA2_UNLOCK_UNITS: readonly V6xType[] = ['swordsman', 'hakim'];
export const ALL_V6_ERA_UNITS: readonly V6xType[] = [...ERA1_STARTER_UNITS, ...ERA2_UNLOCK_UNITS];

/**
 * Seasons started before the 2026-12-23 redesign (no `eraPlan` in their config) finish on this table.
 * 3-Era pacing that scales proportionally to 7d (D1-2 / D3-5 / D6-7),
 * 14d (D1-4 / D5-9 / D10-14), and 21d (D1-6 / D7-14 / D15-21) seasons.
 */
export const SEASON_ERAS: readonly [SeasonEraDef, SeasonEraDef, SeasonEraDef] = [
  {
    id: 1,
    nameAr: 'عصر التأسيس',
    subtitleAr: 'التوسع، الأطلال الأولى، وخمس شخصيات أساسية',
    startFraction: 0,
    unlockedUnits: ERA1_STARTER_UNITS,
    ruinsOpen: true,
    trapsAndRelicsOpen: false,
    comebackBonusCharge: 0,
  },
  {
    id: 2,
    nameAr: 'عصر الأسرار',
    subtitleAr: 'فتح هدّام وبلسم + الفخاخ والآثار',
    startFraction: 2 / 7,
    unlockedUnits: ALL_V6_ERA_UNITS,
    ruinsOpen: true,
    trapsAndRelicsOpen: true,
    comebackBonusCharge: 1,
  },
  {
    id: 3,
    nameAr: 'عصر السلاطين',
    subtitleAr: 'آخر أيام الموسم، ونقط آخر ليلة بالضعف',
    startFraction: 5 / 7,
    unlockedUnits: ALL_V6_ERA_UNITS,
    ruinsOpen: true,
    trapsAndRelicsOpen: true,
    comebackBonusCharge: 1,
  },
] as const;

/**
 * The eras since the 2026-12-23 redesign (owner decision): land, pacts, castle. Their opening times are fixed when the
 * season starts (`planEras`) and stored in `seasons.config.eraPlan`, so changing numbers here never moves a running
 * season. `startFraction` is not used by these seasons.
 */
export const SEASON_ERAS_V2: readonly [SeasonEraDef, SeasonEraDef, SeasonEraDef] = [
  {
    ...SEASON_ERAS[0],
    nameAr: 'عصر الأرض',
    subtitleAr: 'الحق مكانك قبل ما الحرب تفتح',
  },
  {
    ...SEASON_ERAS[1],
    nameAr: 'عصر العهود',
    subtitleAr: 'مين معاك، ومين عليك؟',
  },
  {
    ...SEASON_ERAS[2],
    nameAr: 'عصر القلعة',
    subtitleAr: 'القلعة واحدة، ومين هيقعد فيها؟',
  },
];

export const ERA_RULES = {
  /** Eras open when the night truce ends and the journal comes out, Cairo time. */
  openHour: 9,
  /** A season started at or after this Cairo hour gets one more day of the first era: the evening alone is too short. */
  lateStartHour: 15,
  /** Whole days of the first era by season length (the first row that fits). */
  landDays: [
    { minDays: 21, days: 3 },
    { minDays: 14, days: 2 },
    { minDays: 0, days: 1 },
  ],
  /** The castle era is always the last days of the season, whatever its length. */
  castleDays: 3,
  /** Traps and relics open this many days after the war. */
  secretsAfterDays: 1,
  /** First era: points for each of the first neutral lands a kingdom takes. */
  landRace: { points: 3, lands: 3 },
  /** Second era: a day kept in a defensive or full alliance (a plain non-aggression pact stays at the base). */
  allianceKeepPoints: 10,
} as const;
