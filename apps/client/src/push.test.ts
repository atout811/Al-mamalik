import { afterEach, describe, expect, it, vi } from 'vitest';
import { enablePush } from './push.ts';

vi.mock('./api.ts', () => ({ api: { pushKey: async () => ({ publicKey: 'configured' }) } }));

afterEach(() => vi.unstubAllGlobals());

describe('enabling notifications', () => {
  it.each([
    { permission: 'default', state: 'off' },
    { permission: 'denied', state: 'denied' },
  ])('reports $state when the permission prompt returns $permission', async ({ permission, state }) => {
    vi.stubGlobal('navigator', { serviceWorker: {} });
    vi.stubGlobal('window', { PushManager: {}, Notification: {} });
    vi.stubGlobal('Notification', { requestPermission: async () => permission });

    await expect(enablePush()).resolves.toBe(state);
  });
});

describe('push state', () => {
  const stubBrowser = (key: string | null, subscribed = false) => {
    vi.resetModules();
    vi.doMock('./api.ts', () => ({ api: { pushKey: async () => ({ publicKey: key }) } }));
    const reg = {
      active: {},
      pushManager: { getSubscription: async () => (subscribed ? {} : null) },
    };
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla Chrome',
      platform: 'Win32',
      maxTouchPoints: 0,
      serviceWorker: {
        getRegistration: async () => reg,
        register: async () => reg,
        ready: new Promise(() => {}),
      },
    });
    vi.stubGlobal('window', { PushManager: {}, Notification: {}, matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: async () => 'granted' });
  };

  it('blames the server, not the browser, when there is no VAPID key', async () => {
    stubBrowser(null);
    const push = await import('./push.ts');
    await expect(push.currentPushState()).resolves.toBe('server-off');
    await expect(push.enablePush()).resolves.toBe('server-off');
  });

  it('is off when the server has a key, and does not hang without an active worker', async () => {
    stubBrowser('configured');
    const push = await import('./push.ts');
    await expect(push.currentPushState()).resolves.toBe('off');
  });

  it('reports on when already subscribed', async () => {
    stubBrowser('configured', true);
    const push = await import('./push.ts');
    await expect(push.currentPushState()).resolves.toBe('on');
  });
});
