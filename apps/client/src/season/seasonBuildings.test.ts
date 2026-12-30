import type Phaser from 'phaser';
import { expect, it, vi } from 'vitest';
import { loadSeasonBuildings, slotBuildingKey, HOUSE_KEY } from './seasonBuildings.ts';
import { CAPITAL_KEY } from './capitalArt.ts';

it('loads four distinct slot images for cards and two extra landmarks for the map, preserving loader paths', () => {
  const loaded = new Map<string, string>();
  const dyed = new Set<string>();
  const load = {
    path: '/assets/painted/',
    setPath(p: string) {
      this.path = p;
    },
    image: vi.fn((key: string, url: string) => {
      expect(load.path).toBe('');
      loaded.set(key, url);
    }),
  };
  const scene = {
    load,
    textures: { exists: (key: string) => loaded.has(key) || dyed.has(key) },
  } as unknown as Phaser.Scene;
  loadSeasonBuildings(scene);
  expect(load.path).toBe('/assets/painted/');
  expect(loaded.size).toBe(4);
  for (const kind of ['barracks', 'watchtower', 'storehouse', 'fort'] as const) {
    // Dyed once per colour, the first colour too: its dome must match its flag.
    dyed.add(`season:${kind}:0`);
    expect(slotBuildingKey(scene, kind, 0)).toBe(`season:${kind}:0`);
  }
  loadSeasonBuildings(scene, true);
  expect(loaded.has(CAPITAL_KEY)).toBe(true);
  expect(loaded.has(HOUSE_KEY)).toBe(true);
  expect(new Set(loaded.values()).size).toBe(6);
  expect(load.image).toHaveBeenCalledTimes(6);
  expect(load.path).toBe('/assets/painted/');
});
