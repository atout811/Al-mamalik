/** The event's state on this device: what Sanad has already told, and a fight whose orders have not reached the server. */
import type { BeastEventView, BeastFinishCommand, BeastOrderRecord } from '@mamalik/shared';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const SEEN = 'mamalik.beast-seen';
const LESSON = 'mamalik.beast-lesson';
const FIGHT = 'mamalik.beast-fight';
/** One line for one event: its last stage shown here. */
const mark = (v: BeastEventView) => `${v.id}:${v.stage}`;
export const beastSeen = (s: Store | null): string => s?.getItem(SEEN) ?? '';
export const markBeastSeen = (s: Store | null, v: BeastEventView): string => {
  s?.setItem(SEEN, mark(v));
  return mark(v);
};
export const beastNew = (seen: string, v: BeastEventView | undefined): boolean => !!v && seen !== mark(v);
export const lessonDone = (s: Store | null): boolean => s?.getItem(LESSON) === '1';
export const markLessonDone = (s: Store | null) => s?.setItem(LESSON, '1');

/** What stands at the castle. News is held back until Sanad tells it: she must not be there before he sees her. */
export const omenShown = (v: BeastEventView | undefined, seen: string): 'storm' | 'here' | null => {
  if (v?.stage === 'omen') return beastNew(seen, v) ? null : 'storm';
  if (v?.stage === 'here') return beastNew(seen, v) ? 'storm' : 'here';
  return null;
};

/** Kept while the fight runs, so a closed game or a weak connection does not lose the try. */
export interface KeptFight extends BeastFinishCommand {
  readonly roomId: string;
}
export const keepFight = (
  s: Store | null,
  roomId: string,
  fightId: string,
  orders: readonly BeastOrderRecord[],
) => s?.setItem(FIGHT, JSON.stringify({ roomId, fightId, orders }));
export const keptFight = (s: Store | null, roomId: string): KeptFight | null => {
  try {
    const kept = JSON.parse(s?.getItem(FIGHT) ?? 'null') as KeptFight | null;
    return kept?.roomId === roomId && Array.isArray(kept.orders) ? kept : null;
  } catch {
    return null;
  }
};
export const dropFight = (s: Store | null) => s?.removeItem(FIGHT);
