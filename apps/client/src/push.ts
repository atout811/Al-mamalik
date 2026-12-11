import { api } from './api.ts';

export type PushState =
  | 'unsupported' // no service worker / PushManager in this browser
  | 'server-off' // the server has no VAPID key yet: not the browser's fault
  | 'needs-install' // iPhone/iPad in Safari: push works only after "Add to Home Screen"
  | 'denied' // the user blocked notifications in the browser
  | 'off' // can be turned on
  | 'on';

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

/** While the game is on screen, tell the server every PRESENCE_BEAT_MS (it trusts each report for 75 s). */
export const PRESENCE_BEAT_MS = 30_000;

/**
 * No push while the game is open: reports "open" now and every 30 s while the page is visible, and
 * "closed" as soon as it is hidden (home button, another app, screen off) or closed.
 */
export function startPresence(doc: Document = document, win: Window = window): () => void {
  const visible = () => doc.visibilityState === 'visible';
  const report = () => void api.presence(visible());
  const beat = () => {
    if (visible()) report();
  };
  const hidden = () => void api.presence(false);
  doc.addEventListener('visibilitychange', report);
  win.addEventListener('pagehide', hidden);
  const timer = win.setInterval(beat, PRESENCE_BEAT_MS);
  beat();
  return () => {
    doc.removeEventListener('visibilitychange', report);
    win.removeEventListener('pagehide', hidden);
    win.clearInterval(timer);
  };
}

const READY_TIMEOUT_MS = 5000;

/** The service worker registration, registering it first when needed; never hangs (unlike `ready` alone). */
async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  const existing = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  const reg = existing ?? (await registerServiceWorker());
  if (!reg) return null;
  if (reg.active) return reg;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), READY_TIMEOUT_MS));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

export async function currentPushState(): Promise<PushState> {
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await pushRegistration();
  if (!reg) return 'unsupported';
  if (await reg.pushManager.getSubscription()) return 'on';
  const { publicKey } = await api.pushKey().catch(() => ({ publicKey: undefined }));
  return publicKey === null ? 'server-off' : 'off';
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks permission, subscribes this device and tells the server. Returns the new state. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const { publicKey } = await api.pushKey();
  if (!publicKey) return 'server-off';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const reg = await pushRegistration();
  if (!reg) return 'unsupported';
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const json = sub.toJSON();
  const p256dh = json.keys?.['p256dh'];
  const auth = json.keys?.['auth'];
  if (!json.endpoint || !p256dh || !auth) return 'unsupported';
  await api.pushSubscribe({ endpoint: json.endpoint, keys: { p256dh, auth } });
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const reg = await pushRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api.pushUnsubscribe(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
  }
  return 'off';
}
