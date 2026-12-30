/* eslint-disable @typescript-eslint/no-non-null-assertion -- every key looked up here was queued by the loader */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));

import {
  ART_BASE,
  FACTIONS,
  FX_SHEETS,
  PLAYER_FACTIONS,
  TERRAIN_SHEETS,
  WORKER_ANIMS,
  factionForKingdom,
  fxKey,
  loadGameArt,
  workerTexture,
} from './gameArt.ts';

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

it('every file the loader asks for is there and keys are unique', () => {
  const { scene, files } = fakeScene();
  loadGameArt(scene as never);
  expect(files.length).toBeGreaterThan(80);
  expect(new Set(files.map((f) => f.key)).size).toBe(files.length);
  for (const f of files) expect(existsSync(join(root, ART_BASE, decodeURI(f.url))), f.url).toBe(true);
});

it('png sheets hold exactly their frames', () => {
  const { scene, files } = fakeScene();
  loadGameArt(scene as never);
  const frames = new Map<string, number>([
    ...FACTIONS.flatMap((f) =>
      (Object.keys(WORKER_ANIMS) as (keyof typeof WORKER_ANIMS)[]).map(
        (a) => [workerTexture(f, a), WORKER_ANIMS[a].frames] as const,
      ),
    ),
    ...TERRAIN_SHEETS.map((s) => [s.key, s.frames] as const),
  ]);
  for (const [key, count] of frames) {
    const f = files.find((x) => x.key === key)!;
    const width = readFileSync(join(root, ART_BASE, decodeURI(f.url))).readUInt32BE(16);
    expect(width, key).toBe(count * f.frame!);
  }
});

it('groups, factions and terrain keys limit what is loaded', () => {
  const workers = fakeScene();
  loadGameArt(workers.scene as never, { groups: ['workers'], factions: ['red'] });
  expect(workers.files.map((f) => f.key)).toEqual([
    'ts:worker:red:idle',
    'ts:worker:red:run',
    'ts:worker:red:hammer',
  ]);
  const fx = fakeScene();
  loadGameArt(fx.scene as never, { groups: ['fx'] });
  expect(fx.files.map((f) => f.key)).toEqual(FX_SHEETS.map((x) => fxKey(x.name)));
  const terrain = fakeScene();
  loadGameArt(terrain.scene as never, { groups: ['terrain'], terrainKeys: ['ts:tree:3'] });
  expect(terrain.files.map((f) => f.key)).toEqual(['ts:tree:3']);
});
