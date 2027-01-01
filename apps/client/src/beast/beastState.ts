/** The event's state on this device: what Sanad has already told, and a fight whose orders have not reached the server. */
import { BEAST, BEAST_FOES, scorpion, type BeastEventView, type BeastKind } from '@mamalik/shared';
import type { Begun } from './hunt.ts';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const SEEN = 'mamalik.beast-seen';
const ARMY = 'mamalik.beast-army';
const FIGHT = 'mamalik.beast-fight';
/** One line for one event: its last stage shown here. */
const mark = (v: BeastEventView) => `${v.id}:${v.stage}`;
export const beastSeen = (s: Store | null): string => s?.getItem(SEEN) ?? '';
export const markBeastSeen = (s: Store | null, v: BeastEventView): string => {
  s?.setItem(SEEN, mark(v));
  return mark(v);
};
export const beastNew = (seen: string, v: BeastEventView | undefined): boolean => !!v && seen !== mark(v);

const FIRST: scorpion.Army = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
];
/** Who went out to her last time. */
export const lastArmy = (s: Store | null): scorpion.Army => {
  try {
    const kept: unknown = JSON.parse(s?.getItem(ARMY) ?? 'null');
    return scorpion.isArmy(kept) ? kept : FIRST;
  } catch {
    return FIRST;
  }
};
export const keepArmy = (s: Store | null, army: scorpion.Army) => s?.setItem(ARMY, JSON.stringify(army));

/** What stands at the castle. News is held back until Sanad tells it: she must not be there before he sees her. */
export const omenShown = (v: BeastEventView | undefined, seen: string): 'storm' | BeastKind | null => {
  if (v?.stage === 'omen') return beastNew(seen, v) ? null : 'storm';
  if (v?.stage === 'here') return beastNew(seen, v) ? 'storm' : v.kind;
  return null;
};

/** Kept while the fight runs, so a closed game or a weak connection does not lose the try. */
export interface KeptFight extends Begun {
  readonly roomId: string;
  readonly fightId: string;
  /** When it began, and the rules it was played by. */
  readonly at: number;
  readonly version: number;
  /** It is over and on its way to the server. */
  readonly over: boolean;
}
export const keepFight = (s: Store | null, fight: KeptFight) => s?.setItem(FIGHT, JSON.stringify(fight));
export const keptFight = (s: Store | null, roomId: string): KeptFight | null => {
  try {
    const kept = JSON.parse(s?.getItem(FIGHT) ?? 'null') as KeptFight | null;
    return kept?.roomId === roomId && Array.isArray(kept.orders) && scorpion.isArmy(kept.army) ? kept : null;
  } catch {
    return null;
  }
};
export const dropFight = (s: Store | null) => s?.removeItem(FIGHT);

/** How long he may come back to a fight he left. After that it counts as it is. */
const OPEN_MS = 30 * 60_000;
/** Whether the kept fight can still go on. */
export const goesOn = (kept: KeptFight, view: BeastEventView | undefined, now: number): boolean =>
  !kept.over &&
  view?.stage === 'here' &&
  kept.version === BEAST_FOES[view.kind].version &&
  now < kept.at + OPEN_MS &&
  // Two minutes are left to send it before she is counted out.
  now < view.closesAt + (BEAST.graceMinutes - 2) * 60_000;
