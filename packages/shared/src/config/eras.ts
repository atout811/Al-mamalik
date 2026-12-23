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
  readonly contestedShrinesOpen: boolean;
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
    contestedShrinesOpen: false,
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
    contestedShrinesOpen: false,
    comebackBonusCharge: 1,
  },
  {
    id: 3,
    nameAr: 'عصر السلاطين',
    subtitleAr: 'فتح المعابد الوسطى المتنازع عليها وحسم الموسم',
    startFraction: 5 / 7,
    unlockedUnits: ALL_V6_ERA_UNITS,
    ruinsOpen: true,
    trapsAndRelicsOpen: true,
    contestedShrinesOpen: true,
    comebackBonusCharge: 1,
  },
] as const;
