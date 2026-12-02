import { describe, expect, it } from 'vitest';
import { marchIn, OverlayHistory, sheetIn, type HistoryLike } from './marchHistory.ts';

/** A browser-like history: back() lands later (as popstate does), and any URL argument is recorded. */
function fakeHistory() {
  const entries: unknown[] = [{ mamalikView: 'home' }, { mamalikView: 'map' }];
  let index = 1;
  let pendingBacks = 0;
  const urls: unknown[] = [];
  const h: HistoryLike = {
    get state() {
      return entries[index];
    },
    back: () => {
      pendingBacks++;
    },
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
  } as HistoryLike;
  return {
    h,
    urls,
    /** Deliver the pending backs; returns the states popped to. Below 0 = the page left the game. */
    land(o: OverlayHistory) {
      const out: unknown[] = [];
      while (pendingBacks > 0) {
        pendingBacks--;
        index--;
        out.push(index < 0 ? 'LEFT THE PAGE' : entries[index]);
        o.landed();
      }
      return out;
    },
    index: () => index,
  };
}

describe('season map history: card and march steps', () => {
  it('opening the march from the card replaces its step: no back, the address untouched', () => {
    const f = fakeHistory();
    const o = new OverlayHistory(f.h);
    o.openCard('r1');
    expect(f.index()).toBe(2);
    o.enterMarch();
    o.enterMarch(); // a double tap on هجوم
    expect(f.index()).toBe(2);
    expect(marchIn(f.h.state)).toBe(true);
    expect(sheetIn(f.h.state)).toBeNull();
    expect(f.land(o)).toEqual([]);
    expect(f.urls.every((u) => u === undefined)).toBe(true);
  });

  it('leaving goes back once, however many times it is asked before the popstate', () => {
    const f = fakeHistory();
    const o = new OverlayHistory(f.h);
    o.openCard('r1');
    o.enterMarch();
    expect(o.leave()).toBe(true);
    expect(o.leave()).toBe(true);
    expect(f.land(o)).toEqual([{ mamalikView: 'map' }]);
    // Back on the map's own entry: nothing more to leave.
    expect(o.leave()).toBe(false);
    expect(f.land(o)).toEqual([]);
    expect(f.index()).toBe(1);
  });

  it('a card closed twice in a row stays in the game', () => {
    const f = fakeHistory();
    const o = new OverlayHistory(f.h);
    o.openCard('r1');
    o.leave();
    o.leave();
    expect(f.land(o)).toEqual([{ mamalikView: 'map' }]);
  });

  it('march from the map with no card adds one step, and leaving it returns to the map', () => {
    const f = fakeHistory();
    const o = new OverlayHistory(f.h);
    o.enterMarch();
    expect(f.index()).toBe(2);
    o.leave();
    expect(f.land(o)).toEqual([{ mamalikView: 'map' }]);
  });
});
