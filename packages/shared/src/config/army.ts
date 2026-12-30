/** Army rules (GDD § الجيش والوحدات). First-pass values; balance changes never touch logic. */

/** Hours to cross one region at speed 1 on flat ground. A short hop with a fast army is lifted to MIN_MARCH_HOURS. */
export const MARCH_BASE_HOURS_PER_HOP = 3.5;

/** Most units in one training order. */
export const MAX_TRAIN_BATCH = 500;

export const ARMY_RULES = { ownLandHoursPerRoad: 1 } as const;
