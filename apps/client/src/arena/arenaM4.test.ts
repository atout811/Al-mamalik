import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  simulateBattle,
  simulateBattleV4,
  type SimLog,
} from '@mamalik/shared';

type CleanupFn = () => void;

const reactHookState = vi.hoisted(() => ({
  idx: 0,
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  memos: [] as { deps: unknown[]; val: unknown }[],
  effects: [] as { deps?: unknown[]; fn: () => CleanupFn | undefined; cleanup?: CleanupFn | undefined }[],
  pendingEffects: [] as number[],
  rerender: () => undefined as unknown,
}));

function sameDeps(a?: unknown[], b?: unknown[]): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((v, i) => Object.is(v, b[i]));
}

vi.mock('react', () => ({
  useState: (init: unknown) => {
    const i = reactHookState.idx++;
    if (!(i in reactHookState.states)) {
      reactHookState.states[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    }
    const set = (next: unknown) => {
      const prev = reactHookState.states[i];
      const val = typeof next === 'function' ? (next as (p: unknown) => unknown)(prev) : next;
      if (!Object.is(prev, val)) {
        reactHookState.states[i] = val;
        reactHookState.rerender();
      }
    };
    return [reactHookState.states[i], set];
  },
  useRef: (init: unknown) => {
    const i = reactHookState.idx++;
    if (!(i in reactHookState.refs)) reactHookState.refs[i] = { current: init };
    return reactHookState.refs[i];
  },
  useMemo: (fn: () => unknown, deps: unknown[]) => {
    const i = reactHookState.idx++;
    const prev = reactHookState.memos[i];
    if (!prev || !sameDeps(prev.deps, deps)) {
      reactHookState.memos[i] = { deps, val: fn() };
    }
    return reactHookState.memos[i]?.val;
  },
  useCallback: (fn: unknown, deps: unknown[]) => {
    const i = reactHookState.idx++;
    const prev = reactHookState.memos[i];
    if (!prev || !sameDeps(prev.deps, deps)) {
      reactHookState.memos[i] = { deps, val: fn };
    }
    return reactHookState.memos[i]?.val;
  },
  useEffect: (fn: () => CleanupFn | undefined, deps?: unknown[]) => {
    const i = reactHookState.idx++;
    const prev = reactHookState.effects[i];
    if (!prev || !sameDeps(prev.deps, deps)) {
      reactHookState.effects[i] = { ...(deps ? { deps } : {}), fn, cleanup: prev?.cleanup };
      reactHookState.pendingEffects.push(i);
    }
  },
}));

const trainingMocks = vi.hoisted(() => ({
  roomBattles: vi.fn(),
  training: vi.fn(),
  compareTraining: vi.fn(),
  replay: vi.fn(),
  lastPanelModel: null as unknown,
  lastArenaProps: null as unknown,
}));

vi.mock('../api.ts', () => ({
  api: {
    roomBattles: trainingMocks.roomBattles,
    training: trainingMocks.training,
    compareTraining: trainingMocks.compareTraining,
    replay: trainingMocks.replay,
    shareBattle: vi.fn(async () => ({ token: 'tok' })),
  },
  shareUrl: (t: string) => `http://localhost/s/${t}`,
}));

vi.mock('react-dom', () => ({
  createPortal: (el: unknown) => el,
}));

vi.mock('../ui/panel/PanelCanvas.tsx', () => ({
  PanelCanvas: (props: { model: unknown }) => {
    trainingMocks.lastPanelModel = props.model;
    return { type: 'PanelCanvas', props };
  },
}));

class MockContainer {
  parentContainer: unknown = null;
  depth = 0;
  cameraFilter = 0;
  scale = 1;
  alpha = 1;
  visible = true;
  scene: { children: { list: unknown[] }; events: EventEmitter } | null = null;
  constructor(
    public x = 0,
    public y = 0,
    public list: unknown[] = [],
    scene?: { children: { list: unknown[] }; events: EventEmitter },
  ) {
    if (scene) this.scene = scene;
    if (list.length) this.add(list);
  }
  add(items: unknown | unknown[]) {
    const arr = Array.isArray(items) ? items : [items];
    for (const it of arr) {
      if (!this.list.includes(it)) this.list.push(it);
      if (it && typeof it === 'object') {
        const obj = it as {
          parentContainer?: unknown;
          scene?: { children: { list: unknown[] }; events: EventEmitter };
        };
        // Simulate real Phaser Container.add: set parentContainer, remove from DisplayList (REMOVED_FROM_SCENE), re-emit ADDED_TO_SCENE
        obj.parentContainer = this;
        const sc = obj.scene ?? this.scene;
        if (sc) {
          const idx = sc.children.list.indexOf(obj);
          if (idx >= 0) sc.children.list.splice(idx, 1);
          sc.events.emit('removedfromscene', obj, sc);
          sc.events.emit('addedtoscene', obj, sc);
        }
      }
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

function makeDisplayObj(depth = 0, scene?: { children: { list: unknown[] }; events: EventEmitter }) {
  const obj: Record<string, unknown> = {
    depth,
    cameraFilter: 0,
    parentContainer: null,
    scene,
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
    stop: vi.fn().mockReturnThis(),
    setRotation: vi.fn().mockReturnThis(),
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

vi.mock('../gallery/unitArt.ts', () => ({
  unitArt: (_scene: unknown, role: string, color: number, action: string) => [role, color, action].join(':'),
  unitScale: () => 1,
}));
vi.mock('phaser', () => {
  class Scene {
    scale = { width: 780, height: 1400 };
    cameras = {
      main: new MockCamera(1),
      add: vi.fn(() => new MockCamera(2)),
    };
    events = new EventEmitter();
    sys = { isActive: () => true };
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
    make = { graphics: vi.fn(() => makeDisplayObj(0, this)) };
    add = {
      existing: vi.fn((o: unknown) => {
        if (o && typeof o === 'object') (o as { scene?: unknown }).scene = this;
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      container: vi.fn((x = 0, y = 0, ch: unknown[] = []) => {
        const c = new MockContainer(x, y, [], this);
        this.children.list.push(c);
        this.events.emit('addedtoscene', c, this);
        if (ch.length) c.add(ch);
        return c;
      }),
      graphics: vi.fn(() => {
        const g = makeDisplayObj(0, this);
        this.children.list.push(g);
        this.events.emit('addedtoscene', g, this);
        return g;
      }),
      image: vi.fn(() => {
        const o = makeDisplayObj(0, this);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      sprite: vi.fn(() => {
        const o = makeDisplayObj(0, this);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      rectangle: vi.fn(() => {
        const o = makeDisplayObj(0, this);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      ellipse: vi.fn(() => {
        const o = makeDisplayObj(0, this);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      circle: vi.fn(() => {
        const o = makeDisplayObj(0, this);
        this.children.list.push(o);
        this.events.emit('addedtoscene', o, this);
        return o;
      }),
      tileSprite: vi.fn(() => {
        const o = makeDisplayObj(0, this);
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
  type SceneLike = {
    children: { list: unknown[] };
    events: EventEmitter;
    add: {
      container: (x: number, y: number, ch?: unknown[]) => MockContainer;
      image: () => unknown;
      graphics: () => unknown;
    };
  };
  class Patch extends MockContainer {
    constructor(s: SceneLike, _kind?: string, x = 0, y = 0) {
      super(x, y, [], s);
      // Real Patch creates 9 child images on scene.add.image() then calls this.add(...)
      this.add([s.add.image(), s.add.image()]);
    }
  }
  class KitButton extends MockContainer {
    constructor(s: SceneLike, o: { x: number; y: number } = { x: 0, y: 0 }) {
      super(o.x, o.y, [], s);
      // Real KitButton creates a Patch + kitText on scene before container.add(...)
      const bg = new Patch(s, 'btn', 0, 0);
      const lbl = s.add.image();
      this.add([bg, lbl]);
    }
  }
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
    kitBanner: vi.fn((s: SceneLike, x: number, y: number) => {
      const c = s.add.container(x, y);
      const img = s.add.image();
      const txt = s.add.image();
      c.add([img, txt]);
      return c;
    }),
    kitPanel: vi.fn((s: SceneLike, x: number, y: number) => {
      const c = s.add.container(x, y);
      c.add(new Patch(s, 'paper', 0, 0));
      return c;
    }),
    kitRow: vi.fn((s: SceneLike, o: { x: number; y: number }) => {
      const c = s.add.container(o.x, o.y);
      c.add([s.add.graphics(), s.add.image()]);
      return c;
    }),
    kitText: vi.fn((s: SceneLike) => s.add.image()),
    kitToast: vi.fn((s: SceneLike) => {
      const c = s.add.container(0, 0).setDepth(10_000);
      c.add([s.add.graphics(), s.add.image()]);
      return c;
    }),
    prepareKit: vi.fn(),
    setKitText: vi.fn(),
    playerColor: () => 0x3f8fb0,
  };
});

vi.mock('../ui/kit/toolSeal.ts', () => ({
  toolSeal: vi.fn(
    (
      s: {
        add: {
          container: (x: number, y: number) => MockContainer;
          image: () => unknown;
          graphics: () => unknown;
        };
      },
      x: number,
      y: number,
    ) => {
      const c = s.add.container(x, y);
      c.add([s.add.graphics(), s.add.image()]);
      return c;
    },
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
  reactHookState.idx = 0;
  reactHookState.states = [];
  reactHookState.refs = [];
  reactHookState.memos = [];
  reactHookState.effects = [];
  reactHookState.pendingEffects = [];
  trainingMocks.roomBattles.mockReset();
  trainingMocks.training.mockReset();
  trainingMocks.compareTraining.mockReset();
  trainingMocks.replay.mockReset();
  trainingMocks.lastPanelModel = null;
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
      scene.toast('اختبار', 'good');
      const toastContainer = rawList.at(-1) as unknown as MockContainer;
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
      expect(toastContainer.cameraFilter).toBe(1);
      expect(fx.cameraFilter).toBe(2);

      // Verify container-wrapped Patch / KitButton / kitBanner / toolSeal / kitToast children retain cameraFilter === 0
      const assertZeroChildren = (c: MockContainer) => {
        for (const ch of c.list) {
          const item = ch as { cameraFilter?: number; list?: unknown[] };
          expect(item.cameraFilter).toBe(0);
          if (item instanceof MockContainer) assertZeroChildren(item);
        }
      };
      const footerLayer = (scene as unknown as { footerLayer?: MockContainer }).footerLayer;
      expect(footerLayer).toBeDefined();
      expect(footerLayer?.cameraFilter).toBe(1);
      if (footerLayer) assertZeroChildren(footerLayer);
      assertZeroChildren(toastContainer);
      // Verify header Patch & title banner children also have cameraFilter === 0
      const topUiContainers = (rawList as unknown[]).filter(
        (o): o is MockContainer => o instanceof MockContainer && o.cameraFilter === 1,
      );
      expect(topUiContainers.length).toBeGreaterThanOrEqual(3); // Patch, kitBanner, footerLayer, toast
      for (const c of topUiContainers) assertZeroChildren(c);

      // Clean shutdown unhooks listeners
      scene.events.emit('shutdown');
      expect(scene.events.listenerCount('addedtoscene')).toBe(0);
      expect(scene.events.listenerCount('removedfromscene')).toBe(0);
      expect(scene.events.listenerCount('prerender')).toBe(0);
    }
  });

  it('plays SimV4Log continuously in update(), cycles 1x/2x/4x speed, seeks cleanly, and finishes at durationMs', async () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true }),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const { ArenaScene } = await import('./ArenaScene.ts');
    const v4 = simulateBattleV4(
      SAMPLE_FORMATION,
      DUMMY_ARMIES.fenced.side,
      { terrain: 'river', fortLevel: DUMMY_ARMIES.fenced.fortLevel, fordKey: 'r1' },
      'scene-v4',
    ).log;
    expect(v4.durationMs).toBeGreaterThan(1000);

    const scene = new ArenaScene(
      {
        log: v4,
        title: 'معركة النهر',
        place: 'النهر',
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

    const state = scene as unknown as {
      isV4: boolean;
      v4TimeMs: number;
      speed: number;
      finished: boolean;
      actors: Map<number, { x: number; y: number; men: number; gone: boolean }>;
      toggleSpeed: () => void;
    };
    expect(state.isV4).toBe(true);
    expect(state.v4TimeMs).toBe(0);

    // Advance 250ms at 1x
    scene.update(100, 100);
    scene.update(200, 100);
    scene.update(250, 50);
    expect(state.v4TimeMs).toBe(250);

    // Speed toggle cycles 1 -> 2 -> 4 -> 1 for V4
    state.toggleSpeed();
    expect(state.speed).toBe(2);
    scene.update(350, 100);
    expect(state.v4TimeMs).toBe(450);

    state.toggleSpeed();
    expect(state.speed).toBe(4);
    scene.update(450, 100);
    expect(state.v4TimeMs).toBe(850);

    state.toggleSpeed();
    expect(state.speed).toBe(1);

    // Seek to mid-battle and verify scrubbing backwards/forwards works cleanly
    const mid = Math.round(v4.durationMs * 0.5);
    scene.seekV4(mid);
    expect(state.v4TimeMs).toBe(mid);
    expect(state.finished).toBe(false);

    // Advance past durationMs in 100ms ticks -> finishes cleanly
    for (let i = 0; i < Math.ceil(v4.durationMs / 100) + 5 && !state.finished; i++) {
      scene.update(1000 + i * 100, 100);
    }
    expect(state.finished).toBe(true);
    expect(state.v4TimeMs).toBe(v4.durationMs);

    // Seeking backwards from finished state re-opens playback cleanly
    scene.seekV4(100);
    expect(state.finished).toBe(false);
    expect(state.v4TimeMs).toBe(100);

    scene.events.emit('shutdown');
  });
});

describe('TrainingArena pastCache invalidation & roomId sync', () => {
  const flushEffects = () => {
    const run = [...reactHookState.pendingEffects];
    reactHookState.pendingEffects = [];
    for (const i of run) {
      const e = reactHookState.effects[i];
      if (!e) continue;
      if (typeof e.cleanup === 'function') e.cleanup();
      e.cleanup = e.fn();
    }
  };

  function mountComponent<P>(Comp: (p: P) => unknown, initialProps: P) {
    let curProps = initialProps;
    const render = () => {
      reactHookState.idx = 0;
      const out = Comp(curProps) as { type?: { name?: string }; props?: unknown } | null;
      if (out && typeof out.type === 'function' && out.type.name === 'PanelCanvas') {
        (out.type as (props: unknown) => unknown)(out.props);
      }
      flushEffects();
      return out;
    };
    reactHookState.rerender = () => {
      render();
    };
    render();
    return {
      rerender(nextProps: P) {
        curProps = nextProps;
        return render();
      },
      unmount() {
        for (const e of reactHookState.effects) {
          if (typeof e?.cleanup === 'function') e.cleanup();
        }
        reactHookState.idx = 0;
        reactHookState.states = [];
        reactHookState.refs = [];
        reactHookState.memos = [];
        reactHookState.effects = [];
        reactHookState.pendingEffects = [];
      },
    };
  }

  it('invalidates pastCache and refreshes immediately when training or compareTraining resolves', async () => {
    const { TrainingArena } = await import('./TrainingArena.tsx');
    const battleLog = simulateBattle(
      SAMPLE_FORMATION,
      DUMMY_ARMIES.balanced.side,
      { terrain: 'plain' },
      1,
    ).log;
    const mkBattle = (id: string) => ({
      id,
      kind: 'training' as const,
      winner: 'attacker' as const,
      effect: { dummy: 'balanced' as const },
      log: battleLog,
      regionName: null,
      attacker: { name: 'كريم', color: 0 },
      defender: { name: 'وهمي', color: null },
      foughtAt: 1000,
    });

    trainingMocks.roomBattles
      .mockResolvedValueOnce({ battles: [] })
      .mockResolvedValueOnce({
        battles: [
          {
            id: 'b-new',
            kind: 'training',
            regionName: null,
            role: 'attacker',
            opponentName: null,
            won: true,
            foughtAt: 2000,
          },
        ],
      })
      .mockResolvedValueOnce({
        battles: [
          {
            id: 'b-cmp',
            kind: 'training',
            regionName: null,
            role: 'attacker',
            opponentName: null,
            won: false,
            foughtAt: 3000,
          },
          {
            id: 'b-new',
            kind: 'training',
            regionName: null,
            role: 'attacker',
            opponentName: null,
            won: true,
            foughtAt: 2000,
          },
        ],
      })
      .mockResolvedValue({
        battles: [
          {
            id: 'b-cmp',
            kind: 'training',
            regionName: null,
            role: 'attacker',
            opponentName: null,
            won: false,
            foughtAt: 3000,
          },
          {
            id: 'b-new',
            kind: 'training',
            regionName: null,
            role: 'attacker',
            opponentName: null,
            won: true,
            foughtAt: 2000,
          },
        ],
      });
    trainingMocks.training.mockResolvedValueOnce({ battle: mkBattle('b-new') });
    trainingMocks.compareTraining.mockResolvedValueOnce({
      original: mkBattle('b-orig'),
      revised: mkBattle('b-rev'),
    });

    const host = mountComponent(TrainingArena, {
      roomId: 'room-a',
      onClose: vi.fn(),
      squads: [{ unit: 'swordsman' as const, size: 10, col: 0, row: 1 }],
      originalSquads: [{ unit: 'swordsman' as const, size: 10, col: 0, row: 0 }],
    });

    // Wait for initial loadPast() -> []
    await Promise.resolve();
    await Promise.resolve();
    const firstModel = trainingMocks.lastPanelModel as {
      blocks: { k: string; liveKey?: string; onTap?: () => void }[];
    };
    const dummyRow = firstModel.blocks.find((b) => b.liveKey === 'dummy:balanced');
    expect(dummyRow?.onTap).toBeDefined();

    // Run training: as soon as api.training resolves, pastCache is invalidated and loadPast() refreshes
    dummyRow?.onTap?.();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(trainingMocks.training).toHaveBeenCalledTimes(1);
    expect(trainingMocks.roomBattles).toHaveBeenCalledTimes(2);

    // Unmount and remount on the same roomId -> immediately sees refreshed past battle on frame 1 (never stale [])
    host.unmount();
    const host2 = mountComponent(TrainingArena, {
      roomId: 'room-a',
      onClose: vi.fn(),
      squads: [{ unit: 'swordsman' as const, size: 10, col: 0, row: 1 }],
      originalSquads: [{ unit: 'swordsman' as const, size: 10, col: 0, row: 0 }],
    });
    const remountModel = trainingMocks.lastPanelModel as {
      blocks: { k: string; liveKey?: string; items?: { onTap?: () => void }[] }[];
    };
    expect(remountModel.blocks.some((b) => b.liveKey === 'past:0')).toBe(true);

    // Toggle compare mode and run compareTraining -> also invalidates pastCache and calls loadPast()
    const compareBlock = remountModel.blocks.find((b) => b.liveKey === 'compare');
    compareBlock?.items?.[1]?.onTap?.();
    const afterToggle = trainingMocks.lastPanelModel as {
      blocks: { liveKey?: string; onTap?: () => void }[];
    };
    afterToggle.blocks.find((b) => b.liveKey === 'dummy:balanced')?.onTap?.();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(trainingMocks.compareTraining).toHaveBeenCalledTimes(1);
    expect(trainingMocks.roomBattles).toHaveBeenCalledTimes(4);
    host2.unmount();
  });

  it('syncs past from pastCache when roomId prop changes while mounted', async () => {
    const { TrainingArena } = await import('./TrainingArena.tsx');

    trainingMocks.roomBattles.mockImplementation(async (rid: string) => ({
      battles:
        rid === 'room-x'
          ? [
              {
                id: 'bx',
                kind: 'training',
                regionName: null,
                role: 'attacker',
                opponentName: null,
                won: true,
                foughtAt: 1000,
              },
            ]
          : [],
    }));

    const host = mountComponent(TrainingArena, { roomId: 'room-x', onClose: vi.fn() });
    await Promise.resolve();
    await Promise.resolve();
    let model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.some((b) => b.liveKey === 'past:0')).toBe(true);

    // Switch roomId to 'room-y' while mounted -> clears stale room-x past immediately, then loads room-y
    host.rerender({ roomId: 'room-y', onClose: vi.fn() });
    model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.some((b) => b.liveKey === 'past:0')).toBe(false);
    expect(model.blocks.find((b) => b.liveKey === 'past-status')?.text).toBe('بنجيب آخر تدريباتك…');

    await Promise.resolve();
    await Promise.resolve();
    model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.find((b) => b.liveKey === 'past-status')?.text).toBe(
      'لسه ماتدربتش. اختار خصم من فوق.',
    );

    // Switching back to 'room-x' immediately shows room-x's cached past without waiting for network
    host.rerender({ roomId: 'room-x', onClose: vi.fn() });
    model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.some((b) => b.liveKey === 'past:0')).toBe(true);
    host.unmount();
  });

  it('ignores stale out-of-order roomBattles responses after roomId changes', async () => {
    const { TrainingArena } = await import('./TrainingArena.tsx');

    let resolveSlowRoom!: (val: { battles: unknown[] }) => void;
    let resolveFastRoom!: (val: { battles: unknown[] }) => void;
    trainingMocks.roomBattles.mockImplementation((rid: string) => {
      if (rid === 'room-slow') {
        return new Promise((r) => {
          resolveSlowRoom = r;
        });
      }
      return new Promise((r) => {
        resolveFastRoom = r;
      });
    });

    const host = mountComponent(TrainingArena, { roomId: 'room-slow', onClose: vi.fn() });
    host.rerender({ roomId: 'room-fast', onClose: vi.fn() });

    resolveFastRoom({ battles: [] });
    await Promise.resolve();
    await Promise.resolve();

    let model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.some((b) => b.liveKey === 'past:0')).toBe(false);
    expect(model.blocks.find((b) => b.liveKey === 'past-status')?.text).toBe(
      'لسه ماتدربتش. اختار خصم من فوق.',
    );

    // Now the stale 'room-slow' request resolves with a battle -> MUST NOT overwrite 'room-fast' UI!
    resolveSlowRoom({
      battles: [
        {
          id: 'b-stale',
          kind: 'training',
          regionName: null,
          role: 'attacker',
          opponentName: null,
          won: true,
          foughtAt: 1000,
        },
      ],
    });
    await Promise.resolve();
    await Promise.resolve();

    model = trainingMocks.lastPanelModel as { blocks: { liveKey?: string; text?: string }[] };
    expect(model.blocks.some((b) => b.liveKey === 'past:0')).toBe(false);
    expect(model.blocks.find((b) => b.liveKey === 'past-status')?.text).toBe(
      'لسه ماتدربتش. اختار خصم من فوق.',
    );
    host.unmount();
  });
});
