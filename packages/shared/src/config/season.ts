/** Season rhythm and the "nobody is punished for having a life" rules (GDD § إيقاع اللعب و § الموسم). */

export const GAME_TIME_ZONE = 'Africa/Cairo';

export const SEASON_LENGTH_DAYS = 21;
/** The season ends on its last day at this local hour. */
export const SEASON_END_LOCAL_HOUR = 22;

/** Armies halt and no battles happen between these local hours. Production and building continue. */
export const TRUCE_START_LOCAL_HOUR = 1;
export const TRUCE_END_LOCAL_HOUR = 9;

/** The daily journal is published when the truce ends. */
export const JOURNAL_LOCAL_HOUR = 9;

/** Every incoming army shows up at least this long before it arrives. */
export const GUARANTEED_WARNING_HOURS = 3;
/** No march is shorter than this, so the warning above always holds. */
export const MIN_MARCH_HOURS = 3;

export const ABSENCE_SHIELD_DAYS_PER_SEASON = 2;

export const REGIONS_PER_PLAYER = 6;
export const STARTING_REGIONS_BESIDES_CAPITAL = 2;
