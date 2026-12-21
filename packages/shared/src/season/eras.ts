import { SEASON_ERAS, type SeasonEraDef, type SeasonEraId } from '../config/eras.ts';
import type { V6xType } from '../config/battleSimHex.ts';

export interface SeasonEraState {
  readonly era: SeasonEraDef;
  readonly nextEra: SeasonEraDef | null;
  /** Milliseconds until the next era opens, or 0 in Era 3. */
  readonly nextEraInMs: number;
  /** Overall season progress clamped to 0..1. */
  readonly progress: number;
}

/** Resolve which of the 3 eras a season is currently in, scaling cleanly to 7d / 14d / 21d. */
export function resolveSeasonEra(elapsedMs: number, totalSeasonMs: number): SeasonEraState {
  const safeTotal = Math.max(1, totalSeasonMs);
  const progress = Math.max(0, Math.min(1, elapsedMs / safeTotal));
  let current: SeasonEraDef = SEASON_ERAS[0];
  let next: SeasonEraDef | null = SEASON_ERAS[1];

  if (progress >= SEASON_ERAS[2].startFraction) {
    current = SEASON_ERAS[2];
    next = null;
  } else if (progress >= SEASON_ERAS[1].startFraction) {
    current = SEASON_ERAS[1];
    next = SEASON_ERAS[2];
  }

  const nextEraInMs = next
    ? Math.max(0, Math.ceil(next.startFraction * safeTotal - Math.max(0, elapsedMs)))
    : 0;
  return { era: current, nextEra: next, nextEraInMs, progress };
}

export function eraById(id: SeasonEraId): SeasonEraDef {
  return SEASON_ERAS[id - 1] ?? SEASON_ERAS[0];
}

export function unlockedV6UnitsForEra(id: SeasonEraId): readonly V6xType[] {
  return eraById(id).unlockedUnits;
}

export function isV6UnitUnlockedInEra(unit: V6xType, id: SeasonEraId): boolean {
  return eraById(id).unlockedUnits.includes(unit);
}

/** Legacy seasons keep their full roster. New seasons bind it to the server's start and end times. */
export interface EraSeason {
  readonly arabianDawn?: boolean;
  readonly startsAt: number;
  readonly endsAt: number;
}

export function unitsAtSeasonTime(season: EraSeason | undefined, now: number): readonly V6xType[] {
  if (!season?.arabianDawn) return SEASON_ERAS[2].unlockedUnits;
  return resolveSeasonEra(now - season.startsAt, season.endsAt - season.startsAt).era.unlockedUnits;
}
