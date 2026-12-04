/** Army rules (GDD § الجيش والوحدات). First-pass values; balance changes never touch logic. */

/** Hours to cross one region at speed 1 on flat ground. A short hop with a fast army is lifted to MIN_MARCH_HOURS. */
export const MARCH_BASE_HOURS_PER_HOP = 3.5;

/** Already recruited from the founding population and stationed at the capital. */
export const STARTING_ARMY = { spearman: 12, archer: 4 } as const;

/** Most units in one training order. */
export const MAX_TRAIN_BATCH = 500;
/** Orders waiting behind the running one, per training building. */
export const TRAINING_QUEUE_LENGTH = 5;
/** Each level of the training building above 1 shortens training by this much (additive). */
export const TRAINING_SPEED_PER_LEVEL = 0.1;

export const ARMY_RULES = { maxArmies: 3, ownLandHoursPerRoad: 1 } as const;
