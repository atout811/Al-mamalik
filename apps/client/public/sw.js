// Al-Mamalik service worker: serves the game files stored by src/gameFiles.ts, shows push notifications and focuses
// the app when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Only files already stored are answered here; everything else, and any storage problem, goes to the network as usual.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/assets/')) return;
  event.respondWith(
    caches
      .open('game-files')
      .then((cache) => cache.match(url.pathname, { ignoreVary: true }))
      .catch(() => undefined)
      .then((stored) => stored || fetch(request)),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    gameOnScreen().then((open) => {
      if (open) return undefined;
      return self.registration.showNotification(data.title || 'الممالك', {
        body: data.body || '',
        icon: '/crown-192.png',
        badge: '/icon.svg',
        dir: 'rtl',
        lang: 'ar',
        // The same tag replaces the older notification instead of piling up.
        ...(data.tag ? { tag: data.tag, renotify: true } : {}),
        data: { url: data.url || '/' },
      });
    }),
  );
});

// Apple (iPhone/iPad web apps, Safari) may cancel the subscription when a push shows nothing,
// so there the server alone holds pushes back while the game is open.
const APPLE =
  /iPhone|iPad|iPod/.test(self.navigator.userAgent) ||
  (/Macintosh/.test(self.navigator.userAgent) &&
    !/Chrome|Chromium|Firefox|Edg/.test(self.navigator.userAgent));

/** True when a window of the game is on screen right now: the player sees the change already. */
function gameOnScreen() {
  if (APPLE) return Promise.resolve(false);
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windows) => windows.some((w) => w.visibilityState === 'visible' && w.focused))
    .catch(() => false);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if ('focus' in w) return w.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
