/** Battle simulator tuning (GDD § المعارك والحصار). First-pass values: change here, never in the logic. */

/** A fight lasts at most this many rounds; if both sides still stand, the defender holds. */
export const BATTLE_MAX_ROUNDS = 10;
/** Share of a side's raw attack that lands each round. Sets how fast fights end. */
export const BATTLE_ROUND_DAMAGE_SCALE = 0.45;
/** Luck per side per round, at most ±5% (GDD). */
export const BATTLE_LUCK = 0.05;
/** How much defence slows damage: effective hp = hp × (1 + defence / this). */
export const BATTLE_DEFENCE_DIVISOR = 40;

/**
 * Battles take game time (M5 step 7). The log is computed when the armies meet; it is revealed to the people
 * involved at the clock's pace and the result lands when the time is up. The night truce pauses the clock.
 * Duration = min + (max - min) × (ticks the fight really needed ÷ the longest fight).
 */
export const BATTLE_LIVE = {
  /** A fight in an ordinary region (or against bandits), in game minutes. */
  field: { minMinutes: 20, maxMinutes: 40 },
  /** An assault on a capital with walls: longer. */
  capital: { minMinutes: 40, maxMinutes: 90 },
} as const;
