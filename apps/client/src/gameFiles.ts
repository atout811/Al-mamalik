/**
 * Keeps the game's pictures, sounds and code on the device: they are downloaded once, then served by `public/sw.js`
 * without asking the network. After an update only the files that changed are downloaded again.
 */

/** `public/sw.js` uses the same name. */
export const GAME_CACHE = 'game-files';
const LIST_URL = '/game-files.json';
/** Hash of every stored file, kept beside them so both are lost together when the browser clears the space. */
const HAVE_URL = '/game-files.have';
const PARALLEL = 6;
const TRIES = 3;

/** Address, size in bytes, hash. */
export type GameFile = readonly [url: string, size: number, hash: string];

/** Files to download, and stored addresses whose copy is old or no longer part of the game. */
export function planSync(
  files: readonly GameFile[],
  have: Readonly<Record<string, string>>,
): { missing: GameFile[]; stale: string[] } {
  const wanted = new Map(files.map(([url, , hash]) => [url, hash]));
  return {
    missing: files.filter(([url, , hash]) => have[url] !== hash),
    stale: Object.keys(have).filter((url) => have[url] !== wanted.get(url)),
  };
}

const isPage = (res: Response) => res.headers.get('content-type')?.includes('text/html') ?? false;

async function download(url: string): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      // The host answers a missing file with the game's page.
      if (!res.ok || isPage(res)) throw new Error(`${res.status} ${url}`);
      return res;
    } catch (err) {
      if (i >= TRIES) throw err;
      await new Promise((r) => setTimeout(r, 600 * i));
    }
  }
}

/**
 * Brings the stored files up to date. `onProgress` gets the bytes done and the bytes to download, first with 0 done;
 * it is not called when nothing is missing. Rejects when the network or the storage fails: the game then loads those
 * files as it needs them, and the next start continues from what was stored.
 */
export async function syncGameFiles(onProgress: (done: number, total: number) => void): Promise<void> {
  if (typeof caches === 'undefined' || !('serviceWorker' in navigator)) return;
  const res = await fetch(LIST_URL, { cache: 'no-cache' });
  if (!res.ok || isPage(res)) return; // the development server has no list
  const files = (await res.json()) as GameFile[];

  const cache = await caches.open(GAME_CACHE);
  const stored = await cache.match(HAVE_URL);
  const have = new Map(Object.entries((stored ? await stored.json() : {}) as Record<string, string>));
  const save = () => cache.put(HAVE_URL, new Response(JSON.stringify(Object.fromEntries(have))));

  const { missing, stale } = planSync(files, Object.fromEntries(have));
  // Old copies go first, so new code never meets an old picture.
  if (stale.length) {
    for (const url of stale) have.delete(url);
    await save();
    await Promise.all(stale.map((url) => cache.delete(url)));
  }
  if (!missing.length) return;

  const total = missing.reduce((sum, [, size]) => sum + size, 0);
  let done = 0;
  onProgress(0, total);
  const queue = [...missing];
  let failure: unknown;
  let sinceSave = 0;
  const worker = async () => {
    for (let file = queue.shift(); file && failure === undefined; file = queue.shift()) {
      const [url, size, hash] = file;
      try {
        await cache.put(url, await download(url));
        have.set(url, hash);
        if (++sinceSave >= 25) {
          sinceSave = 0;
          await save();
        }
      } catch (err) {
        failure = err;
        return;
      }
      done += size;
      onProgress(done, total);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await save();
  if (failure !== undefined) throw failure;
}
