/* eslint-disable @typescript-eslint/no-non-null-assertion -- cell tables have fixed length 3 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));

import {
  ALL_GROUPS,
  FACTIONS,
  PLAYER_FACTIONS,
  TS_BASE,
  allUnitAnimKeys,
  factionForKingdom,
  loadTsAssets,
  spriteForUnit,
  unitTexture,
  UNIT_DEFS,
  TS_UNITS,
} from './tsAssets.ts';

const root = join(__dirname, '../../public');

function fakeScene() {
  const files: { kind: string; key: string; url: string; frame?: number }[] = [];
  const scene = {
    textures: { exists: () => false },
    load: {
      setPath: () => undefined,
      image: (key: string, url: string) => files.push({ kind: 'image', key, url }),
      spritesheet: (key: string, url: string, c: { frameWidth: number }) =>
        files.push({ kind: 'sheet', key, url, frame: c.frameWidth }),
    },
  };
  return { scene, files };
}

it('maps kingdom index to faction colour, neutral = black', () => {
  expect(factionForKingdom(null)).toBe('black');
  expect(factionForKingdom(undefined)).toBe('black');
  expect(factionForKingdom(-1)).toBe('black');
  expect([0, 1, 2, 3].map(factionForKingdom)).toEqual(['blue', 'red', 'yellow', 'purple']);
  expect(factionForKingdom(4)).toBe('blue');
  expect(PLAYER_FACTIONS).not.toContain('black');
  expect(FACTIONS).toHaveLength(5);
});

it('every file the loader asks for is in public/assets/ts and keys are unique', () => {
  const { scene, files } = fakeScene();
  loadTsAssets(scene as never);
  expect(files.length).toBeGreaterThan(250);
  expect(new Set(files.map((f) => f.key)).size).toBe(files.length);
  for (const f of files) {
    expect(existsSync(join(root, TS_BASE, decodeURI(f.url))), f.url).toBe(true);
  }
});

it('sprite sheets have a whole number of frames', () => {
  const { scene, files } = fakeScene();
  loadTsAssets(scene as never, { groups: ['units'], factions: ['blue'] });
  for (const u of TS_UNITS) {
    for (const [anim, a] of Object.entries(UNIT_DEFS[u].anims)) {
      const f = files.find((x) => x.key === unitTexture('blue', u, anim as never));
      expect(f, `${u}:${anim}`).toBeDefined();
      const png = readFileSync(join(root, TS_BASE, decodeURI(f!.url)));
      const width = png.readUInt32BE(16);
      expect(width, `${u}:${anim}`).toBe(a.frames * UNIT_DEFS[u].frame);
    }
  }
});

it('groups and factions limit what is loaded', () => {
  const { scene, files } = fakeScene();
  loadTsAssets(scene as never, { groups: ['buildings'], factions: ['red'] });
  expect(files.every((f) => f.key.startsWith('ts:bld:red:'))).toBe(true);
  expect(ALL_GROUPS).toContain('fx');
  expect(allUnitAnimKeys('blue').length).toBe(
    TS_UNITS.flatMap((u) => Object.keys(UNIT_DEFS[u].anims)).length,
  );
});

it('maps game units to pack units', () => {
  expect(spriteForUnit('spearman')).toBe('lancer');
  expect(spriteForUnit('archer')).toBe('archer');
  expect(spriteForUnit('swordsman')).toBe('warrior');
  expect(spriteForUnit('whatever')).toBe('warrior');
});

it('supports selective buildings, arrows, and fx loading without breaking defaults', () => {
  const bldOnly = fakeScene();
  loadTsAssets(bldOnly.scene as never, {
    groups: ['buildings'],
    factions: ['blue'],
    buildings: ['castle', 'tower'],
  });
  expect(bldOnly.files.map((f) => f.key)).toEqual(['ts:bld:blue:castle', 'ts:bld:blue:tower']);

  const noArrows = fakeScene();
  loadTsAssets(noArrows.scene as never, {
    groups: ['units'],
    factions: ['blue'],
    units: ['archer'],
    anims: ['idle'],
    arrows: false,
  });
  expect(noArrows.files.map((f) => f.key)).toEqual(['ts:unit:blue:archer:idle']);

  const withArrows = fakeScene();
  loadTsAssets(withArrows.scene as never, {
    groups: ['units'],
    factions: ['blue'],
    units: ['archer'],
    anims: ['idle'],
  });
  expect(withArrows.files.map((f) => f.key)).toEqual(['ts:unit:blue:archer:idle', 'ts:arrow:blue']);

  const fxOnly = fakeScene();
  loadTsAssets(fxOnly.scene as never, {
    groups: ['fx'],
    fx: ['fire1', 'dust1'],
  });
  expect(fxOnly.files.map((f) => f.key)).toEqual(['ts:fx:dust1', 'ts:fx:fire1']);
});
