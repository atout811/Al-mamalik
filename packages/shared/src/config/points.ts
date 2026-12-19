/** Season points (GDD § الموسم وشروط الفوز). First-pass values. */
export const POINTS = {
  /** Own capital, independent (not a vassal) at season end. */
  independentCapital: 100,
  perVassal: 60,
  /** Gold, horses (pasture) or iron regions. */
  rareRegion: 40,
  ordinaryRegion: 20,
  battleWon: 5,
  /** Per hour holding the Great Citadel; doubled in the last days. (Hold time is not tracked yet.) */
  citadelHour: 1,
  citadelHourLate: 2,
  citadelLateDays: 3,
} as const;

/**
 * The daily journal's score table (step 10): season to date, counted when the journal is written.
 * A first pass of the GDD §12 table with only what exists in the loop: regions held (a rich region is worth
 * more) and battles won (as attacker or defender, training excluded). Capital, vassals and the citadel come
 * later. Change the numbers here, never in the logic.
 */
export const JOURNAL_SCORE = {
  region: 20,
  richRegion: 40,
  battleWon: 5,
} as const;

/**
 * Combat V6 season score (owner decision 2026-12-19, GDD §12 "في مواسم V6"): a few public daily objectives, each at
 * most once per player per Cairo day, plus land counted sub-linearly. Change the numbers here, never in the logic.
 */
export const SCORE_V6 = {
  /** Points per objective (the treaty pair shares one daily slot). */
  objectives: {
    rankedWin: 15,
    keyHold: 10,
    repel: 10,
    treatyKeep: 5,
    betrayalWin: 10,
  },
  /** Land at season end = landFactor x sqrt(regions held), rounded. */
  landFactor: 10,
  /** Independent capital at season end (vassalage is not in the code yet, so every capital counts). */
  independentCapital: 100,
  /** Cairo hour the key-site hold is read. */
  holdHour: 22,
  /** A pact counts as "kept through the day" if it was accepted at least this long before the day ended. */
  treatyMinActiveHours: 12,
  /** After a core region is looted, the whole core cannot be looted again for this long (GDD protected core). */
  coreLootShieldHours: 4,
} as const;
