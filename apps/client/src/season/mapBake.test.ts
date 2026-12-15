import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: {
    Scenes: {
      Events: {
        SHUTDOWN: 'shutdown',
      },
    },
  },
}));

import type Phaser from 'phaser';
import { MapBake, maxBakeTextureSize, quantizeBakeScale } from './mapBake.ts';

function fakeScene(maxTex = 4096) {
  const rts: {
    x: number;
    y: number;
    width: number;
    height: number;
    scaleX: number;
    scaleY: number;
    camera: {
      zoom: number;
      scrollX: number;
      scrollY: number;
      setOrigin: ReturnType<typeof vi.fn>;
      setZoom: ReturnType<typeof vi.fn>;
      setScroll: ReturnType<typeof vi.fn>;
    };
    resize: ReturnType<typeof vi.fn>;
    setOrigin: ReturnType<typeof vi.fn>;
    setDepth: ReturnType<typeof vi.fn>;
    setPosition: ReturnType<typeof vi.fn>;
    setScale: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    draw: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }[] = [];

  const makeGraphics = () => {
    const g = {
      depth: 0,
      visible: true,
      setDepth: vi.fn((d: number) => {
        g.depth = d;
        return g;
      }),
      destroy: vi.fn(),
    };
    return g;
  };

  const makeRt = (x: number, y: number, width: number, height: number) => {
    const cam = {
      zoom: 1,
      scrollX: 0,
      scrollY: 0,
      setOrigin: vi.fn(() => cam),
      setZoom: vi.fn((z: number) => {
        cam.zoom = z;
        return cam;
      }),
      setScroll: vi.fn((sx: number, sy: number) => {
        cam.scrollX = sx;
        cam.scrollY = sy;
        return cam;
      }),
    };
    const rt = {
      x,
      y,
      width,
      height,
      scaleX: 1,
      scaleY: 1,
      camera: cam,
      resize: vi.fn((w: number, h: number) => {
        rt.width = w;
        rt.height = h;
        return rt;
      }),
      setOrigin: vi.fn(() => rt),
      setDepth: vi.fn(() => rt),
      setPosition: vi.fn((nx: number, ny: number) => {
        rt.x = nx;
        rt.y = ny;
        return rt;
      }),
      setScale: vi.fn((s: number) => {
        rt.scaleX = s;
        rt.scaleY = s;
        return rt;
      }),
      clear: vi.fn(() => rt),
      draw: vi.fn(() => rt),
      render: vi.fn(() => rt),
      destroy: vi.fn(),
    };
    rts.push(rt);
    return rt;
  };

  const scene = {
    events: new EventEmitter(),
    renderer: {
      gl: {
        MAX_TEXTURE_SIZE: 0x0d33,
        getParameter: vi.fn(() => maxTex),
      },
    },
    make: {
      graphics: vi.fn(makeGraphics),
      renderTexture: vi.fn((cfg: { x: number; y: number; width: number; height: number }) =>
        makeRt(cfg.x, cfg.y, cfg.width, cfg.height),
      ),
    },
  } as unknown as Phaser.Scene;

  const layer = { add: vi.fn() } as unknown as Phaser.GameObjects.Layer;
  return { scene, layer, rts };
}

describe('MapBake', () => {
  it('quantizes bake scale into discrete <= 2x tiers', () => {
    const b1 = quantizeBakeScale(1.05);
    const b2 = quantizeBakeScale(1.4);
    const b3 = quantizeBakeScale(1.9);
    expect(b1).toBe(b2);
    expect(b2).toBe(b3);

    const next = quantizeBakeScale(2.1);
    expect(next).toBeGreaterThan(b3);
    expect(next / b3).toBeLessThanOrEqual(2);
  });

  it('does not redraw during a small pinch, then sharpens once when it rests', () => {
    const { scene, layer, rts } = fakeScene(4096);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);

    bake.update(500, 500, 1.05, 390, 844, 1, { moving: true });
    bake.update(500, 500, 1.3, 390, 844, 1, { moving: true });
    bake.update(500, 500, 1.6, 390, 844, 1, { moving: true });
    bake.update(500, 500, 1.8, 390, 844, 1, { moving: true });
    expect(rts).toHaveLength(1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // At rest: one sharp bake (at least one texel per device pixel), then nothing more at that zoom.
    bake.update(500, 500, 1.8, 390, 844, 1);
    bake.update(500, 500, 1.8, 390, 844, 1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(2);
    expect(1 / (rts[0]?.scaleX ?? 1)).toBeGreaterThanOrEqual(1.8);

    // Crossing into the next scale bucket triggers a single re-bake
    bake.update(500, 500, 2.1, 390, 844, 1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(3);
  });

  it('keeps the texture small: created tiny, at most 1.25 texels per device pixel', () => {
    const { scene, layer, rts } = fakeScene(4096);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);
    bake.update(500, 500, 1.15, 393, 780, 2);
    // Phaser leaks the texture it allocates at creation, so that one must be tiny.
    expect(vi.mocked(scene.make.renderTexture).mock.calls[0]?.[0]).toMatchObject({ width: 2, height: 2 });
    const rt = rts[0];
    if (!rt) throw new Error('expected renderTexture');
    expect(1 / rt.scaleX).toBeGreaterThanOrEqual(1.15 * 2);
    expect(rt.width * rt.height * 4).toBeLessThan(18 * 1024 * 1024);
  });

  it('does not redraw every frame when the GPU limit keeps the texture soft', () => {
    const { scene, layer, rts } = fakeScene(1024);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);
    for (let i = 0; i < 5; i++) bake.update(500, 500, 2.4, 390, 844, 3);
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);
  });

  it('clamps backing dimensions to MAX_TEXTURE_SIZE while covering full world viewport without clipping', () => {
    const { scene, layer, rts } = fakeScene(2048);
    expect(maxBakeTextureSize(scene)).toBe(2048);

    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);
    bake.update(600, 600, 1.15, 430, 844, 2);

    const rt = rts[0];
    if (!rt) throw new Error('expected renderTexture');
    expect(rt.width).toBeLessThanOrEqual(2048);
    expect(rt.height).toBeLessThanOrEqual(2048);

    // World bounds covered by the RenderTexture must fully enclose the visible viewport + margin
    const coveredW = rt.width * rt.scaleX;
    const coveredH = rt.height * rt.scaleY;
    const visibleW = 430 / 1.15;
    const visibleH = 844 / 1.15;
    expect(coveredW).toBeGreaterThanOrEqual(visibleW * 1.49);
    expect(coveredH).toBeGreaterThanOrEqual(visibleH * 1.49);
  });

  it('re-bakes when zooming out past the 25% margin within the same scale bucket', () => {
    const { scene, layer, rts } = fakeScene(4096);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);

    // Start near top of bucket 2 (z = 1.9) -> 25% margin on each side gives 1.5x total coverage
    bake.update(500, 500, 1.9, 390, 844, 1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // Zoom out slightly near centre -> still inside margin -> no re-bake
    bake.update(500, 500, 1.6, 390, 844, 1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // Pan slightly and zoom out within the same bucket (1.2) so viewport crosses cached edge -> must re-bake
    bake.update(560, 500, 1.2, 390, 844, 1);
    expect(rts[0]?.render).toHaveBeenCalledTimes(2);
    const rt = rts[0];
    if (!rt) throw new Error('expected renderTexture');
    expect(rt.width * rt.scaleX).toBeGreaterThanOrEqual(390 / 1.2);
    expect(rt.height * rt.scaleY).toBeGreaterThanOrEqual(844 / 1.2);
  });

  it('defers upsample re-bakes during zoom-in flights until the flight settles', () => {
    const { scene, layer, rts } = fakeScene(4096);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);

    // Start settled at far zoom (0.5, dpr=2 -> bucket 1.0)
    bake.update(500, 500, 0.5, 390, 844, 2, { deferUpsample: false, worldSize: 1000 });
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // Flight zooming IN through 0.7 -> 0.9 -> 1.15 with deferUpsample=true: zero mid-flight upsamples
    bake.update(500, 500, 0.7, 390, 844, 2, { deferUpsample: true, targetZoom: 1.15, worldSize: 1000 });
    bake.update(500, 500, 0.9, 390, 844, 2, { deferUpsample: true, targetZoom: 1.15, worldSize: 1000 });
    bake.update(500, 500, 1.15, 390, 844, 2, { deferUpsample: true, targetZoom: 1.15, worldSize: 1000 });
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // Flight finishes (deferUpsample=false): performs one crisp post-flight bake
    bake.update(500, 500, 1.15, 390, 844, 2, { deferUpsample: false, worldSize: 1000 });
    expect(rts[0]?.render).toHaveBeenCalledTimes(2);
  });

  it('covers zoom-out flight destination in a single bake clamped to world bounds without clipping', () => {
    const { scene, layer, rts } = fakeScene(4096);
    const bake = new MapBake(scene, layer, 2);
    bake.set('territory', [bake.make(2)]);

    // Initial close-zoom bake
    bake.update(500, 500, 1.15, 390, 844, 2, { deferUpsample: false, worldSize: 1000 });
    expect(rts[0]?.render).toHaveBeenCalledTimes(1);

    // Zoom-out flight from 1.15 -> targetZoom 0.35 across intermediate frames
    for (const z of [1.0, 0.8, 0.6, 0.45, 0.35]) {
      bake.update(500, 500, z, 390, 844, 2, { deferUpsample: true, targetZoom: 0.35, worldSize: 1000 });
    }
    // Settled at destination
    bake.update(500, 500, 0.35, 390, 844, 2, { deferUpsample: false, worldSize: 1000 });

    // Only 1 zoom-out bake after the initial close bake, covering full [0..1000] world without clipping
    expect(rts[0]?.render).toHaveBeenCalledTimes(2);
    const rt = rts[0];
    if (!rt) throw new Error('expected renderTexture');
    expect(rt.x).toBeLessThanOrEqual(0);
    expect(rt.y).toBeLessThanOrEqual(0);
    expect(rt.x + rt.width * rt.scaleX).toBeGreaterThanOrEqual(1000);
    expect(rt.y + rt.height * rt.scaleY).toBeGreaterThanOrEqual(1000);
    expect(rt.width).toBeLessThanOrEqual(4096);
    expect(rt.height).toBeLessThanOrEqual(4096);
  });
});
