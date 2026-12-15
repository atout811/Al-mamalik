/**
 * Finds out that a newer build is live while an old one is still open. Vite names the entry script after its
 * content (`/assets/index-<hash>.js`), so the page on the server and the running page name different scripts
 * exactly when the client changed. A deploy that only touches docs or the server alerts nobody.
 */
export const CHECK_EVERY_MS = 5 * 60_000;
const MIN_GAP_MS = 30_000;

/** The built entry script named in an index page, or null (dev server, error page, captive portal). */
export function entryScript(html: string): string | null {
  for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) {
    if (!/\btype="module"/.test(tag)) continue;
    const src = /\bsrc="([^"]+)"/.exec(tag)?.[1];
    if (src && /\/assets\/[^"]+\.js$/.test(src)) return src;
  }
  return null;
}

const runningEntry = (doc: Document): string | null =>
  entryScript([...doc.querySelectorAll('script[src]')].map((s) => s.outerHTML).join(''));

/** True only when the server certainly serves another build. Offline or an odd answer means false. */
export async function newerBuildLive(doc: Document = document): Promise<boolean> {
  const running = runningEntry(doc);
  if (!running) return false;
  try {
    const res = await fetch('/', { cache: 'no-store' });
    if (!res.ok) return false;
    const live = entryScript(await res.text());
    return live !== null && live !== running;
  } catch {
    return false;
  }
}

/**
 * Checks at start, whenever the game comes back on screen, every 5 minutes while it is visible, and at once
 * when a lazy screen fails to load (its file is gone after a deploy). Stops after the first newer build.
 */
export function watchForUpdate(onUpdate: () => void, doc: Document = document, win: Window = window) {
  let stopped = false;
  let busy = false;
  let last = -Infinity;
  const check = async (force = false) => {
    if (stopped || busy || doc.visibilityState !== 'visible') return;
    if (!force && Date.now() - last < MIN_GAP_MS) return;
    busy = true;
    last = Date.now();
    const newer = await newerBuildLive(doc);
    busy = false;
    if (!newer || stopped) return;
    stop();
    onUpdate();
  };
  const onVisible = () => void check();
  const onMissingFile = () => void check(true);
  const timer = win.setInterval(onVisible, CHECK_EVERY_MS);
  const stop = () => {
    stopped = true;
    win.clearInterval(timer);
    doc.removeEventListener('visibilitychange', onVisible);
    win.removeEventListener('vite:preloadError', onMissingFile);
  };
  doc.addEventListener('visibilitychange', onVisible);
  win.addEventListener('vite:preloadError', onMissingFile);
  void check();
  return stop;
}
