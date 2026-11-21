import { MS_PER_HOUR } from '@mamalik/shared';

export interface JumpInput {
  /** Current game time. */
  gameNow: number;
  /** Earliest pending scheduled event, or null when the queue is empty. */
  nextEventAt: number | null;
  /** When each scripted bot next wants to act. */
  wakes: readonly number[];
  /** Fixed stops (media checkpoints, the season end). */
  stops: readonly number[];
  /** Never jump further than this in one step, so chained events are processed in order. */
  maxStepMs?: number;
}

/**
 * Where to move the clock when nobody is acting: the nearest event, bot wake time or stop, or
 * `null` when something is already due (nothing to skip). Pure, so it can be tested without a server.
 */
export function planJump({
  gameNow,
  nextEventAt,
  wakes,
  stops,
  maxStepMs = 24 * MS_PER_HOUR,
}: JumpInput): number | null {
  const candidates = [...(nextEventAt === null ? [] : [nextEventAt]), ...wakes, ...stops];
  if (candidates.some((t) => t <= gameNow)) return null;
  if (!candidates.length) return gameNow + maxStepMs;
  return Math.min(Math.min(...candidates), gameNow + maxStepMs);
}

/** True when no human or agent seat has acted for `idleMs` of real time. */
export function isIdle(realNow: number, lastActionAt: number, idleMs: number): boolean {
  return realNow - lastActionAt >= idleMs;
}

/** Real milliseconds until the clock reaches `fireAt`, clamped so a worker poll never sleeps too long or spins. */
export function pollDelay(fireAt: number | null, gameNow: number, speed: number, paused: boolean): number {
  const max = 1000;
  if (fireAt === null || paused || speed <= 0) return max;
  return Math.max(20, Math.min(max, Math.ceil((fireAt - gameNow) / speed)));
}
