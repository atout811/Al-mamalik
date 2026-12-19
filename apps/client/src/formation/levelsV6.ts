/**
 * One source for the kingdom's V6 unit levels and the running upgrade. The formation editor (level badges) and the
 * training / upgrade sheets all read this store, so when an upgrade finishes (or one starts) one `refresh` updates
 * every screen that subscribed.
 */
import type { V6Unit } from '@mamalik/shared';
import { v6api } from './v6api.ts';

export type UnitLevelsV6 = Partial<Record<V6Unit, number>>;
export interface RunningUpgradeV6 {
  readonly unit: V6Unit;
  readonly toLevel: number;
  /** UTC ms. */
  readonly completesAt: number;
}
export interface LevelsStateV6 {
  readonly levels: UnitLevelsV6;
  readonly upgrade: RunningUpgradeV6 | null;
  readonly loaded: boolean;
}

let state: LevelsStateV6 = { levels: {}, upgrade: null, loaded: false };
const listeners = new Set<() => void>();

export const levelsState = (): LevelsStateV6 => state;
export const levelOf = (u: V6Unit): number => state.levels[u] ?? 1;

export function setLevelsState(next: LevelsStateV6): void {
  state = next;
  for (const l of [...listeners]) l();
}

export function subscribeLevels(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Parses the server answer (the running upgrade's `completesAt` is an ISO string). */
export function parseLevelsAnswer(a: {
  levels: UnitLevelsV6;
  upgrade?: { unit: string; toLevel: number; completesAt: string } | null;
}): LevelsStateV6 {
  const t = a.upgrade ? Date.parse(a.upgrade.completesAt) : NaN;
  return {
    levels: a.levels,
    upgrade:
      a.upgrade && Number.isFinite(t)
        ? { unit: a.upgrade.unit as V6Unit, toLevel: a.upgrade.toLevel, completesAt: t }
        : null,
    loaded: true,
  };
}

export async function refreshLevels(roomId: string): Promise<LevelsStateV6> {
  const next = parseLevelsAnswer(await v6api.levels(roomId));
  setLevelsState(next);
  return state;
}
