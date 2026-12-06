import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RegionFormationView } from '@mamalik/shared';

const mocks = vi.hoisted(() => ({
  loadCalls: [] as unknown[],
  markDirtyCalls: 0,
  drawOnTimersCalls: 0,
  animPauseCalls: 0,
  animResumeCalls: 0,
  delayedCallbacks: [] as { delay: number; fn: () => void; removed: boolean }[],
}));

class MockContainer extends EventEmitter {
  depth = 0;
  alpha = 1;
  scale = 1;
  data = new Map<string, unknown>();
  list: unknown[] = [];
  constructor(
    public x = 0,
    public y = 0,
    children: unknown[] = [],
  ) {
    super();
    this.add(children);
  }
  add(items: unknown | unknown[]) {
    const arr = Array.isArray(items) ? items : [items];
    this.list.push(...arr);
    return this;
  }
  addAt(item: unknown, idx: number) {
    this.list.splice(idx, 0, item);
    return this;
  }
  getIndex(item: unknown) {
    return this.list.indexOf(item);
  }
  setDepth(d: number) {
    this.depth = d;
    return this;
  }
  setAlpha(a: number) {
    this.alpha = a;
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
  setSize() {
    return this;
  }
  setInteractive() {
    return this;
  }
  setData(k: string, v: unknown) {
    this.data.set(k, v);
    return this;
  }
  getData(k: string) {
    return this.data.get(k);
  }
  destroy = vi.fn(() => {
    this.list = [];
  });
}

function makeText(text: string) {
  const t: Record<string, unknown> = {
    text,
    width: text.length * 8,
    height: 18,
    active: true,
    x: 0,
    y: 0,
    visible: true,
    setOrigin: vi.fn().mockReturnThis(),
    setScale: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    setVisible: vi.fn((v: boolean) => {
      t['visible'] = v;
      return t;
    }),
    destroy: vi.fn(),
  };
  return t;
}

function makeDisplayObj() {
  const obj: Record<string, unknown> = {
    depth: 0,
    active: true,
    alpha: 1,
    setOrigin: vi.fn().mockReturnThis(),
    setScale: vi.fn().mockReturnThis(),
    setFlipX: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    setAlpha: vi.fn().mockReturnThis(),
    setDisplaySize: vi.fn().mockReturnThis(),
    setInteractive: vi.fn().mockReturnThis(),
    enableFilters: vi.fn().mockReturnThis(),
    play: vi.fn().mockReturnThis(),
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
    fillPoints: vi.fn().mockReturnThis(),
    lineBetween: vi.fn().mockReturnThis(),
    beginPath: vi.fn().mockReturnThis(),
    moveTo: vi.fn().mockReturnThis(),
    lineTo: vi.fn().mockReturnThis(),
    closePath: vi.fn().mockReturnThis(),
    fillPath: vi.fn().mockReturnThis(),
    strokePath: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    destroy: vi.fn(),
  };
  return obj;
}

vi.mock('phaser', () => {
  class Scene {
    scale = { width: 780, height: 1400 };
    cameras = {
      main: {
        setZoom: vi.fn().mockReturnThis(),
        setOrigin: vi.fn().mockReturnThis(),
        setBackgroundColor: vi.fn().mockReturnThis(),
      },
    };
    events = new EventEmitter();
    input = new EventEmitter();
    children = { list: [] as unknown[] };
    sys = { isActive: () => true };
    load = { isLoading: () => false };
    tweens = { getTweens: () => [] };
    textures = { exists: () => true };
    anims = {
      exists: () => true,
      pauseAll: vi.fn(() => {
        mocks.animPauseCalls++;
      }),
      resumeAll: vi.fn(() => {
        mocks.animResumeCalls++;
      }),
    };
    time = {
      delayedCall: vi.fn((delay: number, fn: () => void) => {
        const entry = { delay, fn, removed: false };
        mocks.delayedCallbacks.push(entry);
        return {
          remove: () => {
            entry.removed = true;
          },
        };
      }),
      addEvent: vi.fn(() => ({ remove: vi.fn() })),
    };
    scene = { restart: vi.fn() };
    game = { step: vi.fn() };
    renderer = { type: 1 };
    add = {
      existing: vi.fn((o: unknown) => {
        this.children.list.push(o);
        return o;
      }),
      container: vi.fn((x = 0, y = 0, ch: unknown[] = []) => {
        const c = new MockContainer(x, y, ch);
        this.children.list.push(c);
        return c;
      }),
      graphics: vi.fn(() => {
        const g = makeDisplayObj();
        this.children.list.push(g);
        return g;
      }),
      image: vi.fn(() => {
        const o = makeDisplayObj();
        this.children.list.push(o);
        return o;
      }),
      sprite: vi.fn(() => {
        const o = makeDisplayObj();
        this.children.list.push(o);
        return o;
      }),
      zone: vi.fn(() => makeDisplayObj()),
    };
  }
  return {
    default: {
      Scene,
      WEBGL: 2,
      Math: { Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)) },
    },
  };
});

vi.mock('../ui/gameLife.ts', () => ({
  drawOnTimers: vi.fn(() => {
    mocks.drawOnTimersCalls++;
  }),
  markDirty: vi.fn(() => {
    mocks.markDirtyCalls++;
  }),
  destroyGame: vi.fn(),
  renderOnDemand: vi.fn(),
}));

vi.mock('../ui/tsAssets.ts', () => ({
  buildingTexture: (f: string, b: string) => `ts:bld:${f}:${b}`,
  iconKey: (n: number) => `icon:${n}`,
  ICON: { close: 9 },
  loadTsAssets: vi.fn((_scene: unknown, opts: unknown) => {
    mocks.loadCalls.push(opts);
  }),
  registerTsAnimations: vi.fn(),
  unitTexture: (f: string, u: string, a: string) => `ts:unit:${f}:${u}:${a}`,
  PIXEL_ART_CONFIG: {},
}));

vi.mock('../ui/kit/index.ts', () => {
  class Patch extends MockContainer {}
  class KitButton extends MockContainer {
    active = true;
    setLabel = vi.fn().mockReturnThis();
    setEnabled = vi.fn().mockReturnThis();
  }
  return {
    COLORS: { ink: '#2b2118', inkSoft: '#54452f', cream: '#f4ead2' },
    WORLD: { grass: 0x8db34d, water: 0x47aba9, ink: 0x2b2118, paper: 0xf4ead2 },
    Patch,
    KitButton,
    kitBanner: vi.fn(() => new MockContainer()),
    kitModal: vi.fn(),
    kitText: vi.fn((_s: unknown, _x: number, _y: number, txt: string) => makeText(txt)),
    kitToast: vi.fn(),
    prepareKit: vi.fn(),
    setKitText: vi.fn((t: Record<string, unknown>, txt: string) => {
      t['text'] = txt;
    }),
    playerColor: () => 0x3f8fb0,
  };
});

vi.mock('../ui/kit/toolSeal.ts', () => ({
  toolSeal: vi.fn(() => new MockContainer()),
}));
vi.mock('../ui/sound.ts', () => ({ play: vi.fn() }));
vi.mock('../ui/catapultArt.ts', () => ({
  CATAPULT_W: 56,
  catapultIconKey: (f: string) => `cat:${f}`,
  ensureCatapultArt: vi.fn(),
}));
vi.mock('../ui/cavalryArt.ts', () => ({
  CAVALRY_W: 52,
  CAVALRY_H: 38,
  cavalryFrameKey: (f: string) => `cav:${f}`,
  cavalryIconKey: (f: string) => `cavi:${f}`,
  ensureCavalryArt: vi.fn(),
}));
vi.mock('../ui/emblemArt.ts', () => ({ emblemIconKey: () => 'emb:0' }));
vi.mock('../ui/shaders/paletteSwapFilter.ts', () => ({ registerPaletteSwapFilter: vi.fn() }));
vi.mock('../season/factionArt.ts', () => ({
  baseFaction: () => 'blue',
  colorTexture: (_s: unknown, _c: unknown, fn: (f: string) => string) => fn('blue'),
}));

afterEach(() => {
  mocks.loadCalls = [];
  mocks.markDirtyCalls = 0;
  mocks.drawOnTimersCalls = 0;
  mocks.animPauseCalls = 0;
  mocks.animResumeCalls = 0;
  mocks.delayedCallbacks = [];
  vi.unstubAllGlobals();
});

function makeView(): RegionFormationView {
  return {
    regionId: 'r1',
    regionName: 'القاهرة',
    terrain: 'forest',
    fortLevel: 1,
    barracksLevel: 1,
    garrison: { swordsman: 30, archer: 15 },
    homeGuard: 0,
    cells: [{ unit: 'swordsman', size: 12, col: 0, row: 1 }],
    fortPieces: [{ piece: 'tower', col: 1, row: 1 }],
    source: 'saved',
    templateId: null,
    templates: [],
  };
}

describe('FormationScene M4 optimizations', () => {
  it('selectively preloads idle units (no arrows), targeted terrainKeys, and tower building only', async () => {
    const { FormationScene } = await import('./FormationScene.ts');
    const scene = new FormationScene(
      {
        regionName: 'القاهرة',
        faction: 'blue',
        color: 0,
        tint: 0x3f8fb0,
        draft: () => ({ cells: [], fortPieces: [] }),
        saved: () => ({ cells: [], fortPieces: [] }),
        view: () => makeView(),
        busy: () => false,
        onChange: vi.fn(),
        onSave: vi.fn(),
        onSaveAndClose: vi.fn(),
        onTrial: vi.fn(),
        onTemplates: vi.fn(),
        onClose: vi.fn(),
        onBarracks: vi.fn(),
      },
      2,
    );
    scene.preload();
    expect(mocks.loadCalls).toEqual([
      {
        groups: ['ui', 'units', 'terrain', 'buildings'],
        factions: ['blue'],
        anims: ['idle'],
        arrows: false,
        terrainKeys: [
          'ts:tree:1',
          'ts:tree:2',
          'ts:rock:1',
          'ts:rock:2',
          'ts:rock:3',
          'ts:rock:4',
          'ts:cloud:3',
          'ts:cloud:5',
        ],
        buildings: ['tower'],
      },
    ]);
  });

  it('mounts incoming view without scene.restart(), settles idle animations, and skips renderLayer() on drag start & stepper ticks', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    const { FormationScene } = await import('./FormationScene.ts');

    let currentView: RegionFormationView | null = null;
    let currentDraft = {
      cells: [{ unit: 'swordsman' as const, size: 12, col: 0, row: 1 }],
      fortPieces: [{ piece: 'tower' as const, col: 1, row: 1 }],
    };

    const scene = new FormationScene(
      {
        regionName: 'القاهرة',
        faction: 'blue',
        color: 0,
        tint: 0x3f8fb0,
        draft: () => currentDraft,
        saved: () => currentDraft,
        view: () => currentView as RegionFormationView,
        busy: () => false,
        onChange: (d) => {
          currentDraft = d as typeof currentDraft;
        },
        onSave: vi.fn(),
        onSaveAndClose: vi.fn(),
        onTrial: vi.fn(),
        onTemplates: vi.fn(),
        onClose: vi.fn(),
        onBarracks: vi.fn(),
      },
      2,
    );

    scene.create();
    expect(mocks.drawOnTimersCalls).toBe(1);
    expect(scene.scene.restart).not.toHaveBeenCalled();

    // Server view arrives after boot -> mounts in-place without scene.restart()
    currentView = makeView();
    scene.refresh();
    expect(scene.scene.restart).not.toHaveBeenCalled();
    expect(scene.isRenderBusy()).toBe(true);

    // Firing the 800ms settle timer pauses idle animations and drops isRenderBusy() to false (0 FPS)
    const settle = mocks.delayedCallbacks.filter((c) => c.delay === 800 && !c.removed).at(-1);
    expect(settle).toBeDefined();
    settle?.fn();
    expect(mocks.animPauseCalls).toBe(1);
    expect(scene.isRenderBusy()).toBe(false);

    // Spy on renderLayer() to confirm drag start and stepper taps do incremental updates only
    const renderLayerSpy = vi.spyOn(scene as unknown as { renderLayer: () => void }, 'renderLayer');

    // Select squad 0 (this draws inspector controls including stepper seals)
    (scene as unknown as { select: (s: unknown) => void }).select({ kind: 'squad', index: 0 });
    renderLayerSpy.mockClear();
    expect(mocks.animResumeCalls).toBeGreaterThanOrEqual(1);

    // Simulate stepper seal pointerdown -> resize 12 -> 11 without renderLayer()
    const ui = (scene as unknown as { ui: MockContainer[] }).ui;
    const minusSeal = ui[0];
    expect(minusSeal).toBeDefined();
    minusSeal?.emit('pointerdown');
    expect(currentDraft.cells[0]?.size).toBe(11);
    expect(renderLayerSpy).not.toHaveBeenCalled();

    // Simulate drag start on squad 0 via onDown -> onMove past DRAG_PX without renderLayer()
    const sPriv = scene as unknown as {
      L: { boardX: number; boardY: number; cellW: number; cellH: number };
      onDown: (p: { x: number; y: number; id: number }, over: unknown[]) => void;
      onMove: (p: { x: number; y: number; id: number; isDown: boolean }) => void;
      onCancel: () => void;
    };
    const sx = (sPriv.L.boardX + sPriv.L.cellW * 0.5) * 2;
    const sy = (sPriv.L.boardY + sPriv.L.cellH * 1.5) * 2;
    sPriv.onDown({ x: sx, y: sy, id: 1 }, []);
    sPriv.onMove({ x: sx + 40, y: sy, id: 1, isDown: true });
    expect(renderLayerSpy).not.toHaveBeenCalled();

    // pointercancel cleans up cleanly
    sPriv.onCancel();
    expect((scene as unknown as { dragging: boolean }).dragging).toBe(false);
  });
});
