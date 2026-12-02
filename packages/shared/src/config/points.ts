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
