import {
  ERA_RULES,
  SEASON_ERAS,
  SEASON_ERAS_V2,
  type SeasonEraDef,
  type SeasonEraId,
} from '../config/eras.ts';
import { GAME_TIME_ZONE } from '../config/season.ts';
import { daySpeed, type SeasonSettings } from '../time/clock.ts';
import { addLocalDays, fromLocal, toLocal } from '../time/zoned.ts';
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

/** When each part of a season opens, fixed at its start and stored in `seasons.config.eraPlan`. */
export interface EraPlan {
  /** Second era: attacks between players, Haddam and Balsam. */
  readonly warAt: number;
  /** Traps and relics. 0 in a season with a battle kit: its buffs and traps are open from the first day. */
  readonly secretsAt: number;
  /** Third era: the castle. */
  readonly castleAt: number;
}

/** The opening times of a season that starts now. Paced seasons open at 09:00 Cairo; test seasons use game days. */
export function planEras(settings: SeasonSettings, startsAt: number, endsAt: number): EraPlan {
  const landDays = ERA_RULES.landDays.find((r) => settings.days >= r.minDays)?.days ?? 1;
  if (settings.paced) {
    const start = toLocal(startsAt, GAME_TIME_ZONE);
    const opening = (days: number, from = start) =>
      fromLocal({ ...addLocalDays(from, days), hour: ERA_RULES.openHour, minute: 0 }, GAME_TIME_ZONE);
    const war = landDays + (start.hour >= ERA_RULES.lateStartHour ? 1 : 0);
    return {
      warAt: opening(war),
      secretsAt: opening(war + ERA_RULES.secretsAfterDays),
      // The season's last day counts as one of the castle days.
      castleAt: opening(1 - ERA_RULES.castleDays, toLocal(endsAt, GAME_TIME_ZONE)),
    };
  }
  // A test season too short for whole days keeps the shape of a 7-day one.
  const day = settings.days >= 7 ? 86_400_000 / daySpeed(settings) : (endsAt - startsAt) / 7;
  return {
    warAt: Math.round(startsAt + landDays * day),
    secretsAt: Math.round(startsAt + (landDays + ERA_RULES.secretsAfterDays) * day),
    castleAt: Math.round(endsAt - ERA_RULES.castleDays * day),
  };
}

/** Reads the plan stored in `seasons.config`; null for a season from before the redesign. */
export function eraPlanFrom(config: unknown): EraPlan | null {
  const raw = config && typeof config === 'object' && 'eraPlan' in config ? config.eraPlan : null;
  if (!raw || typeof raw !== 'object') return null;
  const { warAt, secretsAt, castleAt } = raw as Record<string, unknown>;
  return typeof warAt === 'number' && typeof secretsAt === 'number' && typeof castleAt === 'number'
    ? { warAt, secretsAt, castleAt }
    : null;
}

/** Legacy seasons keep their full roster. New seasons bind it to the server's start and end times. */
export interface EraSeason {
  readonly arabianDawn?: boolean;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly eraPlan?: EraPlan | null;
}

/** The era of a season at `now`: by its own plan, or by the old table when it has none. */
export function eraOfSeason(season: EraSeason, now: number): SeasonEraState {
  const plan = season.eraPlan;
  if (!plan) return resolveSeasonEra(now - season.startsAt, season.endsAt - season.startsAt);
  const index = now >= plan.castleAt ? 2 : now >= plan.warAt ? 1 : 0;
  const nextAt = index === 0 ? plan.warAt : index === 1 ? plan.castleAt : now;
  return {
    era: { ...SEASON_ERAS_V2[index], trapsAndRelicsOpen: now >= plan.secretsAt },
    nextEra: SEASON_ERAS_V2[index + 1] ?? null,
    nextEraInMs: Math.max(0, nextAt - now),
    progress: Math.max(
      0,
      Math.min(1, (now - season.startsAt) / Math.max(1, season.endsAt - season.startsAt)),
    ),
  };
}

/** Until when players cannot attack each other; null once they can (and always in older seasons). */
export const eraPeaceUntil = (plan: EraPlan | null | undefined, now: number): number | null =>
  plan && now < plan.warAt ? plan.warAt : null;

/** What opens at a moment of the plan, for the push, the journal and the card on the map. */
export type EraOpening = 'war' | 'secrets' | 'castle';
export const eraOpenings = (plan: EraPlan): readonly { kind: EraOpening; at: number }[] => [
  { kind: 'war', at: plan.warAt },
  ...(plan.secretsAt > 0 ? [{ kind: 'secrets' as const, at: plan.secretsAt }] : []),
  { kind: 'castle', at: plan.castleAt },
];

export const ERA_OPENING_AR: Readonly<Record<EraOpening, { title: string; line: string }>> = {
  war: { title: 'الحرب اتفتحت', line: 'بدأ عصر العهود: الهجوم بين الممالك مسموح، وهدّام وبلسم اتفتحوا' },
  secrets: { title: 'الفخاخ والآثار اتفتحت', line: 'جهّز أثر لجيشك وفخ لأرضك قبل ما القلعة تفتح' },
  castle: { title: 'القلعة اتفتحت', line: 'بدأ عصر القلعة: واحد بس اللي هيقعد فيها، وآخر ليلة نقطها بالضعف' },
};

export function unitsAtSeasonTime(season: EraSeason | undefined, now: number): readonly V6xType[] {
  if (!season?.arabianDawn) return SEASON_ERAS[2].unlockedUnits;
  return eraOfSeason(season, now).era.unlockedUnits;
}
