/**
 * Season clock: a room can run a short, fast test season (docs/decisions.md, 2026-12-02).
 *
 * Every rule in `config` is written in game time. A season with speed N runs N game hours per real hour:
 * production rates are multiplied by N and every duration (build, training, march, protection, pacts…) is
 * divided by N. Stock caps stay in units, so the 12-hour cap fills in 12/N real hours.
 * The night truce is a real-world rule (people sleep), so it is a separate switch, not scaled.
 *
 * Paced seasons (`paced`, 2026-12-16) are the 7, 14 and 21 day seasons rooms play now. `speed` is only the pace of
 * the economy there: a day is a real day, and rules that protect people stay in real hours (`fixedHoursMs`).
 */
import { DEFAULT_SEASON_DAYS, GAME_TIME_ZONE, SEASON_PACES, SEASON_SETTINGS } from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { seasonEndsAt } from './season.ts';
import { addAwakeTime, awakeTimeBetween, isNightTruce, isTruce } from './truce.ts';
import { addLocalDays, fromLocal, toLocal } from './zoned.ts';

export interface SeasonClock {
  /** Game hours per real hour. 1 = a normal season. */
  readonly speed: number;
  /** Night truce on or off. Paced seasons: `NIGHT_TRUCE`. Older ones: every army halts 01:00–09:00 Cairo. */
  readonly truce: boolean;
  /** A 7, 14 or 21 real-day season (`SEASON_PACES`). Absent in older and test seasons. */
  readonly paced?: true;
}

export interface SeasonSettings extends SeasonClock {
  /** Season length in game days. */
  readonly days: number;
}

export const NORMAL_CLOCK: SeasonClock = { speed: 1, truce: true };

export const DEFAULT_SEASON_SETTINGS: SeasonSettings = {
  days: SEASON_SETTINGS.days.default,
  speed: 1,
  truce: true,
};

const paceRule = (days: number) => SEASON_PACES.find((p) => p.days === days);

/** Settings of a 7, 14 or 21 day season; null for any other length. */
export function pacedSettings(days: number, truce = true): SeasonSettings | null {
  const rule = paceRule(days);
  return rule ? { days, speed: rule.pace, truce, paced: true } : null;
}

/** What a new room's first season is set to. */
export const NEW_SEASON_SETTINGS: SeasonSettings = {
  days: DEFAULT_SEASON_DAYS,
  speed: paceRule(DEFAULT_SEASON_DAYS)?.pace ?? 1,
  truce: true,
  paced: true,
};

/**
 * Settings of a season that has not started. A lobby saved before paced seasons existed (no `paced` key) takes
 * the new default; `paced: false` marks a custom test season set through the API.
 */
export function lobbySettingsFrom(config: unknown): SeasonSettings {
  return config && typeof config === 'object' && 'paced' in config
    ? seasonSettingsFrom(config)
    : NEW_SEASON_SETTINGS;
}

/** Reads the settings stored in `seasons.config`, falling back to a normal season for anything missing or bad. */
export function seasonSettingsFrom(config: unknown): SeasonSettings {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>;
  const days = Number(c['days']);
  const speed = Number(c['speed']);
  const { min, max } = SEASON_SETTINGS.days;
  const paced = c['paced'] === true ? pacedSettings(days, c['truce'] !== false) : null;
  if (paced) return paced;
  return {
    days: Number.isInteger(days) && days >= min && days <= max ? days : DEFAULT_SEASON_SETTINGS.days,
    speed: (SEASON_SETTINGS.speeds as readonly number[]).includes(speed) ? speed : 1,
    truce: typeof c['truce'] === 'boolean' ? c['truce'] : true,
  };
}

/**
 * Combat V2 (docs/decisions.md, 2026-12-05): the season fights with `BATTLE_SIM_V2` (cohesion, catapult). A separate
 * flag in `seasons.config` (default off) so `SeasonSettings` and its clients are unchanged.
 */
export const seasonCombatV2 = (config: unknown): boolean =>
  Boolean(config && typeof config === 'object' && (config as Record<string, unknown>)['combatV2'] === true);

/**
 * Combat V3 (2026-12-06): the season fights with `BATTLE_SIM_V3` (cavalry, abilities, synergies). A separate
 * flag in `seasons.config` (default off) so existing v4/v5 rooms stay untouched.
 */
export const seasonCombatV3 = (config: unknown): boolean =>
  Boolean(config && typeof config === 'object' && (config as Record<string, unknown>)['combatV3'] === true);

/**
 * Combat V4: the season fights with continuous tactical combat (`BATTLE_SIM_V4`, `simVersion: 7`).
 */
export const seasonCombatV4 = (config: unknown): boolean =>
  Boolean(config && typeof config === 'object' && (config as Record<string, unknown>)['combatV4'] === true);

/**
 * Combat V5 "Free-form Warfare": the season fights with the free-form simulator (`BATTLE_SIM_V5`, `simVersion: 8`).
 * Exclusive with V2/V3/V4 (the room settings keep only one on).
 */
export const seasonCombatV5 = (config: unknown): boolean =>
  Boolean(config && typeof config === 'object' && (config as Record<string, unknown>)['combatV5'] === true);

/**
 * Combat V6: 12v12 single fighters, 7 types, kingdom-wide levels (`simVersion: 10`). Exclusive with V2..V5.
 */
export const seasonCombatV6 = (config: unknown): boolean =>
  Boolean(config && typeof config === 'object' && (config as Record<string, unknown>)['combatV6'] === true);

/** Checks settings sent by the room owner. Returns an error code or null. */
export function validateSeasonSettings(
  s: Partial<SeasonSettings> & { combatV2?: unknown; combatV3?: unknown },
): 'bad_days' | 'bad_speed' | 'bad_truce' | 'bad_combat_v2' | 'bad_combat_v3' | null {
  const { min, max } = SEASON_SETTINGS.days;
  if (s.days !== undefined && (!Number.isInteger(s.days) || s.days < min || s.days > max)) return 'bad_days';
  if (s.speed !== undefined && !(SEASON_SETTINGS.speeds as readonly number[]).includes(s.speed))
    return 'bad_speed';
  if (s.truce !== undefined && typeof s.truce !== 'boolean') return 'bad_truce';
  if (s.combatV2 !== undefined && typeof s.combatV2 !== 'boolean') return 'bad_combat_v2';
  if (s.combatV3 !== undefined && typeof s.combatV3 !== 'boolean') return 'bad_combat_v3';
  return null;
}

export const clockOf = (s: SeasonClock): SeasonClock => ({
  speed: s.speed,
  truce: s.truce,
  ...(s.paced ? { paced: true as const } : {}),
});

/** Game days per real day: 1 in a paced season, where only the economy runs faster. */
export const daySpeed = (clock: { speed: number; paced?: boolean }): number =>
  clock.paced ? 1 : Math.max(1, clock.speed);

/** Real ms of a rule that paced seasons keep in real hours (offers, notices, shields, hunger…). */
export const fixedHoursMs = (clock: SeasonClock, hours: number): number =>
  (hours * 3_600_000) / daySpeed(clock);

/** The shield blocks and pact lengths of this season. */
export const paceRules = (clock: SeasonClock) =>
  SEASON_PACES.find((p) => clock.paced && p.pace === clock.speed) ?? SEASON_PACES[2];

/** Do armies halt on the road at night? Only in older seasons; a paced one holds attacks on players instead. */
const haltsAtNight = (clock: SeasonClock): boolean => clock.truce && !clock.paced;

/** A game-time duration in real milliseconds. */
export const realMs = (clock: SeasonClock, gameMs: number): number => gameMs / clock.speed;

/** A game-time hour count in real milliseconds. */
export const realHoursMs = (clock: SeasonClock, gameHours: number): number =>
  (gameHours * 3_600_000) / clock.speed;

/** A per-game-hour rate as a per-real-hour rate. */
export const realRate = (clock: SeasonClock, perGameHour: number): number => perGameHour * clock.speed;

/** Real season length in ms. */
export const seasonRealMs = (s: SeasonSettings): number => (s.days * 86_400_000) / daySpeed(s);

/** When a season starting now ends. Paced seasons end at 22:00 Cairo on their last day (the start day is day 1). */
export const seasonEndFor = (s: SeasonSettings, startsAt: UtcMillis): UtcMillis =>
  s.paced ? seasonEndsAt(startsAt, s.days) : startsAt + seasonRealMs(s);

/** Is the night truce on at `t` for this season? */
export const truceAt = (clock: SeasonClock, t: UtcMillis): boolean =>
  clock.truce && (clock.paced ? isNightTruce(t) : isTruce(t));

/**
 * When something needing `gameMs` of awake game time, starting at `start`, finishes in real time.
 * With the truce on, the clock stops from 01:00 to 09:00 Cairo.
 */
export function addAwakeGameTime(clock: SeasonClock, start: UtcMillis, gameMs: number): UtcMillis {
  const ms = realMs(clock, gameMs);
  return haltsAtNight(clock) ? addAwakeTime(start, ms) : start + Math.max(0, ms);
}

/** Real awake time between two instants: the truce is left out only when it is on. */
export const awakeBetween = (clock: SeasonClock, start: UtcMillis, end: UtcMillis): number =>
  haltsAtNight(clock) ? awakeTimeBetween(start, end) : Math.max(0, end - start);

/** `start` plus `realMsAwake` of real awake time (already in real ms, not scaled). */
export const addAwake = (clock: SeasonClock, start: UtcMillis, realMsAwake: number): UtcMillis =>
  haltsAtNight(clock) ? addAwakeTime(start, realMsAwake) : start + Math.max(0, realMsAwake);

const localDayIndex = (t: UtcMillis): number => {
  const l = toLocal(t, GAME_TIME_ZONE);
  return Date.UTC(l.year, l.month - 1, l.day) / 86_400_000;
};

/** When season day `day` (1-based) ends: Cairo midnight in a paced season, else whole game days from the start. */
export function seasonDayEndsAt(clock: SeasonClock, startsAt: UtcMillis, day: number): UtcMillis {
  if (!clock.paced) return startsAt + realHoursMs(clock, day * 24);
  const next = addLocalDays(toLocal(startsAt, GAME_TIME_ZONE), day);
  return fromLocal({ ...next, hour: 0, minute: 0 }, GAME_TIME_ZONE);
}

/**
 * The season's game day for the day chip: `total` from the season length (real ms × speed), `day` from the real
 * time gone since the start × speed. A paced season counts Cairo calendar days instead. Both are clamped (1 ≤ day ≤ total). A payload without a clock is speed 1.
 */
export function seasonDayInfo(
  season: { startsAt: number; endsAt: number; clock?: { speed: number; paced?: boolean } },
  now: UtcMillis,
): { day: number; total: number } {
  if (season.clock?.paced) {
    const first = localDayIndex(season.startsAt);
    const total = Math.max(1, localDayIndex(season.endsAt) - first + 1);
    return { day: Math.max(1, Math.min(total, localDayIndex(now) - first + 1)), total };
  }
  const speed = Math.max(1, season.clock?.speed ?? 1);
  const dayMs = 86_400_000;
  const total = Math.max(1, Math.round(((season.endsAt - season.startsAt) * speed) / dayMs));
  const day = Math.floor(((now - season.startsAt) * speed) / dayMs) + 1;
  return { day: Math.max(1, Math.min(total, day)), total };
}
