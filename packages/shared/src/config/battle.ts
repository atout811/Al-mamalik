/** Battle simulator tuning (GDD § المعارك والحصار). First-pass values: change here, never in the logic. */

/** A fight lasts at most this many rounds; if both sides still stand, the defender holds. */
export const BATTLE_MAX_ROUNDS = 10;
/** Share of a side's raw attack that lands each round. Sets how fast fights end. */
export const BATTLE_ROUND_DAMAGE_SCALE = 0.45;
/** Luck per side per round, at most ±5% (GDD). */
export const BATTLE_LUCK = 0.05;
/** How much defence slows damage: effective hp = hp × (1 + defence / this). */
export const BATTLE_DEFENCE_DIVISOR = 40;
