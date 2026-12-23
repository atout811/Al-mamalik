import { afterEach, describe, expect, it, vi } from 'vitest';
import { planSync, syncGameFiles, type GameFile } from './gameFiles.ts';

const FILES: GameFile[] = [
  ['/assets/a.png', 10, 'a1'],
  ['/assets/b.png', 30, 'b1'],
];

function browser(list: GameFile[], broken: string[] = []) {
  const store = new Map<string, Response>();
  const cache = {
    match: async (url: string) => store.get(url)?.clone(),
    put: async (url: string, res: Response) => void store.set(url, res),
    delete: async (url: string) => store.delete(url),
  };
  const asked: string[] = [];
  vi.stubGlobal('navigator', { serviceWorker: {} });
  vi.stubGlobal('caches', { open: async () => cache });
  vi.stubGlobal('setTimeout', (f: () => void) => queueMicrotask(f));
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/game-files.json') return new Response(JSON.stringify(list));
    asked.push(url);
    if (broken.includes(url)) return new Response('<html>', { headers: { 'content-type': 'text/html' } });
    return new Response(url);
  });
  return { store, asked, list };
}

afterEach(() => vi.unstubAllGlobals());

describe('planSync', () => {
  it('asks only for new and changed files, and drops old and removed ones', () => {
    const plan = planSync(FILES, { '/assets/a.png': 'a1', '/assets/b.png': 'b0', '/assets/c.png': 'c1' });
    expect(plan.missing.map((f) => f[0])).toEqual(['/assets/b.png']);
    expect(plan.stale).toEqual(['/assets/b.png', '/assets/c.png']);
  });
});

describe('syncGameFiles', () => {
  it('downloads everything once, then nothing, then only what an update changed', async () => {
    const b = browser([...FILES]);
    const progress = vi.fn();
    await syncGameFiles(progress);
    expect(progress.mock.calls[0]).toEqual([0, 40]);
    expect(progress.mock.lastCall).toEqual([40, 40]);
    expect(b.asked).toHaveLength(2);

    progress.mockClear();
    await syncGameFiles(progress);
    expect(progress).not.toHaveBeenCalled();
    expect(b.asked).toHaveLength(2);

    b.list[1] = ['/assets/b.png', 31, 'b2'];
    await syncGameFiles(progress);
    expect(b.asked.slice(2)).toEqual(['/assets/b.png']);
    expect(progress.mock.lastCall).toEqual([31, 31]);
  });

  it('never stores the page sent for a missing file, and continues next time', async () => {
    const broken = ['/assets/b.png'];
    const b = browser([...FILES], broken);
    await expect(syncGameFiles(() => undefined)).rejects.toThrow();
    expect(b.store.has('/assets/b.png')).toBe(false);
    broken.length = 0;
    await syncGameFiles(() => undefined);
    expect(b.store.has('/assets/b.png')).toBe(true);
    expect(b.asked.filter((u) => u === '/assets/a.png')).toHaveLength(1);
  });
});
