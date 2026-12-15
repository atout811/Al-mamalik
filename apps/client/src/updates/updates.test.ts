import { afterEach, describe, expect, it, vi } from 'vitest';
import { PATCH_NOTES, readUnseenNotes, unseenNotes } from './patchNotes.ts';
import { patchNotesSheet } from './patchNotesSheet.ts';
import { entryScript, newerBuildLive, watchForUpdate } from './updateCheck.ts';

const page = (hash: string) =>
  `<html><head><script type="module" crossorigin src="/assets/index-${hash}.js"></script></head></html>`;
const fakeDoc = (hash: string) => {
  const doc = new EventTarget() as unknown as Document;
  return Object.assign(doc, {
    visibilityState: 'visible',
    querySelectorAll: () => [{ outerHTML: `<script type="module" src="/assets/index-${hash}.js"></script>` }],
  });
};
const serve = (body: string, ok = true) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, text: async () => body })),
  );
const win = () =>
  Object.assign(new EventTarget(), {
    setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
    clearInterval: (t: number) => clearInterval(t),
  }) as unknown as Window;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('old build detection', () => {
  it('reads the built entry script and ignores the dev server page', () => {
    expect(entryScript(page('abc'))).toBe('/assets/index-abc.js');
    expect(entryScript('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
    expect(entryScript('<h1>Wi-Fi login</h1>')).toBeNull();
  });

  it('is stale only when the server certainly has another build', async () => {
    serve(page('new'));
    expect(await newerBuildLive(fakeDoc('old'))).toBe(true);
    serve(page('old'));
    expect(await newerBuildLive(fakeDoc('old'))).toBe(false);
    serve(page('new'), false);
    expect(await newerBuildLive(fakeDoc('old'))).toBe(false);
    serve('<h1>Wi-Fi login</h1>');
    expect(await newerBuildLive(fakeDoc('old'))).toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await newerBuildLive(fakeDoc('old'))).toBe(false);
  });

  it('notices a deploy while the game stays open, once', async () => {
    vi.useFakeTimers();
    serve(page('old'));
    const onUpdate = vi.fn();
    watchForUpdate(onUpdate, fakeDoc('old'), win());
    await vi.advanceTimersByTimeAsync(1000);
    expect(onUpdate).not.toHaveBeenCalled();
    serve(page('new'));
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('checks at once when a lazy screen fails to load', async () => {
    vi.useFakeTimers();
    serve(page('old'));
    const onUpdate = vi.fn();
    const w = win();
    watchForUpdate(onUpdate, fakeDoc('old'), w);
    await vi.advanceTimersByTimeAsync(100);
    serve(page('new'));
    w.dispatchEvent(new Event('vite:preloadError'));
    await vi.advanceTimersByTimeAsync(100);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('patch notes', () => {
  it('have unique ids, newest first, and fit the sheet', () => {
    expect(new Set(PATCH_NOTES.map((n) => n.id)).size).toBe(PATCH_NOTES.length);
    const dates = PATCH_NOTES.map((n) => n.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    expect(patchNotesSheet(() => undefined).blocks).toHaveLength(PATCH_NOTES.length + 1);
  });

  it('open only what the player has not seen', () => {
    const [a, b, c] = PATCH_NOTES;
    expect(unseenNotes(PATCH_NOTES, a?.id ?? '-', true)).toEqual([]);
    expect(unseenNotes(PATCH_NOTES, c?.id ?? '-', true)).toEqual([a, b]);
    expect(unseenNotes(PATCH_NOTES, 'gone', true)).toEqual([a]);
    expect(unseenNotes(PATCH_NOTES, null, true)).toEqual([a]);
    expect(unseenNotes(PATCH_NOTES, null, false)).toEqual([]);
  });

  it('open nothing when storage is blocked', () => {
    expect(
      readUnseenNotes(() => {
        throw new Error('blocked');
      }),
    ).toEqual([]);
  });
});
