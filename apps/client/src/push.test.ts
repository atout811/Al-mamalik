import { afterEach, describe, expect, it, vi } from 'vitest';
import { enablePush } from './push.ts';

vi.mock('./api.ts', () => ({ api: { pushKey: async () => ({ publicKey: 'configured' }) } }));

afterEach(() => vi.unstubAllGlobals());

describe('enabling notifications', () => {
  it.each([
    { permission: 'default', state: 'off' },
    { permission: 'denied', state: 'denied' },
  ])('reports $state when the permission prompt returns $permission', async ({ permission, state }) => {
    vi.stubGlobal('Notification', { requestPermission: async () => permission });

    await expect(enablePush()).resolves.toBe(state);
  });
});
