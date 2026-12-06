import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DUMMY_ARMIES, SAMPLE_FORMATION, simulateBattle, type SimLog } from '@mamalik/shared';

class MockContainer {
  parentContainer: unknown = null;
  depth = 0;
  cameraFilter = 0;
  scale = 1;
  alpha = 1;
  visible = true;
  constructor(
    public x = 0,
    public y = 0,
    public list: unknown[] = [],
  ) {}
  add(items: unknown | unknown[]) {
    const arr = Array.isArray(items) ? items : [items];
    for (const it of arr) {
      this.list.push(it);
      if (it && typeof it === 'object') (it as { parentContainer?: unknown }).parentContainer = this;
    }
    return this;
  }
  setDepth(d: number) {
    this.depth = d;
    return this;
  }
  setScale(s: number) {
    this.scale = s;
    return this;
  }
  setPosition(x: number, y: number) {
    this.x = x;
    this.y = y;
    return this;
  }
  setVisible(v: boolean) {
    this.visible = v;
    return this;
  }
  setAlpha(a: number) {
    this.alpha = a;
    return this;
  }
  setData() {
    return this;
  }
  getData() {
    return undefined;
  }
  destroy = vi.fn();
}

function makeDisplayObj(depth = 0) {
  const obj: Record<string, unknown> = {
    depth,
    cameraFilter: 0,
    parentContainer: null,
    x: 0,
    y: 0,
    width: 40,
    height: 20,
    visible: true,
    active: true,
    alpha: 1,
    angle: 0,
    flipX: false,
    texture: { key: '' },
    filters: { internal: { clear: vi.fn(), addGlow: vi.fn() } },
    setDepth(d: number) {
      obj['depth'] = d;
      return obj;
    },
    setOrigin: vi.fn().mockReturnThis(),
    setScale: vi.fn().mockReturnThis(),
    setPosition: vi.fn().mockReturnThis(),
    setScrollFactor: vi.fn().mockReturnThis(),
    setVisible: vi.fn((v: boolean) => {
      obj['visible'] = v;
      return obj;
    }),
    setAlpha: vi.fn((a: number) => {
      obj['alpha'] = a;
      return obj;
    }),
    setFlipX: vi.fn().mockReturnThis(),
    setBlendMode: vi.fn().mockReturnThis(),
    setTint: vi.fn().mockReturnThis(),
    setTintMode: vi.fn().mockReturnThis(),
    clearTint: vi.fn().mockReturnThis(),
    setAngle: vi.fn().mockReturnThis(),
    setInteractive: vi.fn().mockReturnThis(),
    setFillStyle: vi.fn().mockReturnThis(),
    setStrokeStyle: vi.fn().mockReturnThis(),
    setDisplaySize: vi.fn().mockReturnThis(),
    setTexture: vi.fn().mockReturnThis(),
    enableFilters: vi.fn().mockReturnThis(),
    play: vi.fn().mockReturnThis(),
    once: vi.fn().mockReturnThis(),
    clear: vi.fn().mockReturnThis(),
    fillStyle: vi.fn().mockReturnThis(),
    lineStyle: vi.fn().mockReturnThis(),
    fillRect: vi.fn().mockReturnThis(),
    strokeRect: vi.fn().mockReturnThis(),
    fillRoundedRect: vi.fn().mockReturnThis(),
    strokeRoundedRect: vi.fn().mockReturnThis(),
    fillTriangle: vi.fn().mockReturnThis(),
    strokeTriangle: vi.fn().mockReturnThis(),
    fillCircle: vi.fn().mockReturnThis(),
    strokeCircle: vi.fn().mockReturnThis(),
    fillEllipse: vi.fn().mockReturnThis(),
    strokeEllipse: vi.fn().mockReturnThis(),
    lineBetween: vi.fn().mockReturnThis(),
    beginPath: vi.fn().mockReturnThis(),
    moveTo: vi.fn().mockReturnThis(),
    lineTo: vi.fn().mockReturnThis(),
    closePath: vi.fn().mockReturnThis(),
    fillPath: vi.fn().mockReturnThis(),
    strokePath: vi.fn().mockReturnThis(),
    fillPoints: vi.fn().mockReturnThis(),
    generateTexture: vi.fn(),
    destroy: vi.fn(),
  };
  return obj;
}

class MockCamera {
  id: number;
  setZoom = vi.fn().mockReturnThis();
  setScroll = vi.fn().mockReturnThis();
  setOrigin = vi.fn().mockReturnThis();
  setViewport = vi.fn().mockReturnThis();
  setBackgroundColor = vi.fn().mockReturnThis();
  shake = vi.fn();
  constructor(id: number) {
    this.id = id;
  }
}

vi.mock('phaser', () => {
  class Scene {
    scale = { width: 780, height: 1400 };
    cameras = {
      main: new MockCamera(1),
      add: vi.fn(() => new MockCamera(2)),
    };
    events = new EventEmitter();
    children = { list: [] as unknown[] };
    time = {
      now: 0,
      timeScale: 1,
      paused: false,
      delayedCall: vi.fn(() => ({ remove: vi.fn() })),
      addEvent: vi.fn(() => ({ remove: vi.fn() })),
      removeAllEvents: vi.fn(),
    };
    tweens = {
      timeScale: 1,
      add: vi.fn(() => ({ remove: vi.fn(), stop: vi.fn(), pause: vi.fn(), resume: vi.fn() })),
      addCounter: vi.fn(() => ({ remove: vi.fn(), stop: vi.fn() })),
      chain: vi.fn(),
      killAll: vi.fn(),
      killTweensOf: vi.fn(),
      pauseAll: vi.fn(),
      resumeAll: vi.fn(),
    };
    anims = {
      globalTimeScale: 1,
      exists: vi.fn(() => false),
      resumeAll: vi.fn(),
      pauseAll: vi.fn(),
    };
    textures = { exists: vi.fn(() => false) };
    renderer = { type: 1 };
    game = { renderer: { type: 1 } };
    make = { graphics: vi.fn(() => makeDisplayObj(0)) };
    add = {
      existing: vi.fn((o: unknown) => {
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      container: vi.fn((x = 0, y = 0, ch: unknown[] = []) => {
        const c = new MockContainer(x, y, ch);
        this.children.list.push(c);
        this.events.emit('addedtoscene', c, this);
        return c;
      }),
      graphics: vi.fn(() => {
        const g = makeDisplayObj(0);
        this.children.list.push(g);
        this.events.emit('addedtoscene', g, this);
        return g;
      }),
      image: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      sprite: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      rectangle: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      ellipse: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      circle: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      tileSprite: vi.fn(() => {
        const o = makeDisplayObj(0);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
    };
  }
  return {
    default: {
      Scene,
      WEBGL: 2,
      BlendModes: { ADD: 1, MULTIPLY: 2 },
      TintModes: { FILL: 1, MULTIPLY: 2 },
      Scenes: {
        Events: {
          ADDED_TO_SCENE: 'addedtoscene',
          REMOVED_FROM_SCENE: 'removedfromscene',
          PRE_RENDER: 'prerender',
          UPDATE: 'update',
        },
      },
      Math: {
        Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)),
        Vector2: class {
          constructor(
            public x = 0,
            public y = 0,
          ) {}
        },
        DegToRad: (d: number) => (d * Math.PI) / 180,
      },
    },
  };
});

vi.mock('../ui/kit/index.ts', () => {
  class Patch extends MockContainer {}
  class KitButton extends MockContainer {}
  return {
    COLORS: {
      ink: '#2b2118',
      inkSoft: '#54452f',
      cream: '#f4ead2',
      gold: '#f2c14e',
      bad: '#b8453b',
      shade: 0x1b1410,
    },
    WORLD: {
      grass: 0x8db34d,
      water: 0x47aba9,
      foam: 0xeaf7ff,
      ink: 0x2b2118,
      paper: 0xf4ead2,
      cliff: 0x5c4b37,
    },
    Patch,
    KitButton,
    kitBanner: vi.fn(
      (s: { add: { container: (x: number, y: number) => MockContainer } }, x: number, y: number) =>
        s.add.container(x, y),
    ),
    kitPanel: vi.fn(
      (s: { add: { container: (x: number, y: number) => MockContainer } }, x: number, y: number) =>
        s.add.container(x, y),
    ),
    kitRow: vi.fn(
      (s: { add: { container: (x: number, y: number) => MockContainer } }, o: { x: number; y: number }) =>
        s.add.container(o.x, o.y),
    ),
    kitText: vi.fn((s: { add: { image: () => unknown } }) => s.add.image()),
    kitToast: vi.fn((s: { add: { container: (x: number, y: number) => MockContainer } }) =>
      s.add.container(0, 0).setDepth(10_000),
    ),
    prepareKit: vi.fn(),
    setKitText: vi.fn(),
    playerColor: () => 0x3f8fb0,
  };
});

vi.mock('../ui/kit/toolSeal.ts', () => ({
  toolSeal: vi.fn(
    (s: { add: { container: (x: number, y: number) => MockContainer } }, x: number, y: number) =>
      s.add.container(x, y),
  ),
}));

vi.mock('../ui/sound.ts', () => ({ play: vi.fn(), setBattleMusic: vi.fn() }));
vi.mock('../ui/shaders/paletteSwapFilter.ts', () => ({ registerPaletteSwapFilter: vi.fn() }));
vi.mock('../ui/shaders/waveShaders.ts', () => ({
  registerWaveFilters: vi.fn(),
  WaterRippleController: vi.fn(),
  WindSwayController: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ArenaPlayer & ArenaScene M4 optimizations', () => {
  it('caps arenaDpr at 2 on 3x/4x devices', async () => {
    const { arenaDpr } = await import('./ArenaPlayer.tsx');
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    expect(arenaDpr()).toBe(1);
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    expect(arenaDpr()).toBe(2);
    vi.stubGlobal('window', { devicePixelRatio: 3 });
    expect(arenaDpr()).toBe(2);
    vi.stubGlobal('window', { devicePixelRatio: 4 });
    expect(arenaDpr()).toBe(2);
  });

  it('builds selective arenaPreloadPlan for participating units, 1 tileset, needed fx and defender-only buildings', async () => {
    const { arenaPreloadPlan } = await import('./ArenaScene.ts');
    const plainLog = simulateBattle(
      SAMPLE_FORMATION,
      DUMMY_ARMIES.balanced.side,
      { terrain: 'plain' },
      1,
    ).log;
    const plainPlan = arenaPreloadPlan(plainLog, { attacker: 0, defender: null }, 'plains');
    expect(plainPlan.main.factions).toEqual(['blue', 'black']);
    expect(plainPlan.main.tilesets).toEqual([1]);
    expect(plainPlan.main.arrows).toBe(true);
    expect(plainPlan.main.fx).toEqual(['dust1', 'dust2']);
    expect(plainPlan.main.terrainKeys).not.toContain('ts:foam');
    expect(plainPlan.defenderBuildings).toEqual({
      groups: ['buildings'],
      factions: ['black'],
      buildings: ['house1'],
    });

    const siegeLog: SimLog = {
      ...plainLog,
      terrain: 'river',
      features: [{ kind: 'water', x: 3, y: 0 }],
      squads: [
        { id: 0, side: 'attacker', unit: 'catapult', size: 5, x: 0, y: 1 },
        { id: 1, side: 'defender', unit: 'swordsman', size: 10, x: 4, y: 1 },
      ],
      pieces: [
        { id: 0, kind: 'wall', x: 4, y: 1, hp: 50 },
        { id: 1, kind: 'tower', x: 5, y: 1, hp: 90 },
      ],
    };
    const siegePlan = arenaPreloadPlan(siegeLog, { attacker: 1, defender: 2 }, 'river');
    expect(siegePlan.main.factions).toEqual(['red', 'yellow']);
    expect(siegePlan.main.units).toEqual(['pawn', 'warrior']);
    expect(siegePlan.main.arrows).toBe(false);
    expect(siegePlan.main.tilesets).toEqual([2]);
    expect(siegePlan.main.terrainKeys).toContain('ts:foam');
    expect(siegePlan.main.fx).toEqual(['dust1', 'dust2', 'explosion2', 'splash', 'fire1', 'fire2']);
    expect(siegePlan.defenderBuildings).toEqual({
      groups: ['buildings'],
      factions: ['yellow'],
      buildings: ['castle', 'tower'],
    });

    const emptyLog: SimLog = { ...plainLog, squads: [], pieces: [], features: [] };
    const emptyPlan = arenaPreloadPlan(emptyLog, { attacker: 0, defender: 1 }, 'plains');
    expect(emptyPlan.main.groups).not.toContain('units');
  });

  it('tracks camera assignment via ADDED_TO_SCENE and PRE_RENDER delta flush without per-frame children.list scans', async () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true }),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const { ArenaScene } = await import('./ArenaScene.ts');
    const log = simulateBattle(SAMPLE_FORMATION, DUMMY_ARMIES.balanced.side, { terrain: 'plain' }, 1).log;

    for (const hybrid of [false, true]) {
      const scene = new ArenaScene(
        {
          log,
          hybrid,
          title: 'معركة',
          place: 'السهل',
          attacker: { name: 'كريم', color: 0 },
          defender: { name: 'سارة', color: 1 },
          kind: 'march',
          effect: {},
          viewer: 'attacker',
          publicPage: false,
          onClose: vi.fn(),
          onShare: vi.fn(),
        },
        2,
      );
      scene.create();

      // Spy on children.list after create() to verify steady-state PRE_RENDER never scans children.list
      let listReads = 0;
      const rawList = scene.children.list;
      Object.defineProperty(scene.children, 'list', {
        configurable: true,
        get() {
          listReads++;
          return rawList;
        },
      });

      scene.events.emit('prerender'); // flushes initial pending batch
      listReads = 0;
      scene.events.emit('prerender');
      scene.events.emit('prerender');
      expect(listReads).toBe(0);

      // Dynamic objects added after create (kitToast at depth 10_000 vs world FX at depth 4000)
      const toast = scene.add.container(0, 0).setDepth(10_000) as unknown as MockContainer;
      const fx = scene.add.graphics() as unknown as {
        depth: number;
        cameraFilter: number;
        setDepth: (d: number) => void;
      };
      fx.setDepth(4000);
      listReads = 0;
      scene.events.emit('prerender');
      expect(listReads).toBe(0);
      // cameraFilter = main.id (1) for UI (depth >= 7998), overlayCam.id (2) for world (depth < 7998)
      expect(toast.cameraFilter).toBe(1);
      expect(fx.cameraFilter).toBe(2);

      // Clean shutdown unhooks listeners
      scene.events.emit('shutdown');
      expect(scene.events.listenerCount('addedtoscene')).toBe(0);
      expect(scene.events.listenerCount('removedfromscene')).toBe(0);
      expect(scene.events.listenerCount('prerender')).toBe(0);
    }
  });
});
