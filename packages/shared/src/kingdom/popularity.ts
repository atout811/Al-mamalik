/**
 * Popularity rules: pure functions, no I/O. Popularity and population are lazy like resources: the stored
 * state only changes when somebody settles it, and settling replays the elapsed time in fixed clock-aligned
 * steps, so settling at any moments gives the same answer. The worker is only asked to wake up at the times
 * `nextPopularityWatch` names (a festival ends, a harsh setting lapses, a defeat is forgotten).
 */
import {
  FESTIVALS,
  FOOD_PER_PERSON_PER_HOUR,
  POPULARITY,
  RATIONS,
  TAXES,
  type FestivalKind,
  type Mood,
  type RationLevel,
  type TaxLevel,
} from '../config/popularity.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { administration } from '../map/expansion.ts';

export interface PeopleState {
  readonly popularity: number;
  /** Fractional while settling; show it rounded down. */
  readonly population: number;
  readonly updatedAt: UtcMillis;
}

export interface PopularityInputs {
  readonly tax: TaxLevel;
  readonly ration: RationLevel;
  /** When the player last set taxes or rations. Null = long ago. */
  readonly settingsAt: UtcMillis | null;
  readonly festival: { readonly kind: FestivalKind; readonly until: UtcMillis } | null;
  readonly lastDefeatAt: UtcMillis | null;
  /** When the food runs out (null = it does not). Famine hurts from then on. */
  readonly foodEmptyAt: UtcMillis | null;
  readonly populationCap: number;
  /** Soldiers, counted inside the population. */
  readonly military: number;
  readonly ownedRegions?: number;
  /** Where the capital's buildings stand: market by the houses, workshops crowding them (M6 batch B). */
  readonly layoutMod?: number;
}

export type PopularityReasonKind =
  'tax' | 'ration' | 'festival' | 'defeat' | 'famine' | 'crowding' | 'grace' | 'administration' | 'layout';
export interface PopularityReason {
  readonly kind: PopularityReasonKind;
  /** Points added to (or taken from) the target popularity. */
  readonly value: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const graceMs = POPULARITY.harshGraceHours * MS_PER_HOUR;

/** Harsh settings lapse to normal once the player has been away `harshGraceHours`. */
export function graceEndsAt(inputs: PopularityInputs): UtcMillis | null {
  if (inputs.settingsAt === null) return null;
  const harsh = TAXES[inputs.tax].harsh || RATIONS[inputs.ration].harsh;
  return harsh ? inputs.settingsAt + graceMs : null;
}

export function effectiveSettings(
  inputs: PopularityInputs,
  at: UtcMillis,
): { tax: TaxLevel; ration: RationLevel } {
  const lapsed = inputs.settingsAt !== null && at >= inputs.settingsAt + graceMs;
  return {
    tax: lapsed && TAXES[inputs.tax].harsh ? 'normal' : inputs.tax,
    ration: lapsed && RATIONS[inputs.ration].harsh ? 'normal' : inputs.ration,
  };
}

/** Every plus and minus on the target popularity at `at`, for the meter. */
export function popularityReasons(
  inputs: PopularityInputs,
  population: number,
  at: UtcMillis,
): PopularityReason[] {
  const eff = effectiveSettings(inputs, at);
  const out: PopularityReason[] = [];
  const tax = TAXES[eff.tax].popularity;
  const ration = RATIONS[eff.ration].popularity;
  if (tax) out.push({ kind: 'tax', value: tax });
  if (ration) out.push({ kind: 'ration', value: ration });
  if (eff.tax !== inputs.tax || eff.ration !== inputs.ration) out.push({ kind: 'grace', value: 0 });
  if (inputs.festival && at < inputs.festival.until)
    out.push({ kind: 'festival', value: FESTIVALS[inputs.festival.kind].popularity });
  if (inputs.lastDefeatAt !== null && at < inputs.lastDefeatAt + POPULARITY.defeatHours * MS_PER_HOUR)
    out.push({ kind: 'defeat', value: POPULARITY.defeatPenalty });
  if (inputs.foodEmptyAt !== null && at >= inputs.foodEmptyAt)
    out.push({ kind: 'famine', value: POPULARITY.famineMod });
  const admin = administration(inputs.ownedRegions ?? 0).popularity;
  if (admin) out.push({ kind: 'administration', value: admin });
  if (inputs.layoutMod) out.push({ kind: 'layout', value: inputs.layoutMod });
  const fill = inputs.populationCap > 0 ? population / inputs.populationCap : 0;
  if (fill > POPULARITY.crowdingFrom) {
    const share = Math.min(1, (fill - POPULARITY.crowdingFrom) / (1 - POPULARITY.crowdingFrom));
    out.push({ kind: 'crowding', value: Math.round(POPULARITY.crowdingMax * share * 10) / 10 });
  }
  return out;
}

export function targetPopularity(inputs: PopularityInputs, population: number, at: UtcMillis): number {
  const sum = popularityReasons(inputs, population, at).reduce((s, r) => s + r.value, 0);
  return clamp(POPULARITY.neutral + sum, POPULARITY.min, POPULARITY.max);
}

export function bandOf(popularity: number): (typeof POPULARITY.bands)[number] {
  return (
    POPULARITY.bands.find((b) => popularity >= b.from) ??
    (POPULARITY.bands[POPULARITY.bands.length - 1] as (typeof POPULARITY.bands)[number])
  );
}
export const moodOf = (popularity: number): Mood => bandOf(popularity).mood;

/** Share of the population that arrives (+) or leaves (−) each hour at this popularity. */
export const populationRatePerHour = (popularity: number): number => bandOf(popularity).ratePerHour;

function peopleChange(state: PeopleState, inputs: PopularityInputs): number {
  const rate = populationRatePerHour(state.popularity);
  if (rate > 0 && state.population >= inputs.populationCap) return 0;
  if (rate < 0 && state.population <= Math.max(POPULARITY.minPopulation, inputs.military)) return 0;
  return state.population * rate;
}

function step(state: PeopleState, inputs: PopularityInputs, to: UtcMillis): PeopleState {
  const hours = (to - state.updatedAt) / MS_PER_HOUR;
  const target = targetPopularity(inputs, state.population, state.updatedAt);
  const move = POPULARITY.maxChangePerHour * hours;
  const popularity = clamp(state.popularity + clamp(target - state.popularity, -move, move), 0, 100);
  const rate = populationRatePerHour(popularity);
  let population = state.population;
  if (rate > 0) {
    population = Math.max(population, Math.min(inputs.populationCap, population * (1 + rate * hours)));
  } else if (rate < 0) {
    const floor = Math.max(POPULARITY.minPopulation, inputs.military);
    population = Math.min(population, Math.max(floor, population * (1 + rate * hours)));
  }
  return { popularity, population, updatedAt: to };
}

/**
 * Replays `state.updatedAt → to` in clock-aligned steps. `updatedAt` of the result is the last whole step
 * (or unchanged), so the next call carries on exactly where this one stopped.
 */
export function advancePeople(state: PeopleState, inputs: PopularityInputs, to: UtcMillis): PeopleState {
  const grid = POPULARITY.stepMinutes * 60_000;
  let s = state;
  for (let next = Math.floor(s.updatedAt / grid) * grid + grid; next <= to; next += grid) {
    s = step(s, inputs, next);
  }
  return s;
}

/** Gold the people pay (negative with gifts) and food they eat, per hour, from the settings in force at `at`. */
export function peopleRates(
  population: number,
  inputs: PopularityInputs,
  at: UtcMillis,
): { gold: number; food: number } {
  const eff = effectiveSettings(inputs, at);
  const people = Math.floor(population);
  return {
    gold: people * TAXES[eff.tax].goldPerPerson,
    food: people * FOOD_PER_PERSON_PER_HOUR * RATIONS[eff.ration].foodFactor,
  };
}

/** Soldiers come out of the people: how many more can be trained before too few are left to work. */
export function recruitHeadroom(population: number, military: number): number {
  return Math.floor(population) - military - POPULARITY.minWorkers;
}

/** When the worker should next look at this kingdom's people, or null when nothing will change. */
export function nextPopularityWatch(
  state: PeopleState,
  inputs: PopularityInputs,
  now: UtcMillis,
): UtcMillis | null {
  const times: number[] = [];
  const grace = graceEndsAt(inputs);
  if (grace !== null) times.push(grace);
  if (inputs.festival) times.push(inputs.festival.until);
  if (inputs.lastDefeatAt !== null) times.push(inputs.lastDefeatAt + POPULARITY.defeatHours * MS_PER_HOUR);
  const future = times.filter((t) => t > now);
  const target = targetPopularity(inputs, state.population, now);
  const movingPopularity = Math.abs(target - state.popularity) > 0.5;
  if (movingPopularity || peopleChange(state, inputs) !== 0)
    future.push(now + POPULARITY.recheckHours * MS_PER_HOUR);
  return future.length ? Math.min(...future) : null;
}

export interface PopularityView {
  readonly popularity: number;
  readonly target: number;
  readonly mood: Mood;
  /** People per hour, signed. */
  readonly populationChangePerHour: number;
  readonly reasons: readonly PopularityReason[];
  readonly goldPerHour: number;
  readonly foodPerHour: number;
}

export function popularityView(state: PeopleState, inputs: PopularityInputs, at: UtcMillis): PopularityView {
  const reasons = popularityReasons(inputs, state.population, at);
  const rates = peopleRates(state.population, inputs, at);
  return {
    popularity: state.popularity,
    target: targetPopularity(inputs, state.population, at),
    mood: moodOf(state.popularity),
    populationChangePerHour: Math.round(peopleChange(state, inputs) * 10) / 10,
    reasons,
    goldPerHour: rates.gold,
    foodPerHour: rates.food,
  };
}
