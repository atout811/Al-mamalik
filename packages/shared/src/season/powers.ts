/** The powers as a season's rule (owner's idea 2026-12-31): how far a kingdom has come to each, and which it may use. */
import { CORRIDOR, POWER_IDS, type PowerId } from '../config/powers.ts';

/** `seasons.config.powers`: set when the season starts, never changed after. Always together with `config.assault`. */
export const seasonHasPowers = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'powers' in config && config.powers === true;

/**
 * `seasons.config.corridors`: which corridors can be walked in this season, written down when it starts. The seasons that
 * started before the others were built have only the storm's.
 */
export function corridorsOf(config: unknown): readonly PowerId[] {
  if (!seasonHasPowers(config)) return [];
  const { corridors } = config as { corridors?: unknown };
  if (!Array.isArray(corridors)) return CORRIDOR.first;
  return CORRIDOR.built.filter((p) => corridors.includes(p));
}

/** One corridor, as the kingdom that walks it sees it. */
export interface CorridorView {
  readonly power: PowerId;
  /** Stages won. */
  readonly stage: number;
  /** What is left of its beast; null: nobody touched her. */
  readonly beastLeft: number | null;
  /** The one battle he may try the power in is behind him. */
  readonly tried: boolean;
}
export const freshCorridor = (power: PowerId): CorridorView => ({
  power,
  stage: 0,
  beastLeft: null,
  tried: false,
});

/** Kept until the season ends. */
export const ownsPower = (c: CorridorView): boolean => c.stage >= CORRIDOR.stages;
/** For one battle. */
export const mayTryPower = (c: CorridorView): boolean =>
  !ownsPower(c) && c.stage >= CORRIDOR.trialAfter && !c.tried;
/** What he can take into a battle now: his own first, in the usual order. */
export function powersFor(all: readonly CorridorView[]): { readonly id: PowerId; readonly once: boolean }[] {
  const of = (ok: (c: CorridorView) => boolean, once: boolean) =>
    POWER_IDS.flatMap((id) => (all.some((c) => c.power === id && ok(c)) ? [{ id, once }] : []));
  return [...of(ownsPower, false), ...of(mayTryPower, true)];
}
