import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    WEBGL: 2,
    CANVAS: 1,
    BlendModes: { NORMAL: 0, ADD: 1, MULTIPLY: 2 },
  },
}));

import type Phaser from 'phaser';
import { MapAtmosphere, NIGHT_MOON_TINT_MATRIX, resolveMapMood } from './mapAtmosphere.ts';

function fakeWebGLScene() {
  const cm = {
    alpha: 1,
    reset: vi.fn(function (this: typeof cm) {
      this.alpha = 1;
      return this;
    }),
    brightness: vi.fn(function (this: typeof cm) {
      return this;
    }),
    saturate: vi.fn(function (this: typeof cm) {
      return this;
    }),
    sepia: vi.fn(function (this: typeof cm) {
      return this;
    }),
    multiply: vi.fn(function (this: typeof cm) {
      return this;
    }),
    night: vi.fn(function (this: typeof cm) {
      return this;
    }),
  };
  const cmFilter = { colorMatrix: cm, destroy: vi.fn() };
  const vigFilter = { radius: 0, strength: 0, setColor: vi.fn(), destroy: vi.fn() };

  const uiCam = { filters: { internal: { addColorMatrix: vi.fn() }, external: { addVignette: vi.fn() } } };
  const mainCam = {
    filters: {
      internal: { addColorMatrix: vi.fn(() => cmFilter), remove: vi.fn() },
      external: { addVignette: vi.fn(() => vigFilter), remove: vi.fn() },
    },
  };

  const makeObj = () => {
    const obj = {
      x: 0,
      y: 0,
      visible: true,
      alpha: 1,
      setVisible: vi.fn(function (this: typeof obj, v: boolean) {
        this.visible = v;
        return this;
      }),
      setAlpha: vi.fn(function (this: typeof obj, a: number) {
        this.alpha = a;
        return this;
      }),
      setBlendMode: vi.fn(() => obj),
      setTint: vi.fn(() => obj),
      setScale: vi.fn(() => obj),
      setDepth: vi.fn(() => obj),
      setOrigin: vi.fn(() => obj),
      setPosition: vi.fn(() => obj),
      setSize: vi.fn(() => obj),
      setDisplaySize: vi.fn(() => obj),
      setFillStyle: vi.fn(() => obj),
      stop: vi.fn(() => obj),
      setFrame: vi.fn(() => obj),
      destroy: vi.fn(),
      texture: { key: 'ts:fx:fire2' },
      anims: { isPlaying: false },
      play: vi.fn(),
    };
    return obj;
  };

  const scene = {
    renderer: { type: 2, gl: {} },
    cameras: { main: mainCam, ui: uiCam },
    textures: { exists: () => false, addCanvas: vi.fn() },
    anims: { exists: () => false },
    add: {
      image: vi.fn(() => makeObj()),
      sprite: vi.fn(() => makeObj()),
      rectangle: vi.fn(() => makeObj()),
    },
  } as unknown as Phaser.Scene;

  return { scene, cm, cmFilter, vigFilter, mainCam, uiCam };
}

describe('mapAtmosphere', () => {
  it('resolves day, dusk (18:00-21:59 Cairo), and truce night cleanly', () => {
    // 2026-06-01 in Africa/Cairo is UTC+3 (EEST)
    const cairoHourUtc = (h: number) => Date.UTC(2026, 5, 1, h - 3, 30, 0);

    expect(resolveMapMood({ speed: 1, truce: true }, cairoHourUtc(12))).toBe('day');
    expect(resolveMapMood({ speed: 1, truce: true }, cairoHourUtc(19))).toBe('dusk');
    expect(resolveMapMood({ speed: 1, truce: true }, cairoHourUtc(21))).toBe('dusk');
    expect(resolveMapMood({ speed: 1, truce: true }, cairoHourUtc(22))).toBe('day');
    // 01:00-09:00 Cairo truce -> night when truce is enabled, day when truce is off
    expect(resolveMapMood({ speed: 1, truce: true }, cairoHourUtc(3))).toBe('night');
    expect(resolveMapMood({ speed: 1, truce: false }, cairoHourUtc(3))).toBe('day');
  });

  it('applies WebGL ColorMatrix + Vignette strictly on cameras.main (never ui camera or night preset)', () => {
    const { scene, cm, vigFilter, mainCam, uiCam } = fakeWebGLScene();
    const world = { add: vi.fn() } as unknown as Phaser.GameObjects.Layer;
    const hud = { addAt: vi.fn() } as unknown as Phaser.GameObjects.Layer;
    const atmo = new MapAtmosphere({
      scene,
      world,
      hud,
      viewSize: () => ({ w: 390, h: 844 }),
      reduced: () => false,
    });

    expect(mainCam.filters.internal.addColorMatrix).toHaveBeenCalledTimes(1);
    expect(mainCam.filters.external.addVignette).toHaveBeenCalledTimes(1);
    expect(uiCam.filters.internal.addColorMatrix).not.toHaveBeenCalled();
    expect(uiCam.filters.external.addVignette).not.toHaveBeenCalled();
    expect(hud.addAt).not.toHaveBeenCalled();

    // Day preset
    expect(cm.brightness).toHaveBeenCalledWith(1.03);
    expect(cm.saturate).toHaveBeenCalledWith(0.06, true);

    // Dusk preset
    atmo.setMood('dusk');
    expect(cm.sepia).toHaveBeenCalledWith(false);
    expect(cm.alpha).toBe(0.22);
    expect(vigFilter.strength).toBe(0.34);

    // Night preset (cool moonlight, never .night() or brightness(0.03))
    atmo.setMood('night');
    expect(cm.night).not.toHaveBeenCalled();
    expect(cm.brightness).toHaveBeenCalledWith(0.76);
    expect(cm.saturate).toHaveBeenCalledWith(-0.22, true);
    expect(cm.multiply).toHaveBeenCalledWith([...NIGHT_MOON_TINT_MATRIX], true);
    expect(vigFilter.strength).toBe(0.48);

    atmo.destroy();
  });

  it('keeps Canvas fallback wash/vignette in hud at index 0, never in world', () => {
    const hudAddAt = vi.fn();
    const worldAdd = vi.fn();
    const makeObj = () => {
      const o = {
        setOrigin: vi.fn(() => o),
        setSize: vi.fn(() => o),
        setPosition: vi.fn(() => o),
        setDisplaySize: vi.fn(() => o),
        setFillStyle: vi.fn(() => o),
        setAlpha: vi.fn(() => o),
        setVisible: vi.fn(() => o),
        destroy: vi.fn(),
      };
      return o;
    };
    const canvasScene = {
      renderer: { type: 1 },
      cameras: { main: {} },
      textures: { exists: () => false, addCanvas: vi.fn() },
      add: { rectangle: vi.fn(() => makeObj()), image: vi.fn(() => makeObj()) },
    } as unknown as Phaser.Scene;

    const atmo = new MapAtmosphere({
      scene: canvasScene,
      world: { add: worldAdd } as unknown as Phaser.GameObjects.Layer,
      hud: { addAt: hudAddAt } as unknown as Phaser.GameObjects.Layer,
      viewSize: () => ({ w: 360, h: 640 }),
      reduced: () => true,
    });

    expect(hudAddAt).toHaveBeenCalled();
    expect(hudAddAt.mock.calls[0]?.[1]).toBe(0);
    expect(worldAdd).not.toHaveBeenCalled();
    atmo.setMood('night');
    atmo.destroy();
  });
});
