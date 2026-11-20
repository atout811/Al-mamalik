/**
 * Wall-clock time in the game's time zone (Africa/Cairo, which has summer time since 2023).
 * The database stores UTC only (rule 6); these helpers convert for truce hours, season end and display.
 * Uses Intl, which is deterministic for a given tz database, so it is safe in `shared`.
 */
import { GAME_TIME_ZONE } from '../config/season.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';

export interface LocalDateTime {
  readonly year: number;
  /** 1–12 */
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The local wall-clock time of a UTC instant. */
export function toLocal(utc: UtcMillis, timeZone: string = GAME_TIME_ZONE): LocalDateTime {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(utc)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts['year'] ?? 0,
    month: parts['month'] ?? 0,
    day: parts['day'] ?? 0,
    hour: parts['hour'] ?? 0,
    minute: parts['minute'] ?? 0,
  };
}

function offsetMs(utc: UtcMillis, timeZone: string): number {
  const l = toLocal(utc, timeZone);
  const asIfUtc = Date.UTC(l.year, l.month - 1, l.day, l.hour, l.minute);
  return asIfUtc - (utc - (utc % 60_000));
}

/**
 * The UTC instant of a local wall-clock time. For a time skipped by a summer-time jump the result is
 * shifted forward by the jump; for a time that happens twice, the first one is returned.
 */
export function fromLocal(local: LocalDateTime, timeZone: string = GAME_TIME_ZONE): UtcMillis {
  const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  // Two passes settle the offset across a DST boundary.
  const first = naive - offsetMs(naive, timeZone);
  const second = naive - offsetMs(first, timeZone);
  return Math.min(first, second);
}

/** Adds whole calendar days to a local date (month/year rollover handled). */
export function addLocalDays(local: LocalDateTime, days: number): LocalDateTime {
  const d = new Date(Date.UTC(local.year, local.month - 1, local.day + days));
  return { ...local, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
