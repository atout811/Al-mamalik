/** Season rhythm and the "nobody is punished for having a life" rules (GDD § إيقاع اللعب و § الموسم). */

export const GAME_TIME_ZONE = 'Africa/Cairo';

export const SEASON_LENGTH_BY_PLAYERS = [
  { maxPlayers: 4, days: 14 },
  { maxPlayers: 20, days: 21 },
] as const;
/** Older seasons and test tools only (docs/decisions.md, 2026-12-02): length in game days and game speed. */
export const SEASON_SETTINGS = {
  days: { min: 1, max: 21, default: 21 },
  /** Game hours per real hour. ×8 makes a 7-day season last about 21 real hours. */
  speeds: [1, 2, 4, 8, 24],
} as const;

/**
 * The season lengths a room owner can pick (owner decision, 2026-12-16). Every length plays about the same
 * economy: production, upkeep, building and training run `pace` times the base numbers. Everything that protects
 * people with jobs stays in real hours whatever the length: the 12 h stockpile, the 3 h warning, offers, notices,
 * hunger and unpaid wages. Players never see the pace; every number on screen is real time.
 */
export const SEASON_PACES = [
  { days: 7, pace: 3, shieldBlocks: 1, pactHours: [12, 24, 48] },
  { days: 14, pace: 1.5, shieldBlocks: 2, pactHours: [24, 48, 72] },
  { days: 21, pace: 1, shieldBlocks: 2, pactHours: [24, 48, 72] },
] as const;
export const DEFAULT_SEASON_DAYS = 7;

/**
 * Night truce of those seasons (owner decision, 2026-12-16): no battle between players from 02:00 to 09:00 Cairo.
 * Nothing else stops. An attack on a player that would land inside it is fought at the end.
 */
export const NIGHT_TRUCE = { startHour: 2, endHour: 9 } as const;

export const SEASON_LENGTH_DAYS = SEASON_LENGTH_BY_PLAYERS[1].days;
export const seasonLengthForPlayers = (players: number): number =>
  SEASON_LENGTH_BY_PLAYERS.find((rule) => players <= rule.maxPlayers)?.days ?? SEASON_LENGTH_DAYS;
export const LATE_JOIN = { hours: 48, reserve: { perPlayers: 5, min: 1, max: 2 }, catchUpHours: 72 } as const;
export const SEASON_START = { minPlayers: 3, postponeHours: 24, maxPostpones: 3 } as const;
export const JOURNAL_TOP_ITEMS = 5;
/** The season ends on its last day at this local hour. */
export const SEASON_END_LOCAL_HOUR = 22;

/** Armies halt and no battles happen between these local hours. Production and building continue. */
export const TRUCE_START_LOCAL_HOUR = 1;
export const TRUCE_END_LOCAL_HOUR = 9;

/** The daily journal is published when the truce ends. */
export const JOURNAL_LOCAL_HOUR = 9;

/** Every incoming army shows up at least this long before it arrives. */
export const GUARANTEED_WARNING_HOURS = 3;
/** Daily clash schedule in game-local time (GDD §7). Morning return uses the existing 09:00 convention. */
export const DAILY_CLASH = { cutoffHour: 18, clashHour: 21, returnHour: 9 } as const;
/** No march is shorter than this, so the warning above always holds. */
export const MIN_MARCH_HOURS = 3;

export const ABSENCE_SHIELD_DAYS_PER_SEASON = 2;

export const REGIONS_PER_PLAYER = 8;
export const STARTING_REGIONS_BESIDES_CAPITAL = 2;
