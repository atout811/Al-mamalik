/**
 * Popularity (GDD § رضا الشعب): taxes, food rations and festivals move how happy the people are.
 * Happy people come and multiply; unhappy people leave. All numbers are first-pass values.
 */

export const TAX_LEVELS = ['gifts', 'low', 'normal', 'high', 'harsh'] as const;
export type TaxLevel = (typeof TAX_LEVELS)[number];
export const RATION_LEVELS = ['none', 'half', 'normal', 'double'] as const;
export type RationLevel = (typeof RATION_LEVELS)[number];
export const FESTIVAL_KINDS = ['feast', 'games'] as const;
export type FestivalKind = (typeof FESTIVAL_KINDS)[number];

export interface TaxDef {
  readonly id: TaxLevel;
  readonly nameAr: string;
  /** Gold per person per hour. Negative = the crown pays the people. */
  readonly goldPerPerson: number;
  /** Added to the target popularity. */
  readonly popularity: number;
  /** Harsh settings fall back to normal when the player stays away (design rule 3). */
  readonly harsh: boolean;
}
export const TAXES: Readonly<Record<TaxLevel, TaxDef>> = {
  gifts: { id: 'gifts', nameAr: 'هدايا', goldPerPerson: -0.03, popularity: 20, harsh: false },
  low: { id: 'low', nameAr: 'خفيفة', goldPerPerson: 0.03, popularity: 8, harsh: false },
  normal: { id: 'normal', nameAr: 'عادية', goldPerPerson: 0.06, popularity: 0, harsh: false },
  high: { id: 'high', nameAr: 'تقيلة', goldPerPerson: 0.1, popularity: -12, harsh: true },
  harsh: { id: 'harsh', nameAr: 'قاسية', goldPerPerson: 0.15, popularity: -28, harsh: true },
};

export interface RationDef {
  readonly id: RationLevel;
  readonly nameAr: string;
  /** Multiplier on the food each person eats. */
  readonly foodFactor: number;
  readonly popularity: number;
  readonly harsh: boolean;
}
export const RATIONS: Readonly<Record<RationLevel, RationDef>> = {
  none: { id: 'none', nameAr: 'بلا أكل', foodFactor: 0, popularity: -30, harsh: true },
  half: { id: 'half', nameAr: 'نص حصة', foodFactor: 0.5, popularity: -12, harsh: true },
  normal: { id: 'normal', nameAr: 'حصة عادية', foodFactor: 1, popularity: 0, harsh: false },
  double: { id: 'double', nameAr: 'حصة مضاعفة', foodFactor: 2, popularity: 10, harsh: false },
};

export const FOOD_PER_PERSON_PER_HOUR = 0.1;

export interface FestivalDef {
  readonly id: FestivalKind;
  readonly nameAr: string;
  readonly cost: Readonly<Partial<Record<'food' | 'wood' | 'gold', number>>>;
  readonly popularity: number;
  readonly hours: number;
}
export const FESTIVALS: Readonly<Record<FestivalKind, FestivalDef>> = {
  feast: { id: 'feast', nameAr: 'وليمة', cost: { food: 300, gold: 40 }, popularity: 20, hours: 12 },
  games: { id: 'games', nameAr: 'ألعاب وسباق', cost: { gold: 220, wood: 80 }, popularity: 30, hours: 12 },
};

export const POPULARITY = {
  /** Where popularity settles with normal taxes and rations and nothing else going on. */
  neutral: 50,
  start: 50,
  min: 0,
  max: 100,
  /** The most popularity moves per hour toward its target. */
  maxChangePerHour: 6,
  /** Settling advances in steps of this many minutes, aligned to the clock, so any split gives one answer. */
  stepMinutes: 15,
  /** Harsh taxes and short rations go back to normal this long after the player last set them. */
  harshGraceHours: 12,
  /** A lost defence (the enemy won a battle at one of my regions) weighs this much for this long. */
  defeatPenalty: -15,
  defeatHours: 24,
  /** Food has run out. */
  famineMod: -25,
  /** Houses are full: from this share of the cap the crowding penalty grows to `crowdingMax`. */
  crowdingFrom: 0.85,
  crowdingMax: -5,
  /** The people never fall below this many (and never below the soldiers): nobody wakes up to an empty capital. */
  minPopulation: 40,
  /** Lowest number of people left for work when training soldiers (recruits come from the people). */
  minWorkers: 20,
  /** Growth or loss per hour as a share of the population, by popularity (first band that matches). */
  bands: [
    { from: 80, ratePerHour: 0.03, mood: 'thrilled' },
    { from: 62, ratePerHour: 0.0275, mood: 'happy' },
    { from: 45, ratePerHour: 0.025, mood: 'content' },
    { from: 40, ratePerHour: 0, mood: 'content' },
    { from: 25, ratePerHour: -0.012, mood: 'unhappy' },
    { from: 0, ratePerHour: -0.03, mood: 'angry' },
  ],
  /** While people are changing, the worker re-checks at least this often so rates follow the headcount. */
  recheckHours: 3,
} as const;

export type Mood = (typeof POPULARITY.bands)[number]['mood'];
