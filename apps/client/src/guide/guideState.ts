/**
 * What this device remembers about the new-player guide. Progress on the map is read from the kingdom itself
 * (`guideSteps.ts`); only facts the map does not keep live here. When storage is blocked the guide stays off,
 * so it can never nag on every visit.
 */
import type { InboxView } from '@mamalik/shared';
import { useCallback, useSyncExternalStore } from 'react';

/** How my first attack ended; kept until the player has looked at it. */
export type GuideResult = {
  id: string;
  battleId: string | null;
  regionId: string | null;
  name: string;
  won: boolean;
};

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
  /** When that army left: older reports are not about it. */
  attackedAt: number;
  defended: boolean;
  won: boolean;
  result: GuideResult | null;
  /** The last result shown, so the same report never comes back. */
  seenResult: string | null;
  /** One-time tips already closed, in any season. */
  tips: readonly string[];
  tipsOff: boolean;
};

export const GUIDE_KEY = 'mamalik.guide.v1';
export const NEW_GUIDE: GuideState = {
  intro: null,
  battle: false,
  done: false,
  seasonId: null,
  attacked: false,
  attackedAt: 0,
  defended: false,
  won: false,
  result: null,
  seenResult: null,
  tips: [],
  tipsOff: false,
};
const OFF: GuideState = { ...NEW_GUIDE, intro: 'skip', battle: true, done: true, tipsOff: true };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function readResult(v: unknown): GuideResult | null {
  const r = v as Partial<GuideResult> | null | undefined;
  return r && typeof r.id === 'string' && typeof r.name === 'string'
    ? {
        id: r.id,
        name: r.name,
        won: r.won === true,
        battleId: typeof r.battleId === 'string' ? r.battleId : null,
        regionId: typeof r.regionId === 'string' ? r.regionId : null,
      }
    : null;
}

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
      attackedAt: typeof v?.attackedAt === 'number' ? v.attackedAt : 0,
      defended: v?.defended === true,
      won: v?.won === true,
      result: readResult(v?.result),
      seenResult: typeof v?.seenResult === 'string' ? v.seenResult : null,
      tips: Array.isArray(v?.tips) ? v.tips.filter((t) => typeof t === 'string') : [],
      tipsOff: v?.tipsOff === true,
    };
  } catch {
    return OFF;
  }
}

/** Only reset guide memory when the player accepts the replay. */
export function startGuide(g: GuideState, replay: boolean): GuideState {
  return {
    ...(replay ? NEW_GUIDE : g),
    seasonId: g.seasonId,
    seenResult: g.seenResult,
    tips: g.tips,
    tipsOff: g.tipsOff,
    intro: 'yes',
  };
}

/** Facts of another season do not count in this one. */
export function forSeason(g: GuideState, seasonId: string): GuideState {
  return g.seasonId === seasonId
    ? g
    : { ...g, seasonId, attacked: false, defended: false, won: false, result: null, seenResult: null };
}

/** The newest report of my attacks on bandits that the guide has not told yet. */
export function guideResult(inbox: InboxView | null, g: GuideState): GuideResult | null {
  if (g.intro !== 'yes' || g.done || !g.attacked || g.won || g.result) return null;
  const item = inbox?.items.find(
    (i) =>
      i.kind === 'battle' &&
      i.data.role === 'attacker' &&
      i.data.opponentName === null &&
      i.createdAt >= g.attackedAt,
  );
  if (item?.kind !== 'battle' || item.id === g.seenResult) return null;
  const { battleId, regionId, regionName: name, won } = item.data;
  return { id: item.id, battleId, regionId: regionId ?? null, name, won };
}

/** After looking at the result: a win moves on, a loss goes back to raising an army. */
export const resultSeen = (r: GuideResult): Partial<GuideState> => ({
  result: null,
  seenResult: r.id,
  ...(r.won ? { won: true } : { attacked: false }),
});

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
