import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import {
  ENVIRONMENT_FPS,
  ENVIRONMENT_FRAMES,
  ENVIRONMENT_FRAME_SIZE,
  PALM_SHEETS,
  SITE_SHEETS,
  createSeasonEnvironmentAnims,
  loadSeasonEnvironment,
  siteSheetKey,
} from './seasonEnvironment.ts';

function fakeScene(existingTextures: string[] = [], existingAnims: string[] = []) {
  const tex = new Set(existingTextures);
  const anims = new Set(existingAnims);
  const load = {
    path: 'assets/painted/',
    setPath: vi.fn((p: string) => {
      load.path = p;
    }),
    spritesheet: vi.fn((key: string) => {
      tex.add(key);
    }),
  };
  const animMgr = {
    exists: vi.fn((k: string) => anims.has(k)),
    generateFrameNumbers: vi.fn((key: string, cfg: { start: number; end: number }) => ({ key, ...cfg })),
    create: vi.fn((cfg: { key: string }) => {
      anims.add(cfg.key);
    }),
  };
  const scene = {
    load,
    textures: { exists: vi.fn((k: string) => tex.has(k)) },
    anims: animMgr,
  } as unknown as Phaser.Scene;
  return { scene, load, animMgr };
}

describe('seasonEnvironment', () => {
  it('loads the 2 palm and 6 resource site spritesheets at 40x40 and restores loader path', () => {
    const { scene, load } = fakeScene();
    loadSeasonEnvironment(scene);

    expect(load.setPath).toHaveBeenNthCalledWith(1, '');
    expect(load.setPath).toHaveBeenLastCalledWith('assets/painted/');
    expect(load.spritesheet).toHaveBeenCalledTimes(PALM_SHEETS.length + SITE_SHEETS.length);
    expect(load.spritesheet).toHaveBeenCalledWith('season:date-palm-left', expect.any(String), {
      frameWidth: ENVIRONMENT_FRAME_SIZE,
      frameHeight: ENVIRONMENT_FRAME_SIZE,
    });
    expect(load.spritesheet).toHaveBeenCalledWith('season:site:farmland', expect.any(String), {
      frameWidth: ENVIRONMENT_FRAME_SIZE,
      frameHeight: ENVIRONMENT_FRAME_SIZE,
    });
  });

  it('creates 48-frame 12fps looping animations only for loaded textures', () => {
    const { scene, animMgr } = fakeScene(['season:date-palm-left', 'season:site:quarry']);
    createSeasonEnvironmentAnims(scene);

    expect(animMgr.create).toHaveBeenCalledTimes(2);
    expect(animMgr.create).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'season:date-palm-left',
        frameRate: ENVIRONMENT_FPS,
        repeat: -1,
      }),
    );
    expect(animMgr.generateFrameNumbers).toHaveBeenCalledWith('season:site:quarry', {
      start: 0,
      end: ENVIRONMENT_FRAMES - 1,
    });
  });

  it('returns site sheet key only when loaded', () => {
    const { scene } = fakeScene(['season:site:gold_vein']);
    expect(siteSheetKey(scene, 'gold_vein')).toBe('season:site:gold_vein');
    expect(siteSheetKey(scene, 'farmland')).toBeNull();
  });
});
