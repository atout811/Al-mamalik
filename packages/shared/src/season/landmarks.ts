import { LANDMARKS, type CastlePower, type LandmarkKind } from '../config/landmarks.ts';
import { SEASON_ERAS } from '../config/eras.ts';
import { daySpeed, type SeasonClock } from '../time/clock.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';

/** Is this a landmark season? Missing or anything but `true` = the old key-site rules. */
export const seasonHasLandmarks = (config: unknown): boolean =>
  !!config && typeof config === 'object' && (config as Record<string, unknown>)['landmarks'] === true;

/** Points for one player's landmarks at a reading: the best in full, the second at half, the rest nothing. */
export function landmarkPoints(kinds: readonly LandmarkKind[], finalNight = false): number {
  const total = kinds
    .map((k) => LANDMARKS.points[k])
    .sort((a, b) => b - a)
    .reduce((sum, points, i) => sum + points * (LANDMARKS.rankShare[i] ?? 0), 0);
  return Math.round(total * (finalNight ? LANDMARKS.finalNightMultiplier : 1));
}

/** Held long enough to pay at `at`? `heldSince` null = nobody has taken it. */
export const heldLongEnough = (heldSince: UtcMillis | null, at: UtcMillis, clock: SeasonClock): boolean =>
  heldSince !== null && at - heldSince >= (LANDMARKS.minHeldHours * 3_600_000) / daySpeed(clock);

export const castleOpensAt = (season: { startsAt: UtcMillis; endsAt: UtcMillis }): UtcMillis => {
  const era = SEASON_ERAS.find((e) => e.id === LANDMARKS.castleOpensEra);
  return season.startsAt + Math.ceil((era?.startFraction ?? 0) * (season.endsAt - season.startsAt));
};

/** The castle holder's cut of a purchase, on top of what today already brought. */
export const marketCut = (goldSpent: number, earnedToday: number): number =>
  Math.max(
    0,
    Math.min(Math.floor(goldSpent * LANDMARKS.market.share), LANDMARKS.market.dailyCap - earnedToday),
  );

export interface LandmarkView {
  readonly regionId: string;
  readonly kind: LandmarkKind;
  readonly name: string;
  readonly ownerId: string | null;
  readonly heldSince: UtcMillis | null;
  /** The castle's opening; null once it (or a tower, always) can be attacked. */
  readonly opensAt: UtcMillis | null;
  /** Castle only: who may use a power until `powerUntil`, and which one they announced. */
  readonly powerHolderId?: string | null;
  readonly powerUntil?: UtcMillis | null;
  readonly power?: CastlePower | null;
}

/** One attack on the road, as the lighthouse shows it: who against which region, never how many. */
export interface LighthouseSighting {
  readonly attackerKingdomId: string;
  readonly targetRegionId: string;
}

export interface LandmarksView {
  readonly places: readonly LandmarkView[];
  /** Only for the holder of the lighthouse power. */
  readonly sightings?: readonly LighthouseSighting[];
}
