import { describe, expect, it } from 'vitest';
import { SeasonNav, stayInSeason, type NavHistory, type OverlayId } from './seasonNav.ts';

/**
 * A browser-like history: go(-n) and the back gesture land later as one popstate each; URL arguments are
 * recorded. `index` below 1 means the game left the season's map entry (the bug we guard against).
 */
function harness(veto: Set<OverlayId> = new Set()) {
  const entries: unknown[] = [{ mamalikView: { k: 'home' } }, { mamalikView: { k: 'map', roomId: 'r' } }];
  let index = 1;
  const pending: number[] = [];
  const urls: unknown[] = [];
  const h = {
    get state() {
      return entries[index];
    },
    go: (n?: number) => pending.push(n ?? 0),
    pushState: (state: unknown, _t: string, url?: string | URL | null) => {
      urls.push(url);
      entries.splice(index + 1);
      entries.push(state);
      index++;
    },
    replaceState: (state: unknown, _t: string, url?: string | URL | null) => {
      urls.push(url);
      entries[index] = state;
    },
  } as NavHistory;
  /** What the screen shows: the overlays the UI believes are open. */
  const open = new Set<OverlayId>();
  const nav = new SeasonNav(h, (id) => {
    if (veto.has(id)) return false;
    open.delete(id);
    return true;
  });
  const flush = () => {
    while (pending.length) {
      index += pending.shift() ?? 0;
      nav.landed();
    }
  };
  return {
    nav,
    open,
    urls,
    flush,
    depth: () => index,
    show(id: OverlayId) {
      open.add(id);
      nav.open(id);
    },
    /** The X button or a tap outside: the UI closes, then tells the nav. */
    closeByTap(id: OverlayId) {
      open.delete(id);
      nav.close(id);
      flush();
    },
    /** The phone's back gesture. */
    back() {
      pending.push(-1);
      flush();
    },
  };
}

const ALL: OverlayId[] = ['card', 'menu', 'march', 'army', 'warning', 'stock', 'editor', 'arena', 'replay'];
const WAYS = ['x', 'outside', 'back'] as const;

function closeOne(t: ReturnType<typeof harness>, id: OverlayId, way: (typeof WAYS)[number]) {
  if (way === 'back') t.back();
  else t.closeByTap(id);
}

describe('season navigation: closing never pops past the map', () => {
  for (const id of ALL)
    for (const way of WAYS)
      it(`${id} closed by ${way}`, () => {
        const t = harness();
        t.show(id);
        expect(t.depth()).toBe(2);
        closeOne(t, id, way);
        expect(t.depth()).toBe(1);
        expect(t.open.size).toBe(0);
        expect(t.urls.every((u) => u === undefined)).toBe(true);
      });

  for (const a of ALL)
    for (const b of ALL) {
      if (a === b) continue;
      for (const w1 of WAYS)
        for (const w2 of WAYS)
          it(`${a} then ${b}: close ${b} by ${w1}, then ${a} by ${w2}`, () => {
            const t = harness();
            t.show(a);
            t.show(b);
            closeOne(t, b, w1);
            expect([...t.open]).toEqual([a]);
            closeOne(t, a, w2);
            expect(t.depth()).toBe(1);
            expect(t.open.size).toBe(0);
          });
      it(`${a} then ${b}: ${a} closed underneath first, then ${b} by back`, () => {
        const t = harness();
        t.show(a);
        t.show(b);
        t.closeByTap(a);
        expect(t.depth()).toBe(3);
        t.back();
        expect(t.depth()).toBe(1);
        expect(t.open.size).toBe(0);
      });
    }

  it('the card turns into the march (هجوم): confirm, cancel or back all return to the map', () => {
    for (const way of WAYS) {
      const t = harness();
      t.show('card');
      t.open.delete('card');
      t.open.add('march');
      t.nav.swap('card', 'march');
      expect(t.depth()).toBe(2);
      closeOne(t, 'march', way);
      expect(t.depth()).toBe(1);
      expect(t.open.size).toBe(0);
    }
  });

  it('a close that runs twice (double tap, late answer) still goes back once', () => {
    const t = harness();
    t.show('card');
    t.nav.close('card');
    t.nav.close('card');
    t.flush();
    t.nav.close('card');
    t.flush();
    expect(t.depth()).toBe(1);
  });

  it('back with nothing open stays on the map entry here (Rooms keeps it in the season)', () => {
    const t = harness();
    t.back();
    expect(t.depth()).toBe(0);
    expect(stayInSeason({ k: 'map', roomId: 'r' }, { k: 'home' })).toBe(true);
    expect(stayInSeason({ k: 'map', roomId: 'r' }, { k: 'map', roomId: 'r' })).toBe(false);
    expect(stayInSeason({ k: 'lobby', roomId: 'r' }, { k: 'home' })).toBe(false);
  });

  it('the menu "غرفك" leaves only after the menu entry is gone', () => {
    const t = harness();
    t.show('menu');
    const at: number[] = [];
    t.open.delete('menu');
    t.nav.close('menu', () => at.push(t.depth()));
    expect(at).toEqual([]);
    t.flush();
    expect(at).toEqual([1]);
  });

  it('an editor with unsaved changes refuses the back gesture and keeps its entry', () => {
    const t = harness(new Set(['editor']));
    t.show('card');
    t.show('editor');
    t.back();
    expect(t.depth()).toBe(3);
    expect(t.open.has('editor')).toBe(true);
    t.closeByTap('editor');
    t.closeByTap('card');
    expect(t.depth()).toBe(1);
  });
});
