import { MIN_STORAGE_CAP, STORAGE_HOURS, type ResourceId } from '../config/resources.ts';

export type KingdomResources = Record<ResourceId, ResourceState>;

/** Milliseconds since the Unix epoch, UTC. All game time in `shared` uses this. */
export type UtcMillis = number;

export const MS_PER_HOUR = 3_600_000;

/**
 * One resource of one kingdom, stored lazily (CLAUDE.md architecture rule 2).
 * Nothing ticks: the value at any moment is derived from these four fields.
 */
export interface ResourceState {
  /** Stock at `updatedAt`. */
  readonly amount: number;
  /** Net change per hour. Can be negative (army upkeep eating more food than farms make). */
  readonly ratePerHour: number;
  /** Maximum stock that production can reach. */
  readonly cap: number;
  readonly updatedAt: UtcMillis;
}

function assertFinite(state: ResourceState, now: UtcMillis): void {
  for (const [name, value] of [
    ['amount', state.amount],
    ['ratePerHour', state.ratePerHour],
    ['cap', state.cap],
    ['updatedAt', state.updatedAt],
    ['now', now],
  ] as const) {
    if (!Number.isFinite(value)) throw new RangeError(`currentAmount: ${name} must be finite, got ${value}`);
  }
}

/**
 * Stock at `now`: `min(cap, amount + rate × elapsed)`, with two edge rules:
 *
 * - Production never pushes stock past `cap`; one-off refunds can create overflow.
 * - A negative rate drains stock down to 0 and no further.
 * - When capacity falls, callers settle at the old capacity before applying the new one.
 *
 * `now` earlier than `updatedAt` counts as no time passing. The result is not rounded; round for display.
 */
export function currentAmount(state: ResourceState, now: UtcMillis): number {
  assertFinite(state, now);
  const elapsedHours = Math.max(0, now - state.updatedAt) / MS_PER_HOUR;
  const projected = state.amount + state.ratePerHour * elapsedHours;

  if (state.ratePerHour < 0) return Math.max(0, projected);
  if (state.amount >= state.cap) return state.amount;
  return Math.min(state.cap, projected);
}

/**
 * Fold elapsed production into `amount` and move `updatedAt` to `now`.
 * Call this before changing `ratePerHour` or `cap`, or before spending.
 */
export function settle(state: ResourceState, now: UtcMillis): ResourceState {
  return {
    ...state,
    amount: currentAmount(state, now),
    updatedAt: Math.max(state.updatedAt, now),
  };
}

/** Apply a new capacity after settling at the old rate and capacity. */
export function changeCapacity(state: ResourceState, cap: number): ResourceState {
  return { ...state, cap, amount: cap < state.cap ? Math.min(state.amount, cap) : state.amount };
}

/** Storage cap for a production rate: STORAGE_HOURS of production, never below `floor`. */
export function capForRate(ratePerHour: number, floor: number = MIN_STORAGE_CAP): number {
  return Math.max(floor, ratePerHour * STORAGE_HOURS);
}
