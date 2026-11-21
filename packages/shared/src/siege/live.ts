/**
 * Watching a battle live (M5 step 7). The sim ran once when the armies met and the whole log is stored. These
 * pure helpers say how long it lasts in game time, how far it has got, and what part of it may be shown now.
 * The result and the future ticks are never part of a partial log.
 */
import { BATTLE_LIVE } from '../config/battle.ts';
import { SIEGE } from '../config/siege.ts';
import { addAwakeTime, awakeTimeBetween } from '../time/truce.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import type { SiegeLog } from './types.ts';

const MINUTE_MS = 60_000;

/** Game-time length of a battle, scaled from how many ticks the sim needed. */
export function battleDurationMs(endTick: number, capital: boolean): number {
  const { minMinutes, maxMinutes } = capital ? BATTLE_LIVE.capital : BATTLE_LIVE.field;
  const share = Math.max(0, Math.min(1, endTick / SIEGE.ticks));
  return Math.round((minMinutes + (maxMinutes - minMinutes) * share) * MINUTE_MS);
}

/** When the battle ends: its duration of awake time after it starts (the night truce stops the clock). */
export const battleEndsAt = (startedAt: UtcMillis, durationMs: number): UtcMillis =>
  addAwakeTime(startedAt, durationMs);

/** How far the battle has got at `now` in game time (the truce stops the clock): 0 to 1. */
export function liveProgress(startedAt: UtcMillis, endsAt: UtcMillis, now: UtcMillis): number {
  if (now >= endsAt) return 1;
  if (now <= startedAt) return 0;
  const total = awakeTimeBetween(startedAt, endsAt);
  return total <= 0 ? 1 : Math.min(1, awakeTimeBetween(startedAt, now) / total);
}

/** The tick the live view has reached at `now`: 0 at the start, `endTick` once the battle is over. */
export function liveTick(endTick: number, startedAt: UtcMillis, endsAt: UtcMillis, now: UtcMillis): number {
  return Math.min(endTick, Math.floor(endTick * liveProgress(startedAt, endsAt, now)));
}

/** A log with the future cut off: events up to `tick`, and no outcome, losses or final structure damage. */
export function partialLog(log: SiegeLog, tick: number): SiegeLog & { readonly live: true } {
  return {
    ...log,
    events: log.events.filter((e) => e.t <= tick),
    attackerAfter: log.attackerBefore,
    defenderAfter: log.defenderBefore,
    structures: log.structures.map((s) => ({ ...s, hp: s.maxHp, damageTaken: 0, damageDealt: 0 })),
    outcome: 'defender_won',
    ending: 'timeout' as SiegeLog['ending'],
    live: true,
  };
}
