/**
 * One navigation stack for everything that opens over the season map: region card, menu, march (target pick and
 * sheet), army sheet, resources sheet, formation editor, training arena, battle replay, the results inbox and the journal.
 *
 * Every overlay opens with `open`, closes with `close` (its X, a tap outside, a done action) and is closed by the
 * phone's back gesture through `landed` (the popstate listener). Rules:
 * - each overlay owns exactly one history entry it pushed; closing goes back over its own entries only, in one
 *   `history.go(-n)`, so nothing ever pops more than it pushed;
 * - closing an overlay that is not on top only marks its entry dead (it is skipped when the top one closes);
 * - a back gesture closes the top overlay; the overlay may refuse (unsaved changes) and its entry comes back;
 * - the address is never changed. Leaving the season is only the explicit "غرفك" menu item (Rooms keeps back
 *   inside a running season, see `stayInSeason`).
 */
export const OVERLAY_KEY = 'mamalikOverlay';

export type OverlayId =
  | 'card'
  | 'march'
  | 'regionpicker'
  | 'army'
  | 'armies'
  | 'armyorder'
  | 'warning'
  | 'stock'
  | 'market'
  | 'beast'
  | 'corridors'
  | 'assault'
  | 'menu'
  | 'editor'
  | 'arena'
  | 'replay'
  | 'inbox'
  | 'journal'
  | 'diwan'
  | 'messages'
  | 'updates'
  | 'push'
  | 'shield'
  | 'upgrades'
  | 'skill'
  | 'agreement'
  | 'aid'
  | 'pact'
  | 'decree'
  | 'away'
  | 'era'
  | 'guidebook'
  | 'guideresult';

export type NavHistory = Pick<History, 'state' | 'go' | 'pushState' | 'replaceState'>;

const stateWith = (h: NavHistory, id: OverlayId) => ({
  ...((h.state as Record<string, unknown> | null) ?? {}),
  [OVERLAY_KEY]: id,
});

export class SeasonNav {
  /** One per history entry this map pushed, oldest first; null = closed while something was above it. */
  private entries: (OverlayId | null)[] = [];
  /** Our own go(-n) calls whose popstate has not arrived yet, each with what to run once it has. */
  private ourBacks: (() => void)[] = [];

  constructor(
    private readonly h: NavHistory,
    /** The back gesture closed this overlay. Return false to keep it open (its entry is pushed again). */
    private readonly onBack: (id: OverlayId) => boolean,
  ) {}

  /** How many entries this map has above its own (for tests and checks). */
  get depth(): number {
    return this.entries.length;
  }

  top(): OverlayId | null {
    for (let i = this.entries.length - 1; i >= 0; i--) if (this.entries[i]) return this.entries[i] ?? null;
    return null;
  }

  isOpen(id: OverlayId): boolean {
    return this.entries.includes(id);
  }

  /** Open an overlay. Opening the one already on top changes nothing. */
  open(id: OverlayId) {
    if (this.entries[this.entries.length - 1] === id) return;
    this.h.pushState(stateWith(this.h, id), '');
    this.entries.push(id);
  }

  /** The top overlay turns into another (the card becomes the march): same entry, nothing popped. */
  swap(from: OverlayId, to: OverlayId) {
    if (this.entries[this.entries.length - 1] !== from) {
      this.open(to);
      return;
    }
    this.h.replaceState(stateWith(this.h, to), '');
    this.entries[this.entries.length - 1] = to;
  }

  /** Close an overlay (X, tap outside, done). Returns false when it was not open (nothing to undo). */
  close(id: OverlayId, then?: () => void): boolean {
    const i = this.entries.lastIndexOf(id);
    if (i < 0) {
      then?.();
      return false;
    }
    // Not on top: the entry stays (dead) and goes with the next back from the top.
    this.entries[i] = null;
    if (!this.dropDeadTop(then)) then?.();
    return true;
  }

  /** Call from the popstate listener. A back we did not ask for is the back gesture: close the top overlay. */
  landed() {
    const mine = this.ourBacks.shift();
    if (mine) {
      mine();
      return;
    }
    const id = this.entries.pop();
    if (id === undefined) return;
    // The browser took one entry. A dead one: the gesture closes the next open overlay down instead.
    const target = id ?? this.top();
    if (target) {
      const closed = this.onBack(target);
      if (!closed && id) this.open(id);
      if (closed && !id) {
        const i = this.entries.lastIndexOf(target);
        if (i >= 0) this.entries[i] = null;
      }
    }
    this.dropDeadTop();
  }

  /** Go back over dead entries left on top, all in one step. */
  private dropDeadTop(then: () => void = () => undefined): boolean {
    let n = 0;
    while (this.entries.length && this.entries[this.entries.length - 1] === null) {
      this.entries.pop();
      n++;
    }
    if (!n) return false;
    this.ourBacks.push(then);
    this.h.go(-n);
    return true;
  }
}

/**
 * Rooms' popstate guard: inside a running season, back never leaves the map (not to the lobby, not to "غرفك").
 * Returns true when the popstate must be undone (the season view pushed again).
 */
export function stayInSeason(
  current: { k: string; roomId?: string } | null,
  next: { k: string; roomId?: string },
): boolean {
  return current?.k === 'map' && !(next.k === 'map' && next.roomId === current.roomId);
}
