/**
 * Late game and catch-up (GDD § الموسم وشروط الفوز و § التبعية والكامباك والتوازن). First-pass values; the
 * choices the GDD leaves open are proposals in docs/decisions.md ("Round 2 fixes, pass 2").
 */

export const SEASON_PHASE_IDS = ['expansion', 'contest', 'endgame'] as const;
export type SeasonPhaseId = (typeof SEASON_PHASE_IDS)[number];

export interface SeasonPhaseDef {
  readonly id: SeasonPhaseId;
  readonly nameAr: string;
  readonly nameEn: string;
  /** Phase opens at this share of the season, rounded to whole days from the start (7 and 14 of 21). */
  readonly startsAtShare: number;
  readonly opensAr: string;
  readonly opensEn: string;
}

/** GDD: 3 phases over 21 days, "each phase opens a new kind of play". */
export const SEASON_PHASES: readonly SeasonPhaseDef[] = [
  {
    id: 'expansion',
    nameAr: 'التوسع',
    nameEn: 'Expansion',
    startsAtShare: 0,
    opensAr: 'خدوا الأراضي من قطاع الطرق. القلعة الكبرى لسه مقفولة.',
    opensEn: 'Take land from the bandits. The Great Citadel is still sealed.',
  },
  {
    id: 'contest',
    nameAr: 'الصراع',
    nameEn: 'Contest',
    startsAtShare: 1 / 3,
    opensAr: 'القلعة الكبرى فتحت: حاميتها بتضعف كل يوم، ومن يمسكها ياخد نقطة كل ساعة.',
    opensEn:
      'The Great Citadel opens: its garrison weakens every day and its holder earns a point every hour.',
  },
  {
    id: 'endgame',
    nameAr: 'الحسم',
    nameEn: 'Endgame',
    startsAtShare: 2 / 3,
    opensAr: 'آخر أسبوع. نقط القلعة هتتضاعف في آخر 3 أيام، فكل ساعة فيها بتفرق.',
    opensEn: 'The last week. Citadel points double in the last 3 days, so every hour counts.',
  },
];

export const CITADEL = {
  /** Neutral garrison loses this share of its starting size per day after the citadel opens. */
  garrisonDecayPerDay: 0.08,
  /** ...down to this share of the starting size. */
  garrisonFloorShare: 0.35,
  /** One tick per hour; a tick pays the kingdom that holds the citadel when it fires. */
  tickHours: 1,
} as const;

/** Catch-up (GDD: the last 3 get 25% faster building and 15% cheaper training). */
export const CATCH_UP = {
  /** At most this many kingdoms count as "bottom"; smaller seasons use a third of the players, at least one. */
  bottom: { perPlayers: 3, min: 1, max: 6 },
  buildTimeFactor: 0.75,
  trainCostFactor: 0.85,
} as const;

/** Daily event budget from Contest onward. The ruins event handler lands in G6. */
export const RUINS_EVENTS = { perPlayers: 4, min: 1 } as const;
export const ruinsEventsPerDay = (players: number): number =>
  Math.max(RUINS_EVENTS.min, Math.floor(players / RUINS_EVENTS.perPlayers));

/** GDD: a win against the #1 kingdom counts 1.5×. */
export const LEADER_BOUNTY = { multiplier: 1.5 } as const;

/**
 * Blacksmith (GDD: weapon and armour upgrades). Every level adds this to the strength of every unit of the
 * kingdom, attacking and defending. It is the sink for surplus iron and stone.
 */
export const BLACKSMITH = { strengthPermillePerLevel: 20 } as const;
