import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapWarningView, SeasonMapView } from '@mamalik/shared';

const { createdTexts } = vi.hoisted(() => ({
  createdTexts: [] as { text: string; resolution: number; destroy: ReturnType<typeof vi.fn> }[],
}));

vi.mock('phaser', () => {
  class Vector2 {
    constructor(
      public x = 0,
      public y = 0,
    ) {}
  }
  class Rectangle {
    constructor(
      public x = 0,
      public y = 0,
      public width = 0,
      public height = 0,
    ) {}
    get right() {
      return this.x + this.width;
    }
    get bottom() {
      return this.y + this.height;
    }
  }
  const chainable = <T extends Record<string, unknown>>(obj: T) => obj;
  class Scene {
    scale = { canvas: {}, width: 780, height: 1688, resize: vi.fn() };
    cameras = {
      main: {
        width: 780,
        height: 1688,
        worldView: new Rectangle(0, 0, 780, 1688),
        setBackgroundColor: vi.fn().mockReturnThis(),
        setZoom: vi.fn().mockReturnThis(),
        centerOn: vi.fn().mockReturnThis(),
        shake: vi.fn(),
        shakeEffect: { reset: vi.fn() },
        ignore: vi.fn(),
      },
      add: vi.fn((_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        setOrigin: vi.fn().mockReturnThis(),
        setZoom: vi.fn().mockReturnThis(),
        setScroll: vi.fn().mockReturnThis(),
        ignore: vi.fn().mockReturnThis(),
        setSize: vi.fn(function (this: { width: number; height: number }, nw: number, nh: number) {
          this.width = nw;
          this.height = nh;
          return this;
        }),
      })),
    };
    events = new EventEmitter();
    load = { isLoading: () => false };
    anims = { exists: () => false, create: vi.fn(), generateFrameNumbers: vi.fn(() => []) };
    textures = { exists: () => false, addCanvas: vi.fn(), get: () => ({ add: vi.fn(), has: () => false }) };
    registry = { get: vi.fn(), set: vi.fn() };
    sys = { updateList: { getActive: () => [] } };
    tweens = {
      getTweens: () => [],
      killTweensOf: vi.fn(),
      add: vi.fn(() => ({
        isInfinite: false,
        isPlaying: () => true,
        pause: vi.fn(),
        resume: vi.fn(),
        updateTo: vi.fn(),
      })),
    };
    time = {
      now: 1000,
      addEvent: vi.fn((cfg: Record<string, unknown>) => cfg),
      delayedCall: vi.fn(),
    };
    make = {
      graphics: vi.fn(() => {
        const g = {
          x: 0,
          y: 0,
          name: '',
          depth: 0,
          visible: true,
          setName: vi.fn((n: string) => {
            g.name = n;
            return g;
          }),
          setPosition: vi.fn((nx: number, ny: number) => {
            g.x = nx;
            g.y = ny;
            return g;
          }),
          setDepth: vi.fn((d: number) => {
            g.depth = d;
            return g;
          }),
          setVisible: vi.fn((v: boolean) => {
            g.visible = v;
            return g;
          }),
          clear: vi.fn(() => g),
          fillStyle: vi.fn(() => g),
          fillPoints: vi.fn(() => g),
          fillCircle: vi.fn(() => g),
          fillEllipse: vi.fn(() => g),
          fillRoundedRect: vi.fn(() => g),
          fillTriangle: vi.fn(() => g),
          lineStyle: vi.fn(() => g),
          strokePoints: vi.fn(() => g),
          strokeCircle: vi.fn(() => g),
          strokeRect: vi.fn(() => g),
          strokeRoundedRect: vi.fn(() => g),
          lineBetween: vi.fn(() => g),
          setAlpha: vi.fn(() => g),
          beginPath: vi.fn(() => g),
          arc: vi.fn(() => g),
          moveTo: vi.fn(() => g),
          lineTo: vi.fn(() => g),
          closePath: vi.fn(() => g),
          fillPath: vi.fn(() => g),
          strokePath: vi.fn(() => g),
          generateTexture: vi.fn(),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return g;
      }),
      renderTexture: vi.fn((cfg: { x: number; y: number; width: number; height: number }) => {
        const cam = {
          setOrigin: vi.fn(() => cam),
          setZoom: vi.fn(() => cam),
          setScroll: vi.fn(() => cam),
        };
        const rt = {
          ...cfg,
          camera: cam,
          resize: vi.fn(),
          setOrigin: vi.fn(() => rt),
          setDepth: vi.fn(() => rt),
          setPosition: vi.fn(() => rt),
          setScale: vi.fn(() => rt),
          clear: vi.fn(() => rt),
          draw: vi.fn(() => rt),
          render: vi.fn(() => rt),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return rt;
      }),
    };
    add = {
      layer: vi.fn(() => ({ add: vi.fn(), addAt: vi.fn() })),
      graphics: vi.fn(() => this.make.graphics()),
      container: vi.fn((x = 0, y = 0, children: unknown[] = []) => {
        const c = {
          x,
          y,
          visible: true,
          list: [...children],
          add: vi.fn((items: unknown | unknown[]) => {
            if (Array.isArray(items)) c.list.push(...items);
            else c.list.push(items);
            return c;
          }),
          setDepth: vi.fn(() => c),
          setAlpha: vi.fn(() => c),
          setScale: vi.fn(() => c),
          setVisible: vi.fn((v: boolean) => {
            c.visible = v;
            return c;
          }),
          setPosition: vi.fn((nx: number, ny: number) => {
            c.x = nx;
            c.y = ny;
            return c;
          }),
          setData: vi.fn(() => c),
          getData: vi.fn(() => false),
          getByName: vi.fn(
            (name: string) => c.list.find((item) => (item as { name?: string })?.name === name) ?? null,
          ),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return chainable(c);
      }),
      circle: vi.fn((x = 0, y = 0) => {
        const a = {
          x,
          y,
          visible: true,
          setStrokeStyle: vi.fn(() => a),
          setDepth: vi.fn(() => a),
          setAlpha: vi.fn(() => a),
          setScale: vi.fn(() => a),
          setVisible: vi.fn((v: boolean) => {
            a.visible = v;
            return a;
          }),
          setPosition: vi.fn((nx: number, ny: number) => {
            a.x = nx;
            a.y = ny;
            return a;
          }),
          setRadius: vi.fn(() => a),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return a;
      }),
      rectangle: vi.fn((x = 0, y = 0) => {
        const r = {
          x,
          y,
          visible: true,
          setRounded: vi.fn(() => r),
          setStrokeStyle: vi.fn(() => r),
          setFillStyle: vi.fn(() => r),
          setOrigin: vi.fn(() => r),
          setSize: vi.fn(() => r),
          setAlpha: vi.fn(() => r),
          setVisible: vi.fn((v: boolean) => {
            r.visible = v;
            return r;
          }),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return r;
      }),
      image: vi.fn((x = 0, y = 0) => {
        const im = {
          x,
          y,
          width: 64,
          height: 64,
          scaleX: 1,
          visible: true,
          setOrigin: vi.fn(() => im),
          setScale: vi.fn((s: number) => {
            im.scaleX = s;
            return im;
          }),
          setDisplaySize: vi.fn(() => im),
          setAlpha: vi.fn(() => im),
          setDepth: vi.fn(() => im),
          setX: vi.fn((nx: number) => {
            im.x = nx;
            return im;
          }),
          setPosition: vi.fn(() => im),
          setVisible: vi.fn((v: boolean) => {
            im.visible = v;
            return im;
          }),
          setData: vi.fn(() => im),
          getData: vi.fn(),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return im;
      }),
      sprite: vi.fn((x = 0, y = 0) => {
        const sp = {
          x,
          y,
          visible: true,
          texture: { key: '' },
          anims: { isPlaying: false, isPaused: false, pause: vi.fn(), resume: vi.fn() },
          setOrigin: vi.fn(() => sp),
          setScale: vi.fn(() => sp),
          setDepth: vi.fn(() => sp),
          setPosition: vi.fn(() => sp),
          setVisible: vi.fn((v: boolean) => {
            sp.visible = v;
            return sp;
          }),
          setData: vi.fn(() => sp),
          getData: vi.fn(() => 0),
          play: vi.fn(() => sp),
          stop: vi.fn(() => sp),
          setFrame: vi.fn(() => sp),
          destroy: vi.fn(),
          once: vi.fn(),
        };
        return sp;
      }),
    };
  }
  return {
    default: {
      WEBGL: 2,
      CANVAS: 1,
      BlendModes: { NORMAL: 0, ADD: 1, MULTIPLY: 2 },
      GameObjects: {
        Container: class {
          x = 0;
        },
        Sprite: class {
          x = 0;
        },
      },
      Scene,
      Math: {
        Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)),
        Vector2,
      },
      Geom: { Rectangle },
      Scenes: { Events: { SHUTDOWN: 'shutdown' } },
      Scale: { Events: { RESIZE: 'resize' } },
      Core: {
        Events: {
          PRE_STEP: 'prestep',
          STEP: 'step',
          POST_STEP: 'poststep',
          PRE_RENDER: 'prerender',
          POST_RENDER: 'postrender',
          BOOT: 'boot',
          READY: 'ready',
          DESTROY: 'destroy',
        },
      },
    },
  };
});

vi.mock('../ui/kit/index.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    prepareKit: vi.fn(),
    setKitText: vi.fn((t: { text: string }, next: string) => {
      t.text = next;
    }),
    kitText: vi.fn((_scene: unknown, _x: number, _y: number, text: string) => {
      const t = {
        text,
        name: '',
        width: 24,
        resolution: 1,
        setOrigin: vi.fn(() => t),
        setResolution: vi.fn((r: number) => {
          t.resolution = r;
          return t;
        }),
        setX: vi.fn(() => t),
        setScale: vi.fn(() => t),
        setPosition: vi.fn(() => t),
        setName: vi.fn((n: string) => {
          t.name = n;
          return t;
        }),
        setData: vi.fn(() => t),
        getData: vi.fn(),
        destroy: vi.fn(),
        once: vi.fn(),
      };
      createdTexts.push(t);
      return t;
    }),
  };
});

vi.mock('../ui/emblemArt.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    emblemIconKey: vi.fn(() => 'emblem:0'),
    drawEmblemSymbol: vi.fn(),
    emblemForColor: vi.fn(() => null),
  };
});

vi.mock('../ui/arabicDioramaArt.ts', () => ({
  arabBannerKey: vi.fn(() => 'arab:banner:0'),
  DOME_KEY: 'arab:dome',
  GATE_KEY: 'arab:gate',
  PALM_KEYS: ['arab:palm:1'],
  ensureArabicDioramaArt: vi.fn(),
}));

import { SeasonMapScene } from './SeasonMapScene.ts';
import type { MapBuild } from './mapBuild.ts';

function sampleMap(opts?: { betrayal?: boolean }): SeasonMapView {
  const now = Date.now();
  return {
    season: { id: 's1', day: 1, totalDays: 21, startsAt: now - 3600_000, endsAt: now + 20 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [
      { id: 'k1', name: 'مملكتي', color: 0, capitalRegionId: 'r1', regionCount: 1 },
      {
        id: 'k2',
        name: 'خصم',
        color: 1,
        capitalRegionId: 'r2',
        regionCount: 1,
        ...(opts?.betrayal ? { betrayalUntil: now + 3_600_000 } : {}),
      },
    ],
    regions: [
      {
        id: 'r1',
        x: 0,
        y: 0,
        fog: 'visible',
        seenAt: null,
        isCapital: true,
        ownerId: 'k1',
        name: 'القاهرة',
        terrain: 'plains',
        richness: 'normal',
        sites: [{ kind: 'farmland', stars: 2, level: 1, ratePerHour: 24 }],
        slotCount: 2,
        slots: [
          { building: 'barracks', level: 1 },
          { building: null, level: 0 },
        ],
        garrison: { swordsman: 10 },
        stabilizingUntil: null,
        economy: { supplied: true, production: { food: 24, wood: 0, stone: 0, iron: 0, gold: 0 } },
      },
      {
        id: 'r2',
        x: 200,
        y: 100,
        fog: 'visible',
        seenAt: null,
        isCapital: true,
        ownerId: 'k2',
        name: 'دمشق',
        terrain: 'forest',
        richness: 'normal',
        sites: [],
        slotCount: 1,
        slots: null,
        garrison: null,
        stabilizingUntil: null,
        economy: null,
        burned: { target: 'site', position: 0, until: now + 3_600_000 },
      },
    ],
    roads: [['r1', 'r2']],
    armies: [],
    warnings: [],
    pacts: [],
    economy: {
      updatedAt: now,
      stock: {
        food: { amount: 100, ratePerHour: 10, cap: 500 },
        wood: { amount: 100, ratePerHour: 10, cap: 500 },
        stone: { amount: 100, ratePerHour: 10, cap: 500 },
        iron: { amount: 100, ratePerHour: 10, cap: 500 },
        gold: { amount: 100, ratePerHour: 10, cap: 500 },
      },
      queue: [
        {
          id: 'q1',
          regionId: 'r1',
          target: 'slot',
          position: 1,
          building: 'watchtower',
          level: 1,
          status: 'in_progress',
          startedAt: now - 5000,
          completesAt: now + 5000,
        },
      ],
      lanes: {
        main: { active: 1, queued: 0, maxActive: 2, maxQueued: 3 },
        capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
      },
      upkeep: { food: 0, gold: 0 },
      training: [],
      moves: [],
    },
  } as unknown as SeasonMapView;
}

function makeScene(dpr = 2, betrayal = true) {
  createdTexts.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) });
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
  const host = Object.assign(new EventTarget(), {
    clientWidth: 390,
    clientHeight: 844,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: vi.fn(),
  });
  const scene = new SeasonMapScene(host as unknown as HTMLDivElement, dpr, sampleMap({ betrayal }), vi.fn());
  openMap(scene);
  return { scene, host };
}

afterEach(() => vi.unstubAllGlobals());

/** The map paints itself over several frames before it stands, and its words come in over the next ones. */
function openMap(scene: InstanceType<typeof SeasonMapScene>) {
  scene.create();
  const inner = scene as unknown as { ready: boolean; steps: unknown[] };
  for (let i = 0; i < 500 && (!inner.ready || inner.steps.length); i++) scene.update(i * 16, 16);
}

describe('SeasonMapScene M2 optimizations', () => {
  it('only routes map building picks directly to training, never to a construction tray', () => {
    const { scene } = makeScene(2, false);
    const { build } = scene as unknown as { build: MapBuild };
    scene.onOpenRegion = vi.fn();
    const pick = vi.spyOn(build, 'pick');
    pick.mockReturnValue({ regionId: 'r1', target: 'site', position: 0 });
    expect(build.tap(-100, -100, true)).toBe(false);
    pick.mockReturnValue({ regionId: 'r1', target: 'slot', position: 1 });
    expect(build.tap(-100, -100, true)).toBe(false);
    expect(scene.onOpenRegion).not.toHaveBeenCalled();
    expect(build.ringOpen).toBe(false);
    pick.mockReturnValue({ regionId: 'r1', target: 'slot', position: 0 });
    expect(build.tap(-100, -100, true)).toBe(true);
    expect(scene.onOpenRegion).toHaveBeenCalledExactlyOnceWith('r1', { tab: 'train' });
    expect(build.ringOpen).toBe(false);
  });

  it('guards ui.setSize and reuses farDramaGfx and farDramaObjs across repeated zoomed() calls', () => {
    const { scene } = makeScene(2, true);
    const priv = scene as unknown as {
      ui: { setSize: ReturnType<typeof vi.fn> };
      farDramaGfx: { clear: ReturnType<typeof vi.fn>; setVisible: ReturnType<typeof vi.fn> };
      farDramaObjs: {
        destroy: ReturnType<typeof vi.fn>;
        setPosition: ReturnType<typeof vi.fn>;
        visible: boolean;
      }[];
      zoomed: () => void;
      zoom: number;
      x: number;
      y: number;
    };

    // Initial create() -> resize() -> zoomed(): ui.setSize not called redundantly since ui already matches scale
    expect(priv.ui.setSize).not.toHaveBeenCalled();

    // Switch to far zoom and pan across 5 frames
    priv.zoom = 0.4;
    priv.zoomed();
    const firstGfxClears = priv.farDramaGfx.clear.mock.calls.length;
    const firstBadge = priv.farDramaObjs[0];
    if (!firstBadge) throw new Error('expected farDrama badge');
    expect(priv.farDramaObjs).toHaveLength(1);
    expect(firstBadge.visible).toBe(true);

    for (let i = 1; i <= 5; i++) {
      priv.x += 12;
      priv.y += 8;
      priv.zoomed();
    }

    // Same container instance reused, never destroyed/recreated, graphics never cleared/re-stroked
    expect(priv.farDramaObjs[0]).toBe(firstBadge);
    expect(firstBadge.destroy).not.toHaveBeenCalled();
    expect(priv.farDramaGfx.clear.mock.calls.length).toBe(firstGfxClears);
    expect(priv.ui.setSize).not.toHaveBeenCalled();

    // Switching back to close hides the reused badge without destroying it
    priv.zoom = 1.2;
    priv.zoomed();
    expect(firstBadge.visible).toBe(false);
    expect(firstBadge.destroy).not.toHaveBeenCalled();
  });

  it('decouples applySpotlight from drawBuilders and only repositions targeted slot builders', () => {
    const { scene } = makeScene(2, false);
    const priv = scene as unknown as {
      drawBuilders: () => void;
      applySpotlight: (id: string | null) => void;
      slotBuilders: { regionId: string; x: number; y: number }[];
    };
    const spy = vi.spyOn(priv, 'drawBuilders');
    const sb = priv.slotBuilders[0];
    if (!sb) throw new Error('expected slotBuilder');
    const beforeX = sb.x;
    const beforeY = sb.y;

    priv.applySpotlight('r1');
    expect(spy).not.toHaveBeenCalled();
    expect(sb.y).not.toBe(beforeY);

    priv.applySpotlight(null);
    expect(spy).not.toHaveBeenCalled();
    expect(sb.x).toBe(beforeX);
    expect(sb.y).toBe(beforeY);
  });

  it('caps label resolution at <= 2 (never 4x) and settles renderOnDemand ignoring infinite tweens', () => {
    const { scene } = makeScene(2, false);
    for (const t of createdTexts) {
      expect(t.resolution).toBeLessThanOrEqual(2);
    }

    expect(scene.onDemandHeartbeatMs()).toBe(Infinity);

    // Infinite ambient tweens (dust/pennant/badge) must NOT keep isRenderBusy() stuck true
    (scene as unknown as { tweens: { getTweens: () => unknown[] } }).tweens.getTweens = () => [
      { isInfinite: true, isPlaying: () => true, pause: vi.fn(), resume: vi.fn() },
    ];
    scene.setDockHidden(true);
    expect(scene.isRenderBusy()).toBe(false);
  });

  it('draws region nameplates with the name only: no owner, no politics status', () => {
    const { scene } = makeScene(2, true);
    const priv = scene as unknown as { nameplates: { name?: boolean }[] };
    expect(priv.nameplates.filter((n) => n.name).length).toBeGreaterThan(0);
    const texts = createdTexts.map((t) => t.text);
    expect(texts.some((t) => t.includes('القاهرة'))).toBe(true);
    for (const t of texts) {
      if (t.includes('القاهرة') || t.includes('دمشق')) {
        expect(t).not.toContain('·');
        expect(t).not.toContain('إنت');
        expect(t).not.toContain('ناقض العهد');
      }
    }
  });

  it('gates star badges and level discs by zoom band, except on the picked region', () => {
    const { scene } = makeScene(2, false);
    const priv = scene as unknown as {
      details: { obj: { visible: boolean; active: boolean }; region: number }[];
      detailShown: (region: number) => boolean;
      tier: string | null;
      zoom: number;
      selected: number | null;
    };
    priv.tier = 'close';
    priv.selected = null;
    priv.zoom = 1.15;
    expect(priv.detailShown(0)).toBe(false);
    priv.zoom = 2;
    expect(priv.detailShown(0)).toBe(true);
    priv.zoom = 1.15;
    priv.selected = 1;
    expect(priv.detailShown(1)).toBe(true);
    expect(priv.detailShown(0)).toBe(false);
  });

  it('safely handles focusRegion, drawSelection, focusWarning, setTargets, and toggleFar before create()', () => {
    createdTexts.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) });
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    const host = Object.assign(new EventTarget(), {
      clientWidth: 390,
      clientHeight: 844,
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      setPointerCapture: vi.fn(),
    });
    const map = sampleMap({ betrayal: false });
    const scene = new SeasonMapScene(host as unknown as HTMLDivElement, 2, map, vi.fn());
    const priv = scene as unknown as {
      selected: number | null;
      target: { x: number; y: number; zoom: number } | null;
      targets: Set<string> | null;
      drawSelection: () => void;
    };

    // Before create(): none of these may throw
    expect(() => scene.toggleFar()).not.toThrow();
    expect(() => priv.drawSelection()).not.toThrow();
    expect(() => scene.setTargets(['r2'])).not.toThrow();
    expect(() =>
      scene.focusWarning({
        armyId: 'w1',
        regionId: 'r1',
        attackerKingdomId: 'k2',
        arrivesAt: Date.now() + 60_000,
        approxSize: 20,
        units: null,
      } as unknown as MapWarningView),
    ).not.toThrow();
    expect(() => scene.clearWarningFocus()).not.toThrow();
    expect(() => scene.focusRegion('r2')).not.toThrow();
    expect(priv.selected).toBe(1);
    expect(priv.targets?.has('r2')).toBe(true);

    // Once create() runs, pending focusRegion selection and flight target are applied
    openMap(scene);
    expect(priv.selected).toBe(1);
    expect(priv.target).not.toBeNull();
  });

  it('shows mid-zoom kingdom labels between closeZoom and nameZoomFull, and hides them at close/far extremes', () => {
    const { scene } = makeScene(2, false);
    const priv = scene as unknown as {
      midKingdomLabels: { region: number; obj: { visible: boolean; setAlpha: ReturnType<typeof vi.fn> } }[];
      zoomed: () => void;
      zoom: number;
    };
    expect(priv.midKingdomLabels.length).toBeGreaterThan(0);

    // Mid-zoom (0.92): kingdom titles visible at full alpha
    priv.zoom = 0.92;
    priv.zoomed();
    expect(priv.midKingdomLabels.some((m) => m.obj.visible)).toBe(true);

    // Close zoom (1.3): region names take over, mid-zoom kingdom titles hide
    priv.zoom = 1.3;
    priv.zoomed();
    expect(priv.midKingdomLabels.every((m) => !m.obj.visible)).toBe(true);

    // Far zoom (0.5): far chips take over, mid-zoom kingdom titles hide
    priv.zoom = 0.5;
    priv.zoomed();
    expect(priv.midKingdomLabels.every((m) => !m.obj.visible)).toBe(true);
  });

  it('keeps gentle ambient diorama alive while map is open and pauses immediately under a sheet', () => {
    const { scene } = makeScene(2, false);
    const priv = scene as unknown as {
      animate: (t: number) => void;
      ambientPaused: boolean;
      lastActivityAt: number;
    };
    priv.lastActivityAt = performance.now() - 5000;
    priv.animate(2000);
    expect(priv.ambientPaused).toBe(false);

    scene.setDockHidden(true);
    priv.animate(2200);
    expect(priv.ambientPaused).toBe(true);

    scene.setDockHidden(false);
    priv.animate(2400);
    expect(priv.ambientPaused).toBe(false);
  });

  it('spawns tap ripple and landmark micro-pop on region tap, and skips them under reduced motion', () => {
    const { scene } = makeScene(2, false);
    const priv = scene as unknown as {
      tap: (x: number, y: number) => void;
      geo: { centre: [number, number] };
      tweens: { add: ReturnType<typeof vi.fn> };
      reduced: boolean;
    };
    const [cx, cy] = priv.geo.centre;
    priv.tweens.add.mockClear();
    priv.tap(cx, cy);
    // At least the tap ripple tween is triggered
    expect(priv.tweens.add).toHaveBeenCalled();

    priv.tweens.add.mockClear();
    priv.reduced = true;
    priv.tap(cx, cy);
    expect(priv.tweens.add).not.toHaveBeenCalled();
  });
});
