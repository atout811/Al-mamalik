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
      BlendModes: { NORMAL: 0, ADD: 1, MULTIPLY: 2 },
      Filters: { Controller },
      Renderer: { WebGL: { RenderNodes: { BaseFilterShader } } },
    },
  };
});

import type Phaser from 'phaser';
import { ArenaAtmosphere, resolveBattleMood, type BattleMood } from '../../arena/arenaAtmosphere.ts';
import { ArenaParticles, MAX_SMOKE_EMITTERS } from '../../arena/arenaParticles.ts';
import {
  baseFaction,
  colorTexture,
  factionsFor,
  resolveKingdomFaction,
  resolveKingdomHex,
} from '../../season/factionArt.ts';
import { MapAtmosphere, resolveMapMood } from '../../season/mapAtmosphere.ts';
import { emblemForColor, emblemIconKey, FLAG_SYMBOLS } from '../emblemArt.ts';
import { PLAYER_COLORS, playerColor, WORLD } from '../kit/theme.ts';
import {
  applyPaletteSwapFilter,
  bakePaletteTextureGPU,
  PALETTE_SWAP_FRAG,
  registerPaletteSwapFilter,
} from './paletteSwapFilter.ts';
import {
  registerWaveFilters,
  WATER_RIPPLE_FRAG,
  WATER_RIPPLE_NODE_ID,
  WaterRippleController,
  WIND_SWAY_FRAG,
  WIND_SWAY_NODE_ID,
  WindSwayController,
} from './waveShaders.ts';

function makeMinimalGraphicsScene() {
  const created = new Set<string>();
  const makeG = () => {
    const g = {
      fillStyle: vi.fn(() => g),
      lineStyle: vi.fn(() => g),
      fillCircle: vi.fn(() => g),
      strokeCircle: vi.fn(() => g),
      fillRect: vi.fn(() => g),
      strokeRect: vi.fn(() => g),
      lineBetween: vi.fn(() => g),
      beginPath: vi.fn(() => g),
      moveTo: vi.fn(() => g),
      lineTo: vi.fn(() => g),
      closePath: vi.fn(() => g),
      fillPath: vi.fn(() => g),
      strokePath: vi.fn(() => g),
      generateTexture: vi.fn((key: string) => created.add(key)),
      destroy: vi.fn(),
    };
    return g;
  };
  const scene = {
    renderer: { type: 1, gl: null },
    textures: { exists: (k: string) => created.has(k) },
    make: { graphics: () => makeG() },
  } as unknown as Phaser.Scene;
  return { scene, created };
}

function makeCanvasScene(sourceImg: { width: number; height: number } | undefined = undefined) {
  const textures = new Map<string, unknown>();
  if (sourceImg !== undefined) {
    textures.set('ts:unit:blue:warrior:idle', {
      get: () => undefined,
      getSourceImage: () => sourceImg,
      getFrameNames: () => ['__BASE'],
    });
  }
  const makeObj = () => {
    const o = {
      x: 0,
      y: 0,
      visible: true,
      alpha: 1,
      texture: { key: 'ts:fx:fire2' },
      anims: { isPlaying: false },
      setOrigin: vi.fn(() => o),
      setScrollFactor: vi.fn(() => o),
      setDepth: vi.fn(() => o),
      setSize: vi.fn(() => o),
      setDisplaySize: vi.fn(() => o),
      setFillStyle: vi.fn(() => o),
      setAlpha: vi.fn(() => o),
      setVisible: vi.fn(() => o),
      setBlendMode: vi.fn(() => o),
      setTint: vi.fn(() => o),
      setScale: vi.fn(() => o),
      setPosition: vi.fn(() => o),
      stop: vi.fn(() => o),
      setFrame: vi.fn(() => o),
      destroy: vi.fn(),
    };
    return o;
  };
  const scene = {
    renderer: { type: 1 },
    cameras: { main: {} },
    textures: {
      exists: (k: string) => textures.has(k),
      get: (k: string) => textures.get(k),
      addCanvas: vi.fn((k: string) => {
        textures.set(k, {});
        return { add: vi.fn() };
      }),
    },
    anims: { exists: () => false, get: () => undefined },
    add: {
      graphics: () => ({
        fillStyle: vi.fn().mockReturnThis(),
        fillCircle: vi.fn().mockReturnThis(),
        fillRect: vi.fn().mockReturnThis(),
        generateTexture: vi.fn(),
        destroy: vi.fn(),
      }),
      image: vi.fn(() => makeObj()),
      sprite: vi.fn(() => makeObj()),
      rectangle: vi.fn(() => makeObj()),
      particles: vi.fn(() => ({
        setDepth: vi.fn().mockReturnThis(),
        explode: vi.fn(),
        stop: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      })),
    },
    tweens: {
      add: vi.fn(() => ({ remove: vi.fn() })),
    },
  } as unknown as Phaser.Scene;
  return { scene, textures };
}

describe('Gate 2 Visual Upgrade Boundary & Fallback Regressions', () => {
  it('handles all 12 kingdom colors (0..11), neutral (null/-1), and wrap/out-of-bounds (12, 99)', () => {
    expect(PLAYER_COLORS).toHaveLength(12);
    expect(FLAG_SYMBOLS).toHaveLength(12);
    expect(new Set(FLAG_SYMBOLS).size).toBe(12);

    const { scene } = makeMinimalGraphicsScene();

    for (let c = 0; c < 12; c++) {
      expect(emblemForColor(c)).toBe(FLAG_SYMBOLS[c]);
      expect(emblemIconKey(scene, c)).toBe(`mm:emblem:${c}`);
      expect(resolveKingdomHex(c)).toBe(playerColor(c));
      expect(resolveKingdomFaction(c)).toBe(
        c < 4 ? (['blue', 'red', 'yellow', 'purple'] as const)[c] : 'blue',
      );
    }

    // Neutral variants
    for (const neutral of [null, undefined, -1, -5]) {
      expect(emblemForColor(neutral)).toBeNull();
      expect(emblemIconKey(scene, neutral)).toBe('mm:emblem:neutral');
      expect(baseFaction(neutral)).toBe('black');
      expect(resolveKingdomFaction(neutral)).toBe('black');
      expect(resolveKingdomHex(neutral)).toBe(WORLD.neutral);
      expect(colorTexture(scene, neutral, (f) => `unit:${f}`)).toBe('unit:black');
    }

    // Out-of-bounds wrap (12 -> 0, 99 -> 3, 100 -> 4)
    expect(emblemForColor(12)).toBe(FLAG_SYMBOLS[0]);
    expect(emblemForColor(99)).toBe(FLAG_SYMBOLS[99 % 12]);
    expect(emblemIconKey(scene, 12)).toBe('mm:emblem:0');
    expect(emblemIconKey(scene, 99)).toBe(`mm:emblem:${99 % 12}`);
    expect(baseFaction(12)).toBe('blue');
    expect(baseFaction(99)).toBe('purple');
    expect(baseFaction(100)).toBe('blue');
    expect(resolveKingdomHex(12)).toBe(playerColor(0));
    expect(resolveKingdomHex(99)).toBe(playerColor(99 % 12));
    expect(factionsFor([null, -1, 12, 99, 100])).toEqual(['black', 'blue', 'purple']);
  });

  it('guards colorTexture and bakePaletteTextureGPU on Canvas/missing source dimensions without throwing', () => {
    // Missing width/height source image (e.g., unloaded or zero-sized CanvasTexture) falls back to base cleanly.
    const { scene: zeroSizeScene } = makeCanvasScene({ width: 0, height: 0 });
    expect(colorTexture(zeroSizeScene, 4, (f) => `ts:unit:${f}:warrior:idle`)).toBe(
      'ts:unit:blue:warrior:idle',
    );
    expect(bakePaletteTextureGPU(zeroSizeScene, 'ts:unit:blue:warrior:idle', 0x5a9a4a, 'out')).toBe(false);

    // Canvas scene with no WebGL gl
    const noGlScene = { renderer: { type: 2, gl: null } } as unknown as Phaser.Scene;
    expect(registerPaletteSwapFilter(noGlScene)).toBe(false);
    expect(registerWaveFilters(noGlScene)).toBe(false);
    expect(
      applyPaletteSwapFilter(
        noGlScene,
        { enableFilters: vi.fn() } as unknown as Parameters<typeof applyPaletteSwapFilter>[1],
        0x5a9a4a,
      ),
    ).toBeNull();
    expect(bakePaletteTextureGPU(noGlScene, 'missing', 0x5a9a4a, 'out')).toBe(false);

    // GPU bake error recovery: cleans up outKey, img, and controller on draw failure
    const nodes = new Map<string, unknown>();
    const textures = new Map<string, unknown>([
      [
        'base',
        {
          get: () => ({ realWidth: 64, realHeight: 64 }),
          getSourceImage: () => ({ width: 64, height: 64 }),
          getFrameNames: () => ['__BASE'],
        },
      ],
    ]);
    const imgDestroy = vi.fn();
    const clearFilters = vi.fn();
    const throwingWebGLScene = {
      renderer: {
        type: 2,
        gl: {},
        renderNodes: {
          hasNode: (id: string) => nodes.has(id),
          addNodeConstructor: (id: string, ctor: unknown) => nodes.set(id, ctor),
        },
      },
      cameras: { main: {} },
      textures: {
        exists: (k: string) => textures.has(k),
        get: (k: string) => textures.get(k),
        remove: vi.fn((k: string) => textures.delete(k)),
        addDynamicTexture: vi.fn((k: string) => {
          const dt = {
            clear: vi.fn(),
            draw: vi.fn(() => {
              throw new Error('simulated WebGL draw failure');
            }),
          };
          textures.set(k, dt);
          return dt;
        }),
      },
      make: {
        image: vi.fn(() => ({
          enableFilters: vi.fn(),
          filters: { internal: { add: vi.fn(), clear: clearFilters } },
          destroy: imgDestroy,
        })),
      },
    } as unknown as Phaser.Scene;

    expect(bakePaletteTextureGPU(throwingWebGLScene, 'base', 0x5a9a4a, 'failedKey')).toBe(false);
    expect(textures.has('failedKey')).toBe(false);
    expect(clearFilters).toHaveBeenCalledTimes(1);
    expect(imgDestroy).toHaveBeenCalledTimes(1);
  });

  it('never throws in Canvas/headless mode for ArenaAtmosphere or MapAtmosphere', () => {
    const { scene: arenaCanvas } = makeCanvasScene();
    for (const mood of ['day', 'dusk', 'night'] as const) {
      const atmo = new ArenaAtmosphere(arenaCanvas, mood, false);
      atmo.applyCameraGrading(360, 640);
      atmo.addTorchPool(1, 100, 120, 130);
      atmo.setPieceBroken(1, true);
      atmo.addCampLantern(40, 80);
      atmo.attachRiverRipple(180, 90, 400, 44);
      const banner = arenaCanvas.add.image(40, 80, 'banner');
      atmo.attachBannerSway(banner, 0);
      atmo.update(16);
      atmo.destroy();
    }

    const { scene: mapCanvas } = makeCanvasScene();
    const world = { add: vi.fn() } as unknown as Phaser.GameObjects.Layer;
    const hud = { addAt: vi.fn() } as unknown as Phaser.GameObjects.Layer;
    const mapAtmo = new MapAtmosphere({
      scene: mapCanvas,
      world,
      hud,
      viewSize: () => ({ w: 360, h: 640 }),
      reduced: () => false,
    });
    mapAtmo.syncTorches([
      { x: 100, y: 120, kind: 'capital' },
      { x: 200, y: 240, kind: 'watchtower' },
    ]);
    mapAtmo.setMood('dusk');
    mapAtmo.tick(1000);
    mapAtmo.setMood('night');
    mapAtmo.setClose(false);
    mapAtmo.setClose(true);
    mapAtmo.motionChanged();
    mapAtmo.resize();
    mapAtmo.destroy();
  });

  it('enforces exact Africa/Cairo mood boundaries for resolveBattleMood and resolveMapMood', () => {
    // Test both winter (UTC+2) and summer (UTC+3) Cairo dates
    for (const [month, day] of [
      [12, 6],
      [7, 15],
    ] as const) {
      const cairo = (hour: number, minute: number) => fromLocal({ year: 2026, month, day, hour, minute });

      // resolveBattleMood: 16:59 -> day, 17:00 -> dusk, 19:59 -> dusk, 20:00 -> night, 04:59 -> night, 05:00 -> day
      expect(resolveBattleMood(cairo(16, 59))).toBe('day');
      expect(resolveBattleMood(cairo(17, 0))).toBe('dusk');
      expect(resolveBattleMood(cairo(19, 59))).toBe('dusk');
      expect(resolveBattleMood(cairo(20, 0))).toBe('night');
      expect(resolveBattleMood(cairo(23, 59))).toBe('night');
      expect(resolveBattleMood(cairo(0, 0))).toBe('night');
      expect(resolveBattleMood(cairo(4, 59))).toBe('night');
      expect(resolveBattleMood(cairo(5, 0))).toBe('day');

      // resolveMapMood: truce -> night, 17:59 -> day, 18:00 -> dusk, 21:59 -> dusk, 22:00 -> day
      const clock = { speed: 1, truce: true };
      expect(resolveMapMood(clock, cairo(0, 59))).toBe('day');
      expect(resolveMapMood(clock, cairo(1, 0))).toBe('night');
      expect(resolveMapMood(clock, cairo(8, 59))).toBe('night');
      expect(resolveMapMood(clock, cairo(9, 0))).toBe('day');
      expect(resolveMapMood(clock, cairo(17, 59))).toBe('day');
      expect(resolveMapMood(clock, cairo(18, 0))).toBe('dusk');
      expect(resolveMapMood(clock, cairo(21, 59))).toBe('dusk');
      expect(resolveMapMood(clock, cairo(22, 0))).toBe('day');
    }

    // Invalid/null foughtAt & invalid override fallback
    expect(resolveBattleMood(Number.NaN)).toBe('day');
    expect(resolveBattleMood(Number.POSITIVE_INFINITY)).toBe('day');
    expect(resolveBattleMood(-5000)).toBe('day');
    const nightMs = fromLocal({ year: 2026, month: 12, day: 6, hour: 21, minute: 0 });
    expect(resolveBattleMood(nightMs, null)).toBe('night');
    expect(resolveBattleMood(nightMs, 'invalid' as unknown as BattleMood)).toBe('night');
    expect(resolveBattleMood(nightMs, 'day')).toBe('day');
  });

  it('verifies reduced-motion shader gating, GLSL ES 1.00 contracts, and ArenaParticles smoke cap', () => {
    // GLSL contracts
    expect(PALETTE_SWAP_FRAG).toContain('c.rgb / c.a');
    expect(PALETTE_SWAP_FRAG).toContain('outRgb * c.a');
    expect(PALETTE_SWAP_FRAG).toContain('uniform vec3 uBaseHsl;');
    expect(PALETTE_SWAP_FRAG).toContain('uniform vec3 uTargetHsl;');
    expect(WIND_SWAY_FRAG).toContain('float weight = clamp(outTexCoord.y, 0.0, 1.0);');
    expect(WATER_RIPPLE_FRAG).toContain('boundedSampler(uMainSampler');

    // Wave filter reduced-motion uniform gating
    const nodes = new Map<string, unknown>();
    const scene = {
      renderer: {
        type: 2,
        gl: {},
        renderNodes: {
          hasNode: (id: string) => nodes.has(id),
          addNodeConstructor: (id: string, ctor: unknown) => nodes.set(id, ctor),
        },
      },
      cameras: { main: {} },
    } as unknown as Phaser.Scene;
    expect(registerWaveFilters(scene)).toBe(true);
    type NodeCtor = new (m: unknown) => {
      setupUniforms: (c: unknown, ctx: unknown) => void;
      programManager: { setUniform: ReturnType<typeof vi.fn> };
    };
    const SwayNode = nodes.get(WIND_SWAY_NODE_ID) as NodeCtor;
    const swayNode = new SwayNode({});
    const swayCtrl = new WindSwayController(scene.cameras.main, { amplitude: 0.03, reduced: true });
    expect(swayCtrl.setPaddingOverride).toHaveBeenCalledWith(-4, 0, 4, 0);
    swayNode.setupUniforms(swayCtrl, {});
    expect(swayNode.programManager.setUniform).toHaveBeenCalledWith('uAmp', 0);

    const RippleNode = nodes.get(WATER_RIPPLE_NODE_ID) as NodeCtor;
    const rippleNode = new RippleNode({});
    const rippleCtrl = new WaterRippleController(scene.cameras.main, { amplitude: 0.01, reduced: true });
    rippleNode.setupUniforms(rippleCtrl, {});
    expect(rippleNode.programManager.setUniform).toHaveBeenCalledWith('uAmp', 0);

    // ArenaParticles smoke cap & setReduced(true) cleanup
    const { scene: pScene } = makeCanvasScene();
    const particles = new ArenaParticles(pScene, false);
    for (let i = 0; i < 10; i++) {
      const ok = particles.attachPersistentSmoke(i * 25, 100);
      expect(ok).toBe(i < MAX_SMOKE_EMITTERS);
    }
    expect(particles.activeSmokeCount).toBe(MAX_SMOKE_EMITTERS);
    particles.setReduced(true);
    expect(particles.activeSmokeCount).toBe(0);
    expect(particles.attachPersistentSmoke(500, 100)).toBe(false);
    particles.shutdown();
  });
});
