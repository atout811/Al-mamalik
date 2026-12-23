/**
 * What this device remembers about the new-player guide. Progress on the map is read from the kingdom itself
 * (`guideSteps.ts`); only facts the map does not keep live here. When storage is blocked the guide stays off,
 * so it can never nag on every visit.
 */
import { useCallback, useSyncExternalStore } from 'react';

export type GuideState = {
  /** The first question: `yes` starts the guide, `skip` means "I know the game". */
  intro: 'yes' | 'skip' | null;
  /** The training battle was played to its end or skipped. */
  battle: boolean;
  /** Map steps stay off until the player explicitly restarts the guide. */
  done: boolean;
  /** One-off facts of the season being guided. */
  seasonId: string | null;
  attacked: boolean;
  defended: boolean;
  pacted: boolean;
};

export const GUIDE_KEY = 'mamalik.guide.v1';
export const NEW_GUIDE: GuideState = {
  intro: null,
  battle: false,
  done: false,
  seasonId: null,
  attacked: false,
  defended: false,
  pacted: false,
};
const OFF: GuideState = { ...NEW_GUIDE, intro: 'skip', battle: true, done: true };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readGuide(storage: Store | null): GuideState {
  if (!storage) return OFF;
  try {
    const raw = storage.getItem(GUIDE_KEY);
    if (!raw) return NEW_GUIDE;
    const v = JSON.parse(raw) as Partial<GuideState> | null;
    return {
      intro: v?.intro === 'yes' || v?.intro === 'skip' ? v.intro : null,
      battle: v?.battle === true,
      done: v?.done === true,
      seasonId: typeof v?.seasonId === 'string' ? v.seasonId : null,
      attacked: v?.attacked === true,
      defended: v?.defended === true,
      pacted: v?.pacted === true,
    };
  } catch {
    return OFF;
  }
}

/** Only reset guide memory when the player accepts the replay. */
export function startGuide(g: GuideState, replay: boolean): GuideState {
  return { ...(replay ? NEW_GUIDE : g), seasonId: g.seasonId, intro: 'yes' };
}

/** Facts of another season do not count in this one. */
export function forSeason(g: GuideState, seasonId: string): GuideState {
  return g.seasonId === seasonId ? g : { ...g, seasonId, attacked: false, defended: false, pacted: false };
}

function browserStorage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

let current: GuideState | null = null;
const listeners = new Set<() => void>();
const snapshot = (): GuideState => (current ??= readGuide(browserStorage()));

export function updateGuide(patch: Partial<GuideState>): void {
  current = { ...snapshot(), ...patch };
  try {
    browserStorage()?.setItem(GUIDE_KEY, JSON.stringify(current));
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function useGuide(): [GuideState, (patch: Partial<GuideState>) => void] {
  const g = useSyncExternalStore(subscribe, snapshot);
  return [g, useCallback(updateGuide, [])];
}
