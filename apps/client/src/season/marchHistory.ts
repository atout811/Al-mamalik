/**
 * History steps of the season map's overlays (region card, march planning), so the phone's back gesture closes
 * them one at a time and never leaves the game.
 *
 * Rules (the attack button once sent the player out of the season: two `history.back()` calls ran before the
 * first popstate landed and walked past the map's own entry):
 * - opening the march from the card **replaces** the card's step with the march's step: no back at all;
 * - leaving a step goes back at most once until that popstate has arrived;
 * - the address (path, query, hash) is never touched.
 */
export const SHEET_KEY = 'mamalikRegionCard';
export const MARCH_KEY = 'mamalikMarch';

type State = Record<string, unknown> | null;
export type HistoryLike = Pick<History, 'state' | 'back' | 'pushState' | 'replaceState'>;

const read = (h: HistoryLike) => (h.state as State) ?? null;
export const sheetIn = (state: unknown): string | null =>
  ((state as State)?.[SHEET_KEY] as string | undefined) ?? null;
export const marchIn = (state: unknown): boolean => !!(state as State)?.[MARCH_KEY];

const without = (state: State, ...keys: string[]) =>
  Object.fromEntries(Object.entries(state ?? {}).filter(([k]) => !keys.includes(k)));

export class OverlayHistory {
  /**
   * Overlay steps this map added on top of its own entry: 0 or 1 (card and march share one step). Counted here,
   * never read back from history.state, so a stale key can't make us go back past the map.
   */
  private depth = 0;

  constructor(private readonly h: HistoryLike) {}

  /**
   * Call from the popstate listener with the state it landed on: our own step again (a full-screen editor on top
   * was closed) or the map's entry.
   */
  landed(state: unknown) {
    this.depth = sheetIn(state) || marchIn(state) ? 1 : 0;
  }

  private step(state: Record<string, unknown>) {
    if (this.depth > 0) this.h.replaceState(state, '');
    else this.h.pushState(state, '');
    this.depth = 1;
  }

  openCard(regionId: string) {
    this.step({ ...without(read(this.h), MARCH_KEY), [SHEET_KEY]: regionId });
  }

  /** Planning a march: the card's step (if any) becomes the march's step; otherwise one step is added. */
  enterMarch() {
    this.step({ ...without(read(this.h), SHEET_KEY), [MARCH_KEY]: true });
  }

  /** Close the overlay step on top (card or march) with one back; false when there is none. */
  leave(): boolean {
    if (this.depth === 0) return false;
    this.depth = 0;
    this.h.back();
    return true;
  }
}
