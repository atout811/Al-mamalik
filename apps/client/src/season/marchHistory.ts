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
  /** A back() is on its way; another one would walk past the map. */
  private leaving = false;

  constructor(private readonly h: HistoryLike) {}

  /** Call from the popstate listener: the pending back has landed. */
  landed() {
    this.leaving = false;
  }

  openCard(regionId: string) {
    const state = { ...without(read(this.h), MARCH_KEY), [SHEET_KEY]: regionId };
    if (sheetIn(this.h.state)) this.h.replaceState(state, '');
    else this.h.pushState(state, '');
  }

  /** Close whatever overlay step is on top (card or march), with at most one back. */
  leave(): boolean {
    if (!sheetIn(this.h.state) && !marchIn(this.h.state)) return false;
    if (this.leaving) return true;
    this.leaving = true;
    // Should a back never land (no popstate), allow the next one after a second.
    setTimeout(() => (this.leaving = false), 1000);
    this.h.back();
    return true;
  }

  /** Planning a march: the card's step (if any) becomes the march's step; otherwise one step is added. */
  enterMarch() {
    const state = { ...without(read(this.h), SHEET_KEY), [MARCH_KEY]: true };
    if (sheetIn(this.h.state) || marchIn(this.h.state)) this.h.replaceState(state, '');
    else this.h.pushState(state, '');
  }
}
