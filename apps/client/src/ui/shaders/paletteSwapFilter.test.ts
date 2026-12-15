import { describe, expect, it, vi } from 'vitest';
import { PLAYER_COLORS } from '../kit/theme.ts';

vi.mock('phaser', () => {
  class Controller {
    active = true;
    camera: unknown;
    renderNode: string;
    constructor(camera: unknown, renderNode: string) {
      this.camera = camera;
      this.renderNode = renderNode;
    }
    setPaddingOverride() {
      return this;
    }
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
      Filters: { Controller },
      Renderer: { WebGL: { RenderNodes: { BaseFilterShader } } },
    },
  };
});

import type Phaser from 'phaser';
import { colorTexture, resolveKingdomFaction, resolveKingdomHex, rgbToHsl } from '../../season/factionArt.ts';
import {
  applyPaletteSwapFilter,
  bakePaletteTextureGPU,
  BASE_BLUE_HEX,
  colorToHsl01,
  PALETTE_SWAP_FRAG,
  PALETTE_SWAP_NODE_ID,
  PaletteSwapController,
  registerPaletteSwapFilter,
} from './paletteSwapFilter.ts';

function fakeWebGLScene() {
  const nodes = new Map<string, unknown>();
  const textures = new Map<string, unknown>();
  const framesAdded: { name: string; cutX: number; cutY: number; cutW: number; cutH: number }[] = [];
  const dt = {
    setSize: vi.fn().mockReturnThis(),
    clear: vi.fn().mockReturnThis(),
    draw: vi.fn().mockReturnThis(),
    render: vi.fn().mockReturnThis(),
    add: vi.fn((name: string, _src: number, cutX: number, cutY: number, cutW: number, cutH: number) => {
      framesAdded.push({ name, cutX, cutY, cutW, cutH });
    }),
  };
  const imgDestroy = vi.fn();
  const clearFilters = vi.fn();
  const addedFilters: unknown[] = [];
  const makeImage = vi.fn(() => ({
    enableFilters: vi.fn(),
    filters: {
      internal: {
        add: vi.fn((c: unknown) => {
          addedFilters.push(c);
          return c;
        }),
        clear: clearFilters,
      },
    },
    destroy: imgDestroy,
  }));
  const addNodeConstructor = vi.fn((id: string, ctor: unknown) => {
    nodes.set(id, ctor);
  });
  const addDynamicTexture = vi.fn((key: string) => {
    textures.set(key, dt);
    return dt;
  });

  const scene = {
    renderer: {
      type: 2,
      gl: {},
      renderNodes: {
        hasNode: (id: string) => nodes.has(id),
        addNodeConstructor,
      },
    },
    cameras: { main: { id: 'main' } },
    textures: {
      exists: (k: string) => textures.has(k),
      get: (k: string) => textures.get(k),
      remove: (k: string) => textures.delete(k),
      addDynamicTexture,
    },
    anims: {
      get: () => undefined,
      exists: () => false,
      create: vi.fn(),
    },
    make: { image: makeImage },
  } as unknown as Phaser.Scene;

  return {
    scene,
    nodes,
    textures,
    dt,
    framesAdded,
    makeImage,
    addNodeConstructor,
    addDynamicTexture,
    imgDestroy,
    clearFilters,
    addedFilters,
  };
}

describe('paletteSwapFilter', () => {
  it('defines GLSL shader templates, uniforms and converts RGB to normalized HSL', () => {
    expect(PALETTE_SWAP_FRAG).toContain('#pragma phaserTemplate(shaderName)');
    expect(PALETTE_SWAP_FRAG).toContain('#pragma phaserTemplate(fragmentHeader)');
    expect(PALETTE_SWAP_FRAG).toContain('uniform vec3 uTargetHsl;');
    expect(PALETTE_SWAP_FRAG).toContain('uniform vec3 uBaseHsl;');
    expect(PALETTE_SWAP_FRAG).toContain('uniform float uEnabled;');

    for (const c of PLAYER_COLORS) {
      const [h, s, l] = rgbToHsl((c >> 16) & 255, (c >> 8) & 255, c & 255);
      const [h01, s01, l01] = colorToHsl01(c);
      expect(h01).toBeCloseTo(h / 360, 6);
      expect(s01).toBeCloseTo(s, 6);
      expect(l01).toBeCloseTo(l, 6);
    }

    const ctrl = new PaletteSwapController({} as Phaser.Cameras.Scene2D.Camera, 0x5a9a4a);
    expect(ctrl.renderNode).toBe(PALETTE_SWAP_NODE_ID);
    expect(ctrl.targetColor).toBe(0x5a9a4a);
    expect(ctrl.enabled).toBe(true);
  });

  it('registers once on WebGL and returns false on Canvas/headless', () => {
    const canvasScene = { renderer: { type: 1 } } as unknown as Phaser.Scene;
    expect(registerPaletteSwapFilter(canvasScene)).toBe(false);

    const { scene, addNodeConstructor, nodes } = fakeWebGLScene();
    expect(registerPaletteSwapFilter(scene)).toBe(true);
    expect(registerPaletteSwapFilter(scene)).toBe(true);
    expect(addNodeConstructor).toHaveBeenCalledTimes(1);

    const Ctor = nodes.get(PALETTE_SWAP_NODE_ID) as new (m: unknown) => {
      setupUniforms: (c: PaletteSwapController, ctx: unknown) => void;
      programManager: { setUniform: ReturnType<typeof vi.fn> };
    };
    const node = new Ctor({});
    const ctrl = new PaletteSwapController(scene.cameras.main, 0x5a9a4a, true);
    node.setupUniforms(ctrl, {});
    expect(node.programManager.setUniform).toHaveBeenCalledWith('uBaseHsl', colorToHsl01(BASE_BLUE_HEX));
    expect(node.programManager.setUniform).toHaveBeenCalledWith('uTargetHsl', colorToHsl01(0x5a9a4a));
    expect(node.programManager.setUniform).toHaveBeenCalledWith('uEnabled', 1.0);
  });

  it('bakes palette-swapped DynamicTexture with exact frames and cleans up temporaries', () => {
    const {
      scene,
      textures,
      dt,
      framesAdded,
      makeImage,
      addDynamicTexture,
      imgDestroy,
      clearFilters,
      addedFilters,
    } = fakeWebGLScene();

    const baseSrc = {
      get: (name: string) =>
        name === '__BASE'
          ? { realWidth: 385, realHeight: 193, cutX: 0, cutY: 0, cutWidth: 385, cutHeight: 193 }
          : { cutX: name === '0' ? 0 : 192, cutY: 0, cutWidth: 192, cutHeight: 192 },
      getSourceImage: () => ({ width: 385, height: 193 }),
      getFrameNames: () => ['__BASE', '0', '1'],
    };
    textures.set('ts:unit:blue:warrior:idle', baseSrc);

    const ok = bakePaletteTextureGPU(scene, 'ts:unit:blue:warrior:idle', 0x5a9a4a, 'baked:4');
    expect(ok).toBe(true);
    expect(addDynamicTexture).toHaveBeenCalledWith('baked:4', 2, 2, false);
    expect(dt.setSize).toHaveBeenCalledWith(385, 193, false);
    expect(makeImage).toHaveBeenCalledWith({
      x: 385 / 2,
      y: 193 / 2,
      key: 'ts:unit:blue:warrior:idle',
      frame: '__BASE',
      add: false,
    });
    expect(dt.clear).toHaveBeenCalledTimes(1);
    expect(dt.draw).toHaveBeenCalledTimes(1);
    expect(dt.render).toHaveBeenCalledTimes(1);
    expect(framesAdded).toEqual([
      { name: '0', cutX: 0, cutY: 0, cutW: 192, cutH: 192 },
      { name: '1', cutX: 192, cutY: 0, cutW: 192, cutH: 192 },
    ]);
    expect(clearFilters).toHaveBeenCalledTimes(1);
    expect(imgDestroy).toHaveBeenCalledTimes(1);
    expect((addedFilters[0] as PaletteSwapController).destroy).toHaveBeenCalled();

    // Also test applyPaletteSwapFilter & colorTexture integration for 12 colors + null
    const target = {
      enableFilters: vi.fn(),
      filters: { internal: { add: vi.fn() } },
    } as unknown as Parameters<typeof applyPaletteSwapFilter>[1];
    expect(applyPaletteSwapFilter(scene, target, 0xd9823b)).toBeInstanceOf(PaletteSwapController);

    expect(colorTexture(scene, null, (f) => `ts:unit:${f}:warrior:idle`)).toBe('ts:unit:black:warrior:idle');
    expect(colorTexture(scene, -1, (f) => `ts:unit:${f}:warrior:idle`)).toBe('ts:unit:black:warrior:idle');
    expect(colorTexture(scene, 4, (f) => `ts:unit:${f}:warrior:idle`)).toBe('ts:unit:blue:warrior:idle@c4');
    expect(resolveKingdomFaction(null)).toBe('black');
    expect(resolveKingdomFaction(5)).toBe('blue');
    expect(resolveKingdomHex(null)).toBe(0x56657e);
  });
});
