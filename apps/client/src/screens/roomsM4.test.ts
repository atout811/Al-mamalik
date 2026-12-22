import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    Scene: vi.fn(),
    GameObjects: { Container: vi.fn() },
    AUTO: 0,
    Scale: { NONE: 0 },
  },
}));

vi.mock('../ui/gameLife.ts', () => ({
  destroyGame: vi.fn(),
  drawOnTimers: vi.fn(),
  markDirty: vi.fn(),
  renderOnDemand: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Rooms & LoadingScreen M4 optimizations', () => {
  it('dedupes concurrent in-flight api.rooms() requests and allows fresh fetch after completion', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ rooms: [{ id: 'r1', name: 'شلة', isOwner: true, memberCount: 2, season: null }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { location: { origin: 'http://localhost', search: '' } });

    const { api } = await import('../api.ts');
    const [a, b] = await Promise.all([api.rooms(), api.rooms()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.rooms).toHaveLength(1);
    expect(b.rooms).toHaveLength(1);

    // Subsequent explicit reload after settlement issues a new GET /rooms request
    await api.rooms();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('caps loadingZoom at 2 on 3x devices and matches Arabian Dawn sea palette', async () => {
    const { loadingZoom, SEA } = await import('../ui/LoadingScreen.tsx');
    const { WORLD } = await import('../ui/kit/theme.ts');
    expect(SEA.toLowerCase()).toBe(`#${WORLD.water.toString(16).padStart(6, '0')}`);
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    expect(loadingZoom()).toBe(1);
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    expect(loadingZoom()).toBe(2);
    vi.stubGlobal('window', { devicePixelRatio: 3 });
    expect(loadingZoom()).toBe(2);
  });

  it('music row on the rooms screen flips the shared setting', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    const { musicRow } = await import('../ui/panel/shared.ts');
    const { audioPreferences, setAudioPreference } = await import('../ui/sound.ts');
    const { AUDIO_KEYS } = await import('../ui/audioSettings.ts');
    setAudioPreference('music', true);
    const row = musicRow(audioPreferences());
    expect(row).toMatchObject({ k: 'row', title: 'الموسيقى', value: 'شغالة' });
    if (row.k === 'row') row.onTap?.();
    expect(audioPreferences().music).toBe(false);
    expect(store.get(AUDIO_KEYS.music)).toBe('0');
    expect(musicRow(audioPreferences())).toMatchObject({ value: 'مقفولة' });
  });
});

describe('lobby member list', () => {
  it('keeps one column for small rooms and two, from the right, for big ones', async () => {
    const { memberGrid } = await import('./roomArt.ts');
    const small = memberGrid(6, 310);
    expect(small.cardW).toBe(310);
    expect(small.at(5)).toEqual({ x: 0, y: 5 * 68 });
    for (const n of [7, 19, 20]) {
      const g = memberGrid(n, 310);
      expect(g.at(0).x + g.cardW).toBe(310);
      expect(g.at(1)).toEqual({ x: 0, y: 0 });
      expect(g.at(n - 1).y + 60).toBe(g.h);
    }
    expect(memberGrid(20, 310).h).toBeLessThan(700);
  });
});
