import { describe, expect, it, vi } from 'vitest';
import { fromLocal } from '@mamalik/shared';

vi.mock('phaser', () => {
  class Controller {
    active = true;
    camera: unknown;
    renderNode: string;
    constructor(camera: unknown, renderNode: string) {
      this.camera = camera;
      this.renderNode = renderNode;
    }
    setPaddingOverride = vi.fn().mockReturnThis();
    destroy = vi.fn();
  }
  class BaseFilterShader {
    name: string;
    manager: unknown;
    programManager = { setUniform: vi.fn() };
    constructor(name: string, manager: unknown) {
      this.name = name;
      this.manager = manager;
    }
  }
  return {
    default: {
      WEBGL: 2,
      CANVAS: 1,
      BlendModes: { ADD: 1, MULTIPLY: 2 },
      Filters: { Controller },
      Renderer: { WebGL: { RenderNodes: { BaseFilterShader } } },
    },
  };
});

import type Phaser from 'phaser';
import { ArenaAtmosphere, NIGHT_COLOR_MATRIX, resolveBattleMood } from './arenaAtmosphere.ts';
import { ArenaParticles, MAX_SMOKE_EMITTERS, PARTICLE_KEYS } from './arenaParticles.ts';
import { terrainTileset } from './dressing.ts';

function fakeWebGLScene() {
  const textures = new Set<string>();
  const nodes = new Map<string, unknown>();
  const internalFilters: unknown[] = [];
  const externalFilters: unknown[] = [];
  const tweensCreated: { targets: unknown; remove: ReturnType<typeof vi.fn> }[] = [];
  const imagesCreated: {
    x: number;
    y: number;
    key: string;
    visible: boolean;
    alpha: number;
    scaleX: number;
    scaleY: number;
    filtersInternal: unknown[];
    setFiltersFocusContext: ReturnType<typeof vi.fn>;
    enableFilters: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }[] = [];

  const colorMatrix = {
    alpha: 1,
    brightness: vi.fn().mockReturnThis(),
    saturate: vi.fn().mockReturnThis(),
    sepia: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
  };
  const cmFilter = { colorMatrix, destroy: vi.fn() };
  const vigFilter = { destroy: vi.fn() };
  const hudCam = {
    filters: {
      internal: { addColorMatrix: vi.fn() },
      external: { addVignette: vi.fn() },
    },
  };

  const makeImageObj = (x: number, y: number, key: string) => {
    const filtersInternal: unknown[] = [];
    const obj = {
      x,
      y,
      key,
      visible: true,
      alpha: 1,
      scaleX: 1,
      scaleY: 1,
      filtersInternal,
      filters: {
        internal: {
          add: vi.fn((c: unknown) => {
            filtersInternal.push(c);
            return c;
          }),
          clear: vi.fn(() => {
            filtersInternal.length = 0;
          }),
        },
      },
      setDisplaySize: vi.fn().mockReturnThis(),
      setAlpha: vi.fn((a: number) => {
        obj.alpha = a;
        return obj;
      }),
      setBlendMode: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      setVisible: vi.fn((v: boolean) => {
        obj.visible = v;
        return obj;
      }),
      enableFilters: vi.fn(),
      setFiltersFocusContext: vi.fn().mockReturnThis(),
      destroy: vi.fn(),
    };
    imagesCreated.push(obj);
    return obj;
  };

  const emittersCreated: {
    x: number;
    y: number;
    key: string;
    explode: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }[] = [];

  const scene = {
    renderer: {
      type: 2,
      gl: {},
      renderNodes: {
        hasNode: (id: string) => nodes.has(id),
        addNodeConstructor: vi.fn((id: string, ctor: unknown) => nodes.set(id, ctor)),
      },
    },
    cameras: {
      main: {
        filters: {
          internal: {
            addColorMatrix: vi.fn(() => {
              internalFilters.push(cmFilter);
              return cmFilter;
            }),
            remove: vi.fn((f: unknown) => {
              const idx = internalFilters.indexOf(f);
              if (idx >= 0) internalFilters.splice(idx, 1);
            }),
          },
          external: {
            addVignette: vi.fn(() => {
              externalFilters.push(vigFilter);
              return vigFilter;
            }),
            remove: vi.fn((f: unknown) => {
              const idx = externalFilters.indexOf(f);
              if (idx >= 0) externalFilters.splice(idx, 1);
            }),
          },
        },
      },
      hud: hudCam,
    },
    textures: {
      exists: (k: string) => textures.has(k),
      addCanvas: vi.fn((k: string) => {
        textures.add(k);
        return {};
      }),
    },
    add: {
      graphics: () => {
        const g = {
          fillStyle: vi.fn(() => g),
          lineStyle: vi.fn(() => g),
          fillRect: vi.fn(() => g),
          fillCircle: vi.fn(() => g),
          generateTexture: vi.fn((k: string) => textures.add(k)),
          destroy: vi.fn(),
        };
        return g;
      },
      image: vi.fn((x: number, y: number, key: string) => makeImageObj(x, y, key)),
      rectangle: vi.fn(() => ({
        setOrigin: vi.fn().mockReturnThis(),
        setScrollFactor: vi.fn().mockReturnThis(),
        setDepth: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      })),
      particles: vi.fn((x: number, y: number, key: string) => {
        const e = {
          x,
          y,
          key,
          setDepth: vi.fn().mockReturnThis(),
          explode: vi.fn(),
          stop: vi.fn().mockReturnThis(),
          destroy: vi.fn(),
        };
        emittersCreated.push(e);
        return e;
      }),
    },
    tweens: {
      add: vi.fn((cfg: { targets: unknown }) => {
        const tw = { targets: cfg.targets, remove: vi.fn() };
        tweensCreated.push(tw);
        return tw;
      }),
    },
  } as unknown as Phaser.Scene;

  return {
    scene,
    textures,
    colorMatrix,
    cmFilter,
    vigFilter,
    hudCam,
    internalFilters,
    externalFilters,
    tweensCreated,
    imagesCreated,
    emittersCreated,
  };
}

describe('resolveBattleMood (Africa/Cairo battle lighting)', () => {
  it('defaults to day when foughtAt is missing/zero and respects explicit override', () => {
    expect(resolveBattleMood()).toBe('day');
    expect(resolveBattleMood(0)).toBe('day');
    expect(resolveBattleMood(null, 'night')).toBe('night');
    expect(resolveBattleMood(fromLocal({ year: 2026, month: 12, day: 6, hour: 21, minute: 0 }), 'dusk')).toBe(
      'dusk',
    );
  });

  it('classifies Cairo day, dusk (17-19), and 21:00 daily-clash night across DST', () => {
    const noonWinter = fromLocal({ year: 2026, month: 12, day: 6, hour: 13, minute: 30 });
    const duskWinter = fromLocal({ year: 2026, month: 12, day: 6, hour: 18, minute: 15 });
    const clashNight = fromLocal({ year: 2026, month: 12, day: 6, hour: 21, minute: 0 });
    const preDawn = fromLocal({ year: 2026, month: 7, day: 15, hour: 4, minute: 30 });
    const noonSummer = fromLocal({ year: 2026, month: 7, day: 15, hour: 12, minute: 0 });

    expect(resolveBattleMood(noonWinter)).toBe('day');
    expect(resolveBattleMood(duskWinter)).toBe('dusk');
    expect(resolveBattleMood(clashNight)).toBe('night');
    expect(resolveBattleMood(preDawn)).toBe('night');
    expect(resolveBattleMood(noonSummer)).toBe('day');
  });
});

describe('ArenaAtmosphere', () => {
  it('grades only cameras.main in WebGL across day, dusk, and night', () => {
    for (const mood of ['day', 'dusk', 'night'] as const) {
      const { scene, colorMatrix, hudCam, internalFilters, externalFilters } = fakeWebGLScene();
      const atmo = new ArenaAtmosphere(scene, mood, false);
      atmo.applyCameraGrading(390, 812);

      expect(internalFilters).toHaveLength(1);
      expect(externalFilters).toHaveLength(1);
      expect(hudCam.filters.internal.addColorMatrix).not.toHaveBeenCalled();
      expect(hudCam.filters.external.addVignette).not.toHaveBeenCalled();

      if (mood === 'day') {
        expect(colorMatrix.brightness).toHaveBeenCalledWith(1.03);
        expect(colorMatrix.saturate).toHaveBeenCalledWith(0.06, true);
      } else if (mood === 'dusk') {
        expect(colorMatrix.sepia).toHaveBeenCalledWith(false);
        expect(colorMatrix.alpha).toBe(0.22);
      } else {
        expect(colorMatrix.set).toHaveBeenCalledWith([...NIGHT_COLOR_MATRIX]);
      }

      atmo.destroy();
      expect(internalFilters).toHaveLength(0);
    }
  });

  it('uses a world-only wash on Canvas fallback and gates wave shaders / torch flicker on reduced motion', () => {
    const canvasBase = fakeWebGLScene();
    (canvasBase.scene.renderer as { type: number }).type = 1;
    const canvasAtmo = new ArenaAtmosphere(canvasBase.scene, 'night', false);
    canvasAtmo.applyCameraGrading(390, 812);
    expect(canvasBase.scene.add.rectangle).toHaveBeenCalled();
    canvasAtmo.destroy();

    const reducedEnv = fakeWebGLScene();
    const reducedAtmo = new ArenaAtmosphere(reducedEnv.scene, 'night', true);
    reducedAtmo.addTorchPool(1, 100, 120, 130);
    reducedAtmo.attachRiverRipple(180, 90, 400, 44);
    const banner = reducedEnv.scene.add.image(40, 80, 'banner');
    reducedAtmo.attachBannerSway(banner, 0);
    expect(reducedEnv.tweensCreated).toHaveLength(0); // no torch flicker under reduced motion
    expect(reducedEnv.imagesCreated).toHaveLength(2); // torch pool + banner (no river ripple overlay)
    reducedAtmo.setPieceBroken(1, true);
    expect(reducedEnv.imagesCreated[0]?.visible).toBe(false);
    reducedAtmo.destroy();

    const liveEnv = fakeWebGLScene();
    const liveAtmo = new ArenaAtmosphere(liveEnv.scene, 'dusk', false);
    liveAtmo.addTorchPool(2, 100, 120, 130);
    liveAtmo.attachRiverRipple(180, 90, 400, 44);
    const liveBanner = liveEnv.scene.add.image(40, 80, 'banner');
    liveAtmo.attachBannerSway(liveBanner, 0.5);
    expect(liveEnv.tweensCreated).toHaveLength(1);
    const riverImg = liveEnv.imagesCreated[1];
    expect(riverImg?.setFiltersFocusContext).toHaveBeenCalledWith(true);
    expect(riverImg?.filtersInternal).toHaveLength(1);
    expect(liveEnv.imagesCreated[2]?.filtersInternal).toHaveLength(1);
    liveAtmo.update(500);
    liveAtmo.destroy();
  });
});

describe('ArenaParticles', () => {
  it('stays completely disabled under reduced motion', () => {
    const { scene, emittersCreated, textures } = fakeWebGLScene();
    const particles = new ArenaParticles(scene, true);
    particles.emitLeafScatter(100, 100, 40, 60);
    particles.emitHoofDust(100, 100, 1, true);
    particles.emitMetalSparks(100, 100, true);
    particles.emitRiverSplash(100, 100);
    expect(particles.attachPersistentSmoke(100, 100)).toBe(false);
    expect(emittersCreated).toHaveLength(0);
    expect(textures.size).toBe(0);
  });

  it('generates pixel textures, caps persistent smoke at 4, and cleans up on clear/shutdown', () => {
    const { scene, emittersCreated, textures } = fakeWebGLScene();
    const particles = new ArenaParticles(scene, false);
    for (const key of Object.values(PARTICLE_KEYS)) {
      expect(textures.has(key)).toBe(true);
    }

    particles.emitLeafScatter(120, 160, 42, 60);
    particles.emitHoofDust(140, 180, -1, true);
    particles.emitMetalSparks(160, 200, true);
    particles.emitRiverSplash(180, 220);

    // 4 pooled burst emitters created, each exploded once
    expect(emittersCreated).toHaveLength(4);
    for (const e of emittersCreated) expect(e.explode).toHaveBeenCalledTimes(1);

    // Deduplicates nearby smoke and caps at MAX_SMOKE_EMITTERS (4)
    expect(particles.attachPersistentSmoke(50, 50)).toBe(true);
    expect(particles.attachPersistentSmoke(52, 52)).toBe(false);
    expect(particles.attachPersistentSmoke(100, 50)).toBe(true);
    expect(particles.attachPersistentSmoke(150, 50)).toBe(true);
    expect(particles.attachPersistentSmoke(200, 50)).toBe(true);
    expect(particles.attachPersistentSmoke(250, 50)).toBe(false);
    expect(particles.activeSmokeCount).toBe(MAX_SMOKE_EMITTERS);

    particles.clear();
    expect(particles.activeSmokeCount).toBe(0);
    particles.shutdown();
    for (const e of emittersCreated) expect(e.destroy).toHaveBeenCalled();
  });
});

describe('terrainTileset (5-tileset arena ground mapping)', () => {
  it('maps all 8 map terrains and sim fallback terrains to tilesets 1..5', () => {
    expect(terrainTileset('plains', 'plain')).toBe(1);
    expect(terrainTileset('pasture', 'plain')).toBe(2);
    expect(terrainTileset('river', 'river')).toBe(2);
    expect(terrainTileset('forest', 'forest')).toBe(3);
    expect(terrainTileset('gold_mine', 'plain')).toBe(4);
    expect(terrainTileset('ruins', 'plain')).toBe(4);
    expect(terrainTileset('mountain', 'mountain')).toBe(5);
    expect(terrainTileset('great_citadel', 'plain')).toBe(1);
    expect(terrainTileset(null, 'mountain')).toBe(5);
    expect(terrainTileset(undefined, 'forest')).toBe(3);
  });
});
