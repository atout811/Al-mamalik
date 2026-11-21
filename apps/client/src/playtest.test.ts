import { afterEach, expect, it, vi } from 'vitest';

function tab(search: string, storage: Map<string, string>) {
  vi.stubGlobal('window', {});
  vi.stubGlobal('location', { search });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.resetModules();
  return import('./playtest.ts');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps a tab’s bot token on navigation and gives each tab its own identity', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('PLAYTEST', '1');
  const first = new Map<string, string>();
  const second = new Map<string, string>();
  expect((await tab('?playtest=bot1', first)).playtestToken).toBe('playtest:bot1');
  expect((await tab('?playtest=bot2', second)).playtestToken).toBe('playtest:bot2');
  expect((await tab('', first)).playtestToken).toBe('playtest:bot1');
});

it('ignores the playtest URL and stored token outside the opted-in dev client', async () => {
  const storage = new Map([['mamalik.playtest.token', 'playtest:bot1']]);
  vi.stubEnv('PLAYTEST', '1');
  vi.stubEnv('DEV', false);
  expect((await tab('?playtest=bot2', storage)).playtestToken).toBeNull();
  vi.stubEnv('PLAYTEST', '0');
  vi.stubEnv('DEV', true);
  expect((await tab('?playtest=bot2', storage)).playtestToken).toBeNull();
  expect(storage.get('mamalik.playtest.token')).toBe('playtest:bot1');
});
