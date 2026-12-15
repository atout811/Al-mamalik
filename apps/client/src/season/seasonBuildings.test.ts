import type Phaser from 'phaser';
import { expect, it, vi } from 'vitest';
import { loadSeasonBuildings, slotBuildingKey, HOUSE_KEY } from './seasonBuildings.ts';
import { CAPITAL_KEY } from './capitalArt.ts';

it('loads four distinct slot images for cards and two extra landmarks for the map, preserving loader paths', () => {
  const loaded = new Map<string, string>();
  const load = {
    path: '/assets/ts/',
    setPath(p: string) {
      this.path = p;
    },
    image: vi.fn((key: string, url: string) => {
      expect(load.path).toBe('');
      loaded.set(key, url);
    }),
  };
  const scene = { load, textures: { exists: (key: string) => loaded.has(key) } } as unknown as Phaser.Scene;
  loadSeasonBuildings(scene);
  expect(load.path).toBe('/assets/ts/');
  expect(loaded.size).toBe(4);
  for (const kind of ['barracks', 'watchtower', 'storehouse', 'fort'] as const) {
    expect(slotBuildingKey(scene, kind, 0)).toBe('season:' + kind);
  }
  loadSeasonBuildings(scene, true);
  expect(loaded.has(CAPITAL_KEY)).toBe(true);
  expect(loaded.has(HOUSE_KEY)).toBe(true);
  expect(new Set(loaded.values()).size).toBe(6);
  expect(load.image).toHaveBeenCalledTimes(6);
  expect(load.path).toBe('/assets/ts/');
});
