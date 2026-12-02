import { describe, expect, it } from 'vitest';
import { marchIn, OverlayHistory, sheetIn, type HistoryLike } from './marchHistory.ts';

/** A browser-like history: back() lands later (as popstate does), and any URL argument is recorded. */
function fakeHistory() {
  const entries: unknown[] = [{ mamalikView: 'home' }, { mamalikView: 'map' }];
  let index = 1;
  let pendingBacks = 0;
  const urls: unknown[] = [];
  const h = {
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
    /** Deliver the pending backs as popstates. */
    land(o: OverlayHistory) {
      while (pendingBacks > 0) {
        pendingBacks--;
        index--;
        o.landed(entries[index]);
      }
    },
    depth: () => index,
  };
}

/** The map screen's steps: open the card, tap هجوم, pick a target (no history), then end the flow. */
function startFlow() {
  const f = fakeHistory();
  const o = new OverlayHistory(f.h);
  const before = f.depth();
  o.openCard('capital');
  o.enterMarch();
  o.enterMarch(); // a double tap on هجوم
  expect(marchIn(f.h.state)).toBe(true);
  expect(sheetIn(f.h.state)).toBeNull();
  return { f, o, before };
}

describe('season map history: the march flow keeps the stack depth', () => {
  it('confirm ("ابعت الجيش"): one back to the map, even if the end runs twice', () => {
    const { f, o, before } = startFlow();
    o.leave();
    o.leave();
    f.land(o);
    o.leave(); // a late second answer, after the popstate
    f.land(o);
    expect(f.depth()).toBe(before);
    expect(f.urls.every((u) => u === undefined)).toBe(true);
  });

  it('cancel (إلغاء): the same', () => {
    const { f, o, before } = startFlow();
    expect(o.leave()).toBe(true);
    f.land(o);
    expect(o.leave()).toBe(false);
    expect(f.depth()).toBe(before);
  });

  it('the back gesture: the browser pops the step, the flow then ends without another back', () => {
    const { f, o, before } = startFlow();
    f.h.back();
    f.land(o);
    expect(o.leave()).toBe(false);
    f.land(o);
    expect(f.depth()).toBe(before);
  });

  it('an editor on top of the march closes back onto the march step, which still leaves once', () => {
    const { f, o, before } = startFlow();
    f.h.pushState({ ...(f.h.state as object), mamalikFormation: 'attack' }, '');
    f.h.back();
    f.land(o);
    expect(marchIn(f.h.state)).toBe(true);
    o.leave();
    f.land(o);
    expect(f.depth()).toBe(before);
  });

  it('a card closed twice in a row stays on the map', () => {
    const f = fakeHistory();
    const o = new OverlayHistory(f.h);
    o.openCard('r1');
    o.leave();
    o.leave();
    f.land(o);
    expect(f.depth()).toBe(1);
  });
});
