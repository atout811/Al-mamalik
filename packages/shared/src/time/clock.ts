/**
 * Season clock: a room can run a short, fast test season (docs/decisions.md, 2026-12-02).
 *
 * Every rule in `config` is written in game time. A season with speed N runs N game hours per real hour:
 * production rates are multiplied by N and every duration (build, training, march, protection, pacts…) is
 * divided by N. Stock caps stay in units, so the 12-hour cap fills in 12/N real hours.
 * The night truce is a real-world rule (people sleep), so it is a separate switch, not scaled.
 */
import { SEASON_SETTINGS } from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addAwakeTime, awakeTimeBetween, isTruce } from './truce.ts';

export interface SeasonClock {
  /** Game hours per real hour. 1 = a normal season. */
  readonly speed: number;
  /** Night truce (01:00–09:00 Cairo) on or off. */
  readonly truce: boolean;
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

/** Reads the settings stored in `seasons.config`, falling back to a normal season for anything missing or bad. */
export function seasonSettingsFrom(config: unknown): SeasonSettings {
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>;
  const days = Number(c['days']);
  const speed = Number(c['speed']);
  const { min, max } = SEASON_SETTINGS.days;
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

export const clockOf = (s: SeasonClock): SeasonClock => ({ speed: s.speed, truce: s.truce });

/** A game-time duration in real milliseconds. */
export const realMs = (clock: SeasonClock, gameMs: number): number => gameMs / clock.speed;

/** A game-time hour count in real milliseconds. */
export const realHoursMs = (clock: SeasonClock, gameHours: number): number =>
  (gameHours * 3_600_000) / clock.speed;

/** A per-game-hour rate as a per-real-hour rate. */
export const realRate = (clock: SeasonClock, perGameHour: number): number => perGameHour * clock.speed;

/** Real season length in ms. */
export const seasonRealMs = (s: SeasonSettings): number => (s.days * 86_400_000) / s.speed;

/** Is the night truce on at `t` for this season? */
export const truceAt = (clock: SeasonClock, t: UtcMillis): boolean => clock.truce && isTruce(t);

/**
 * When something needing `gameMs` of awake game time, starting at `start`, finishes in real time.
 * With the truce on, the clock stops from 01:00 to 09:00 Cairo.
 */
export function addAwakeGameTime(clock: SeasonClock, start: UtcMillis, gameMs: number): UtcMillis {
  const ms = realMs(clock, gameMs);
  return clock.truce ? addAwakeTime(start, ms) : start + Math.max(0, ms);
}

/** Real awake time between two instants: the truce is left out only when it is on. */
export const awakeBetween = (clock: SeasonClock, start: UtcMillis, end: UtcMillis): number =>
  clock.truce ? awakeTimeBetween(start, end) : Math.max(0, end - start);

/** `start` plus `realMsAwake` of real awake time (already in real ms, not scaled). */
export const addAwake = (clock: SeasonClock, start: UtcMillis, realMsAwake: number): UtcMillis =>
  clock.truce ? addAwakeTime(start, realMsAwake) : start + Math.max(0, realMsAwake);

/**
 * The season's game day for the day chip: `total` from the season length (real ms × speed), `day` from the real
 * time gone since the start × speed. Both are clamped (1 ≤ day ≤ total). A payload without a clock is speed 1.
 */
export function seasonDayInfo(
  season: { startsAt: number; endsAt: number; clock?: { speed: number } },
  now: UtcMillis,
): { day: number; total: number } {
  const speed = Math.max(1, season.clock?.speed ?? 1);
  const dayMs = 86_400_000;
  const total = Math.max(1, Math.round(((season.endsAt - season.startsAt) * speed) / dayMs));
  const day = Math.floor(((now - season.startsAt) * speed) / dayMs) + 1;
  return { day: Math.max(1, Math.min(total, day)), total };
}
