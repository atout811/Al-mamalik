import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KingdomEconomyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';
import type * as KitTextMod from '../ui/kit/text.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type * as DiwanMod from './diwanCard.ts';
import type * as InboxMod from './inboxCard.ts';

const m3Mocks = vi.hoisted(() => ({
  recycleSpy: vi.fn(),
}));

class MockContainer extends EventEmitter {
  type = 'Container';
  list: unknown[] = [];
  width = 0;
  height = 0;
  alpha = 1;
  scaleX = 1;
  scaleY = 1;
  visible = true;
  input: { enabled: boolean } | null = { enabled: true };
  onChildDestroyed = vi.fn();
  constructor(
    public x: number,
    public y: number,
    children: unknown[] = [],
  ) {
    super();
    this.add(children);
  }
  add(items: unknown | unknown[]) {
    const arr = Array.isArray(items) ? items : [items];
    for (const it of arr) {
      this.list.push(it);
      if (it && typeof it === 'object') (it as { parentContainer?: unknown }).parentContainer = this;
    }
    return this;
  }
  addAt(item: unknown, index: number) {
    this.list.splice(index, 0, item);
    if (item && typeof item === 'object') (item as { parentContainer?: unknown }).parentContainer = this;
    return this;
  }
  getIndex(item: unknown) {
    return this.list.indexOf(item);
  }
  remove(item: unknown) {
    this.list = this.list.filter((c) => c !== item);
    return this;
  }
  removeAll(destroy = false) {
    if (destroy) {
      for (const c of [...this.list]) {
        if (
          c &&
          typeof c === 'object' &&
          'destroy' in c &&
          typeof (c as { destroy: () => void }).destroy === 'function'
        ) {
          (c as { destroy: () => void }).destroy();
        }
      }
    }
    this.list = [];
    return this;
  }
  setPosition(x: number, y: number) {
    this.x = x;
    this.y = y;
    return this;
  }
  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    return this;
  }
  setAlpha(a: number) {
    this.alpha = a;
    return this;
  }
  setScale(sx: number, sy?: number) {
    this.scaleX = sx;
    this.scaleY = sy ?? sx;
    return this;
  }
  setY(y: number) {
    this.y = y;
    return this;
  }
  setVisible(v: boolean) {
    this.visible = v;
    return this;
  }
  setInteractive() {
    this.input ??= { enabled: true };
    return this;
  }
  getWorldTransformMatrix() {
    return {
      tx: this.x,
      ty: this.y,
      applyInverse: (px: number, py: number) => ({ x: px - this.x, y: py - this.y }),
    };
  }
  destroy = vi.fn(() => {
    this.removeAll(true);
    this.emit('destroy');
  });
}

class MockGraphics extends EventEmitter {
  clear = vi.fn().mockReturnThis();
  fillStyle = vi.fn().mockReturnThis();
  fillRoundedRect = vi.fn().mockReturnThis();
  fillRect = vi.fn().mockReturnThis();
  fillCircle = vi.fn().mockReturnThis();
  fillTriangle = vi.fn().mockReturnThis();
  lineStyle = vi.fn().mockReturnThis();
  strokeRoundedRect = vi.fn().mockReturnThis();
  strokeCircle = vi.fn().mockReturnThis();
  lineBetween = vi.fn().mockReturnThis();
  moveTo = vi.fn().mockReturnThis();
  lineTo = vi.fn().mockReturnThis();
  closePath = vi.fn().mockReturnThis();
  fillPath = vi.fn().mockReturnThis();
  strokePath = vi.fn().mockReturnThis();
  setPosition = vi.fn().mockReturnThis();
  setScale = vi.fn().mockReturnThis();
  setAlpha = vi.fn().mockReturnThis();
  destroy = vi.fn(() => {
    this.emit('destroy');
  });
}

class MockRect extends EventEmitter {
  fillColor = 0;
  alpha = 1;
  visible = true;
  constructor(
    public x: number,
    public y: number,
    public width: number,
    public height: number,
    fillColor = 0,
  ) {
    super();
    this.fillColor = fillColor;
  }
  setOrigin = vi.fn().mockReturnThis();
  setY = vi.fn().mockReturnThis();
  setAlpha = vi.fn((a: number) => {
    this.alpha = a;
    return this;
  });
  setRounded = vi.fn().mockReturnThis();
  setStrokeStyle = vi.fn().mockReturnThis();
  setFillStyle = vi.fn((c: number) => {
    this.fillColor = c;
    return this;
  });
  setVisible = vi.fn((v: boolean) => {
    this.visible = v;
    return this;
  });
  setInteractive = vi.fn().mockReturnThis();
  destroy = vi.fn(() => {
    this.emit('destroy');
  });
}

class MockZone extends EventEmitter {
  constructor(
    public x: number,
    public y: number,
    public width: number,
    public height: number,
  ) {
    super();
  }
  setOrigin = vi.fn().mockReturnThis();
  setInteractive = vi.fn().mockReturnThis();
  destroy = vi.fn(() => {
    this.emit('destroy');
  });
}

class MockImage extends EventEmitter {
  width = 64;
  height = 64;
  x = 0;
  y = 0;
  setOrigin = vi.fn().mockReturnThis();
  setScale = vi.fn().mockReturnThis();
  setCrop = vi.fn().mockReturnThis();
  setDisplaySize = vi.fn().mockReturnThis();
  setX = vi.fn((x: number) => {
    this.x = x;
    return this;
  });
  destroy = vi.fn(() => {
    this.emit('destroy');
  });
}

type MockText = EventEmitter & {
  type: string;
  active: boolean;
  input: unknown;
  x: number;
  y: number;
  text: string;
  style: Record<string, unknown>;
  originX: number;
  originY: number;
  width: number;
  height: number;
  color: string;
  visible: boolean;
  scaleX: number;
  parentContainer: unknown;
  data: { destroy: ReturnType<typeof vi.fn> };
  getData: (k: string) => unknown;
  setData: (k: string, v: unknown) => MockText;
  setOrigin: (ox: number, oy?: number) => MockText;
  setX: (nx: number) => MockText;
  setPosition: (nx: number, ny: number) => MockText;
  setColor: (c: string) => MockText;
  setScale: (sx: number) => MockText;
  setVisible: (v: boolean) => MockText;
  setDepth: () => MockText;
  setScrollFactor: () => MockText;
  setAngle: () => MockText;
  setAlpha: () => MockText;
  clearTint: () => MockText;
  setAlign: (a: string) => MockText;
  setWordWrapWidth: () => MockText;
  setText: (nt: string) => MockText;
  removeFromDisplayList: () => void;
  destroy: () => void;
};

function makeText(x: number, y: number, text: string, style: Record<string, unknown> = {}): MockText {
  const dataMap = new Map<string, unknown>();
  const ee = new EventEmitter();
  const t: MockText = Object.assign(ee, {
    type: 'Text',
    active: true,
    input: null,
    x,
    y,
    text,
    style: {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#2b2118',
      stroke: '',
      strokeThickness: 0,
      align: 'right',
      wordWrapWidth: 0,
      resolution: 2,
      ...style,
    },
    originX: 1,
    originY: 0.5,
    width: text.length * 8,
    height: 22,
    color: String(style['color'] ?? '#2b2118'),
    visible: true,
    scaleX: 1,
    parentContainer: null as unknown,
    data: { destroy: vi.fn() },
    getData(k: string) {
      return dataMap.get(k);
    },
    setData(k: string, v: unknown) {
      dataMap.set(k, v);
      return t;
    },
    setOrigin(ox: number, oy?: number) {
      t.originX = ox;
      if (oy !== undefined) t.originY = oy;
      return t;
    },
    setX(nx: number) {
      t.x = nx;
      return t;
    },
    setPosition(nx: number, ny: number) {
      t.x = nx;
      t.y = ny;
      return t;
    },
    setColor(c: string) {
      t.color = c;
      t.style['color'] = c;
      return t;
    },
    setScale(sx: number) {
      t.scaleX = sx;
      return t;
    },
    setVisible(v: boolean) {
      t.visible = v;
      return t;
    },
    setDepth: () => t,
    setScrollFactor: () => t,
    setAngle: () => t,
    setAlpha: () => t,
    clearTint: () => t,
    setAlign: (a: string) => {
      t.style['align'] = a;
      return t;
    },
    setWordWrapWidth: () => t,
    setText(nt: string) {
      t.text = nt;
      t.width = nt.length * 8;
      return t;
    },
    removeFromDisplayList: vi.fn(),
    destroy: vi.fn(() => {
      t.active = false;
      t.emit('destroy');
    }),
  });
  return t;
}

class MockCamera {
  zoom = 2;
  scrollY = 0;
  ignored: unknown[] = [];
  setZoom = vi.fn().mockReturnThis();
  setOrigin = vi.fn().mockReturnThis();
  setScroll = vi.fn((_x: number, y: number) => {
    this.scrollY = y;
    return this;
  });
  setBackgroundColor = vi.fn().mockReturnThis();
  setViewport = vi.fn().mockReturnThis();
  ignore = vi.fn((o: unknown) => {
    this.ignored.push(o);
    return this;
  });
}

vi.mock('phaser', () => {
  class Rectangle {
    static Contains = vi.fn();
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
    get centerX() {
      return this.x + this.width / 2;
    }
    get top() {
      return this.y;
    }
    contains(px: number, py: number) {
      return px >= this.x && px <= this.x + this.width && py >= this.y && py <= this.y + this.height;
    }
  }
  class Scene {
    events = new EventEmitter();
    scale = { width: 780, height: 1280, on: vi.fn() };
    cameras = {
      main: new MockCamera(),
      add: () => new MockCamera(),
    };
    textures = { exists: () => false };
    input = Object.assign(new EventEmitter(), { activePointer: { isDown: false } });
    load = Object.assign(new EventEmitter(), {
      list: { size: 0 },
      isLoading: () => false,
      start: vi.fn(),
      path: '',
      setPath: vi.fn(),
      image: vi.fn(),
    });
    timerEvents: { callback: () => void; remove: ReturnType<typeof vi.fn>; removed: boolean }[] = [];
    time = {
      addEvent: vi.fn((c: { callback: () => void }) => {
        const ev = {
          callback: c.callback,
          removed: false,
          remove: vi.fn(() => {
            ev.removed = true;
          }),
        };
        this.timerEvents.push(ev);
        return ev;
      }),
      delayedCall: vi.fn((_ms, fn: () => void) => fn()),
    };
    tweens = { add: vi.fn(), killAll: vi.fn(), killTweensOf: vi.fn() };
    registry = { get: vi.fn(() => 0), set: vi.fn() };
    children = { list: [] as unknown[] };
    game = {
      step: vi.fn(),
      isBooted: true,
      isPaused: false,
      events: new EventEmitter(),
      loop: { sleep: vi.fn(), wake: vi.fn() },
    };
    add = {
      container: (x: number, y: number, children: unknown[] = []) => new MockContainer(x, y, children),
      graphics: () => new MockGraphics(),
      rectangle: (x: number, y: number, w: number, h: number, fill = 0) => new MockRect(x, y, w, h, fill),
      circle: (x: number, y: number, r: number, fill = 0) => new MockRect(x, y, r * 2, r * 2, fill),
      zone: (x: number, y: number, w: number, h: number) => new MockZone(x, y, w, h),
      image: () => new MockImage(),
      text: (x: number, y: number, txt: string, s: Record<string, unknown> = {}) => makeText(x, y, txt, s),
      existing: <T>(o: T) => o,
    };
  }
  return {
    default: {
      Scene,
      GameObjects: { Container: MockContainer, Events: { DESTROY: 'destroy' } },
      Core: { Events: { POST_RENDER: 'postrender', BOOT: 'boot', DESTROY: 'destroy', READY: 'ready' } },
      Scale: { NONE: 0, Events: { RESIZE: 'resize' } },
      Geom: { Rectangle },
      Math: { Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)) },
    },
  };
});

vi.mock('../gallery/unitArt.ts', () => ({
  unitArt: () => 'unitIcon',
  unitScale: () => 1,
  markerRole: () => 'swordsman',
}));
vi.mock('../ui/tsAssets.ts', () => ({
  ICON: { close: 1 },
  iconKey: (n: number) => `icon:${n}`,
  loadTsAssets: vi.fn(),
  PIXEL_ART_CONFIG: {},
  NAV_ICONS: { map: 'nav:map', armies: 'nav:armies', news: 'nav:news', more: 'nav:more' },
  RESOURCE_ICONS: {
    food: 'food',
    wood: 'wood',
    stone: 'stone',
    iron: 'iron',
    gold: 'gold',
    horses: 'horses',
  },
  UNIT_DEFS: {
    pawn: { frame: 64 },
    warrior: { frame: 64 },
    lancer: { frame: 64 },
    archer: { frame: 64 },
    monk: { frame: 64 },
  },
  buildingTexture: (f: string, b: string) => `b:${f}:${b}`,
  unitTexture: (f: string, u: string) => `u:${f}:${u}`,
}));

vi.mock('./siteArt.ts', () => ({
  SITE_TEXTURES: [],
  SITE_ICON: {
    farmland: { key: 'site:farm' },
    forest: { key: 'site:forest' },
    quarry: { key: 'site:quarry' },
    pasture: { key: 'site:pasture' },
    gold_vein: { key: 'site:gold' },
  },
  SITE_NAME: { farmland: 'مزرعة', forest: 'غابة', quarry: 'محجر', pasture: 'مرعى', gold_vein: 'منجم' },
  STAR_KEY: 'star',
  STAR_EMPTY_KEY: 'star0',
  TERRAIN_NAME: { plains: 'سهل', forest: 'غابة', mountain: 'جبل', river: 'نهر' },
  RICHNESS_NAME: { poor: 'فقيرة', normal: 'عادية', rich: 'غنية' },
  COLOR_FACTION: ['blue'],
  ensureSiteTextures: vi.fn(),
}));

vi.mock('../ui/catapultArt.ts', () => ({
  CATAPULT_W: 40,
  catapultIconKey: () => 'cat',
  ensureCatapultArt: vi.fn(),
}));
vi.mock('../ui/cavalryArt.ts', () => ({
  CAVALRY_W: 40,
  cavalryIconKey: () => 'cav',
  ensureCavalryArt: vi.fn(),
}));
vi.mock('../ui/sound.ts', () => ({ play: vi.fn() }));
vi.mock('../ui/kit/toolSeal.ts', () => ({ TOOL_D: 48, TOOL_GAP: 10, toolSeal: vi.fn() }));

vi.mock('../ui/kit/index.ts', async () => {
  const actualText = await vi.importActual<typeof KitTextMod>('../ui/kit/text.ts');
  class KitButton extends MockContainer {
    labelText: string;
    enabled: boolean;
    setLabel = vi.fn((l: string) => {
      this.labelText = l;
      return this;
    });
    setEnabled = vi.fn((on: boolean) => {
      this.enabled = on;
      return this;
    });
    constructor(_s: unknown, o: { x: number; y: number; label: string; disabled?: boolean }) {
      super(o.x, o.y);
      this.labelText = o.label;
      this.enabled = !o.disabled;
      this.height = 96;
    }
  }
  class Patch extends MockContainer {
    outW: number;
    outH: number;
    constructor(_s: unknown, _n: string, x: number, y: number, w: number, h: number) {
      super(x, y);
      this.outW = w;
      this.outH = h;
    }
  }
  return {
    COLORS: {
      ink: '#2b2118',
      inkSoft: '#54452f',
      good: '#4d8f3c',
      bad: '#b8453b',
      cream: '#f4ead2',
      gold: '#f2c14e',
      shade: 0x1b1410,
    },
    WORLD: { ink: 0x1b1410, paper: 0xf4ead2, grass: 0x4d8f3c },
    FONTS: { body: 'Cairo', display: 'Lalezar' },
    PANEL_PAD: 24,
    TYPE: { display: { size: 30 }, body: { size: 16 }, headline: { size: 18 } },
    KitButton,
    Patch,
    UI_GAME_CONFIG: {},
    glyphSeal: vi.fn(),
    paintGlyph: vi.fn(),
    isRtl: actualText.isRtl,
    kitBanner: vi.fn((_s, x: number, y: number) => new MockContainer(x, y)),
    kitBar: vi.fn((_s, x: number, y: number, w: number) => new MockContainer(x, y).setSize(w, 51)),
    kitIconButton: vi.fn((_s, x: number, y: number) => new MockContainer(x, y)),
    kitPanel: vi.fn((_s, x: number, y: number, w: number, h: number) => new Patch(_s, 'paper', x, y, w, h)),
    kitRow: vi.fn((_s, o: { x: number; y: number; w: number; h: number }) =>
      new MockContainer(o.x, o.y).setSize(o.w, o.h),
    ),
    kitText: actualText.kitText,
    setKitText: actualText.setKitText,
    poolKitTexts: actualText.poolKitTexts,
    recycleKitTexts: (s: unknown, roots: readonly unknown[]) => {
      m3Mocks.recycleSpy();
      return actualText.recycleKitTexts(s as never, roots as never);
    },
    kitToast: vi.fn(() => new MockContainer(0, 0)),
    viewSize: () => ({ w: 390, h: 640 }),
    prepareKit: vi.fn(),
  };
});

vi.mock('../ui/kit/parts.ts', () => ({
  patchKitBar: vi.fn(() => true),
  patchKitRow: vi.fn(() => true),
}));

const T0 = Date.UTC(2026, 11, 1, 12);
const st = (amount: number, ratePerHour = 10, cap = 800) => ({ amount, ratePerHour, cap });

function makeEconomy(): KingdomEconomyView {
  return {
    updatedAt: T0,
    stock: {
      food: st(5000, 10, 8000),
      wood: st(5000, 10, 8000),
      stone: st(5000, 10, 8000),
      iron: st(5000, 10, 8000),
      gold: st(5000, 10, 8000),
    },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
  };
}

function makeRegion(): MapViewRegion {
  return {
    id: 'cap',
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
    slotCount: 4,
    slots: [
      { building: 'fort', level: 1 },
      { building: 'barracks', level: 2 },
      { building: null, level: 0 },
      { building: null, level: 0 },
    ],
    garrison: { levy: 20, swordsman: 10 },
    stabilizingUntil: null,
    economy: { supplied: true, production: { food: 24, wood: 0, stone: 0, iron: 0, gold: 0 } },
  };
}

function makeMap(r: MapViewRegion, eco: KingdomEconomyView): SeasonMapView {
  return {
    season: { id: 's1', day: 1, totalDays: 21, startsAt: T0, endsAt: T0 + 21 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [{ id: 'k1', name: 'مملكتي', color: 0, capitalRegionId: 'cap', regionCount: 1 }],
    regions: [r],
    roads: [],
    armies: [],
    warnings: [
      {
        armyId: 'w1',
        regionId: 'cap',
        attackerKingdomId: 'k2',
        arrivesAt: T0 + 600_000,
        approxSize: 20,
        size: 'small',
        units: null,
      },
    ],
    economy: eco,
  } as unknown as SeasonMapView;
}

function collectZones(root: unknown, out: MockZone[] = []): MockZone[] {
  if (!root || typeof root !== 'object') return out;
  if (root instanceof MockZone) {
    out.push(root);
    return out;
  }
  const list = (root as { list?: unknown[] }).list;
  if (Array.isArray(list)) for (const c of list) collectZones(c, out);
  return out;
}

function collectTexts(root: unknown, out: MockText[] = []): MockText[] {
  if (!root || typeof root !== 'object') return out;
  if ((root as { type?: string }).type === 'Text') {
    out.push(root as MockText);
    return out;
  }
  const list = (root as { list?: unknown[] }).list;
  if (Array.isArray(list)) for (const c of list) collectTexts(c, out);
  return out;
}

afterEach(() => {
  m3Mocks.recycleSpy.mockClear();
  vi.unstubAllGlobals();
});

describe('M3 Season Cards, everySecond Ticker & In-Place Patching', () => {
  it('consolidates everySecond into one shared 1s ticker per scene and cleans up via onKitDestroy without blocking recycleKitTexts', async () => {
    const Phaser = (await import('phaser')).default;
    const { kitText, poolKitTexts, recycleKitTexts } = await import('../ui/kit/text.ts');
    const { everySecond } = await import('./buildUi.ts');
    const scene = new Phaser.Scene() as unknown as Phaser.Scene & {
      timerEvents: { callback: () => void; remove: ReturnType<typeof vi.fn>; removed: boolean }[];
      add: { container: (x: number, y: number) => MockContainer };
    };
    poolKitTexts(scene);

    const parent = scene.add.container(0, 0);
    const label1 = kitText(scene, 0, 0, 'ت١', { size: 14 });
    const label2 = kitText(scene, 0, 0, 'ت٢', { size: 14 });
    parent.add([label1, label2]);

    const fn1 = vi.fn();
    const fn2 = vi.fn();
    everySecond(scene, parent as never, fn1);
    everySecond(scene, label2, fn2);

    // Both fired immediately and share ONE TimerEvent on the scene
    expect(fn1).toHaveBeenCalledTimes(1);
    expect(fn2).toHaveBeenCalledTimes(1);
    expect(scene.timerEvents).toHaveLength(1);

    // Tick shared timer once
    scene.timerEvents[0]?.callback();
    expect(fn1).toHaveBeenCalledTimes(2);
    expect(fn2).toHaveBeenCalledTimes(2);

    // recycleKitTexts MUST still recycle label2 (onKitDestroy does not block pooling) and stop fn2
    recycleKitTexts(scene, [parent as never]);
    expect(parent.list).not.toContain(label2);
    scene.timerEvents[0]?.callback();
    expect(fn1).toHaveBeenCalledTimes(3);
    expect(fn2).toHaveBeenCalledTimes(2);
    expect(scene.timerEvents[0]?.removed).toBe(false);

    // Destroying parent removes the last callback and tears down the shared TimerEvent
    (parent as unknown as MockContainer).destroy();
    expect(scene.timerEvents[0]?.removed).toBe(true);
  });

  it('patches TrainCard stepper, presets, unit switch & CTA in-place with zero PanelScene.rebuild() and fresh ctx.latest() closures', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('../ui/panel/PanelScene.ts');
    const { regionCardModel } = await import('./regionCard.ts');

    const eco = makeEconomy();
    const region = makeRegion();
    const map = makeMap(region, eco);
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);

    const trained: { unit: string; count: number }[] = [];
    const pickedCounts: number[] = [];
    const buildModel = (count: number, unit: 'levy' | 'swordsman') => {
      const m = regionCardModel(
        map,
        'cap',
        vi.fn(),
        { economy: eco, faction: 'blue', now: T0, busy: false },
        {
          economy: eco,
          faction: 'blue',
          now: T0,
          busy: false,
          unit,
          count,
          confirmCancel: null,
          onPick: vi.fn(),
          onCount: (n) => pickedCounts.push(n),
          onTrain: (u) => trained.push({ unit: u ?? unit, count }),
          onCancel: vi.fn(),
          onExplain: vi.fn(),
          onFormation: vi.fn(),
        },
        { onAttack: vi.fn() },
        { onJump: vi.fn(), onNoTroops: vi.fn() },
        [],
        {
          tab: 'train',
          onTab: vi.fn(),
          buildUi: {
            economy: eco,
            faction: 'blue',
            now: T0,
            busy: false,
            expandedSlot: null,
            confirmCancel: null,
            onExpandSlot: vi.fn(),
            onOrder: vi.fn(),
            onCancelBuild: vi.fn(),
            onExplain: vi.fn(),
            onOpenTrain: vi.fn(),
          },
        },
      );
      if (!m) throw new Error('expected regionCardModel');
      return m;
    };

    scene.setModel(buildModel(1, 'levy'));
    scene.create();
    const rebuildsAfterOpen = m3Mocks.recycleSpy.mock.calls.length;
    const measuresAfterOpen = host.onMeasure.mock.calls.length;

    // 10 rapid count changes -> ZERO PanelScene.rebuild()s AND zero text-holder recycles!
    for (const nextCount of [2, 3, 4, 5, 10, 8, 6, 9, 12, 7]) {
      scene.setModel(buildModel(nextCount, 'levy'));
    }
    expect(m3Mocks.recycleSpy.mock.calls.length).toBe(rebuildsAfterOpen);

    // Switching unit & updating count -> still ZERO PanelScene.rebuild()s (onMeasure not called again)!
    scene.setModel(buildModel(7, 'swordsman'));
    scene.setModel(buildModel(15, 'swordsman'));
    expect(host.onMeasure.mock.calls.length).toBe(measuresAfterOpen);

    // Find the CTA zone inside selectedUnitOrderCard and tap it: MUST execute latest closure (swordsman, 15)!
    const content = (scene as unknown as { content: MockContainer }).content;
    const orderContainer = content.list[1] as MockContainer;
    const texts = collectTexts(orderContainer).map((t) => t.text);
    expect(texts.some((t) => t.includes('١٥'))).toBe(true);

    const zones = collectZones(orderContainer);
    const ctaZone = zones[zones.length - 1];
    expect(ctaZone).toBeDefined();
    ctaZone?.emit('pointerup');
    expect(trained).toEqual([{ unit: 'swordsman', count: 15 }]);
  });

  it('patches RegionBuildCard tabs, sites, slots & queuedBuildRow without full rebuild and fresh closures', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('../ui/panel/PanelScene.ts');
    const { regionCardModel } = await import('./regionCard.ts');

    const eco = makeEconomy();
    eco.queue = [
      {
        id: 'q1',
        regionId: 'cap',
        target: 'slot',
        position: 2,
        building: 'watchtower',
        targetLevel: 1,
        lane: 'main',
        costPaid: { wood: 50 },
        status: 'in_progress',
        startedAt: T0 - 10_000,
        completesAt: T0 + 50_000,
        durationMs: 60_000,
        queuePosition: 1,
      },
    ];
    const region = makeRegion();
    const map = makeMap(region, eco);
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);

    const cancelCalls: string[] = [];
    const buildModel = (confirmCancel: string | null, busy: boolean) => {
      const m = regionCardModel(
        map,
        'cap',
        vi.fn(),
        { economy: eco, faction: 'blue', now: T0, busy },
        undefined,
        undefined,
        undefined,
        [],
        {
          tab: 'build',
          onTab: vi.fn(),
          buildUi: {
            economy: eco,
            faction: 'blue',
            now: T0,
            busy,
            expandedSlot: 3,
            confirmCancel,
            onExpandSlot: vi.fn(),
            onOrder: vi.fn(),
            onCancelBuild: (entry) => cancelCalls.push(`${entry.id}:${confirmCancel ?? 'none'}`),
            onExplain: vi.fn(),
            onOpenTrain: vi.fn(),
          },
        },
      );
      if (!m) throw new Error('expected regionCardModel');
      return m;
    };

    scene.setModel(buildModel(null, false));
    scene.create();
    const rebuildsAfterOpen = m3Mocks.recycleSpy.mock.calls.length;

    // Flip confirmCancel and busy -> patches queuedBuildRow, emptySlotGrid, builtSlotRow, siteRowBlock in place!
    scene.setModel(buildModel('q1', false));
    scene.setModel(buildModel('q1', true));
    scene.setModel(buildModel('q1', false));
    expect(m3Mocks.recycleSpy.mock.calls.length).toBe(rebuildsAfterOpen);

    // Tapping cancel zone on queuedBuildRow runs latest closure with confirmCancel === 'q1'
    const content = (scene as unknown as { content: MockContainer }).content;
    const qbContainer = content.list.find((c) => {
      const texts = collectTexts(c).map((t) => t.text);
      return texts.some((t) => t.includes('دوس تاني للتأكيد'));
    });
    expect(qbContainer).toBeDefined();
    const zones = collectZones(qbContainer);
    zones[0]?.emit('pointerup');
    expect(cancelCalls).toEqual(['q1:q1']);
  });

  it('patches bottomNavBlock, advisorPillBlock, warningBanner, and marchSheet steppers in place with fresh closures', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('../ui/panel/PanelScene.ts');
    const { bottomNavBlock } = await import('./bottomNav.ts');
    const { advisorPillBlock } = await import('./nextAction.ts');
    const { marchSheet, warningBanner } = await import('./marchCard.ts');

    const region = makeRegion();
    const eco = makeEconomy();
    const map = makeMap(region, eco);
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'float', host);

    const tapped: string[] = [];
    const mkModel = (tab: 'map' | 'more', farZoom: boolean, advText: string) => {
      const warn = warningBanner(map, T0, (w) => tapped.push(`warn:${w.armyId}:${advText}`));
      if (!warn) throw new Error('expected warningBanner');
      return {
        blocks: [
          bottomNavBlock({
            active: tab,
            warningCount: 1,
            newsBadge: 2,
            pushOff: false,
            onTab: (t) => tapped.push(`nav:${t}:${farZoom}`),
          }),
          advisorPillBlock(
            {
              id: 'a1',
              text: advText,
              tone: farZoom ? 'info' : 'gold',
              target: { kind: 'region', regionId: 'cap', tab: 'build' },
            },
            () => tapped.push(`adv:${advText}`),
            () => tapped.push(`dismiss:${advText}`),
          ),
          warn,
        ],
      };
    };

    scene.setModel(mkModel('map', false, 'خطوة ١'));
    scene.create();
    const rebuildsAfterOpen = m3Mocks.recycleSpy.mock.calls.length;

    scene.setModel(mkModel('more', true, 'خطوة ٢'));
    expect(m3Mocks.recycleSpy.mock.calls.length).toBe(rebuildsAfterOpen);

    const content = (scene as unknown as { content: MockContainer }).content;
    const navZones = collectZones(content.list[0]);
    const advZones = collectZones(content.list[1]);
    const warnZones = collectZones(content.list[2]);
    navZones[0]?.emit('pointerup');
    advZones[0]?.emit('pointerup');
    warnZones[0]?.emit('pointerup');
    expect(tapped).toEqual(['nav:map:true', 'adv:خطوة ٢', 'warn:w1:خطوة ٢']);

    // MarchSheet rapid stepper updates (with preview: null) keep zero full rebuilds
    const marchHost = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const marchScene = new PanelScene(2, 'modal', marchHost);
    const targetRegion: MapViewRegion = { ...makeRegion(), id: 'b1', ownerId: null, name: 'وادي' };
    const marchMap = makeMap(region, eco);
    marchMap.regions.push(targetRegion);
    const mkMarch = (levy: number) =>
      marchSheet({
        map: marchMap,
        draft: {
          from: 'cap',
          target: 'b1',
          counts: { levy, swordsman: 2 },
          formation: { kind: 'auto' },
          goal: 'occupy',
          raidAction: 'loot',
          burn: null,
          preview: null,
          previewFailed: null,
        },
        canChangeSource: false,
        canChangeTarget: false,
        templates: [],
        now: T0,
        busy: false,
        onChooseSource: vi.fn(),
        onChooseTarget: vi.fn(),
        onCount: vi.fn(),
        onFormation: vi.fn(),
        onEditFormation: vi.fn(),
        onGoal: vi.fn(),
        onRaidAction: vi.fn(),
        onBurn: vi.fn(),
        onExplain: vi.fn(),
        onSend: vi.fn(),
        onClose: vi.fn(),
      });
    marchScene.setModel(mkMarch(1));
    marchScene.create();
    const marchMeasures = marchHost.onMeasure.mock.calls.length;
    for (const n of [2, 5, 10, 14, 8]) {
      marchScene.setModel(mkMarch(n));
    }
    expect(marchHost.onMeasure.mock.calls.length).toBe(marchMeasures);
  });

  it('skips redundant setKitText/Graphics.clear on unchanged hudBlock ticks and pauses timers when mapCovered', async () => {
    const Phaser = (await import('phaser')).default;
    const { hudBlock, setSeasonTimersPaused } = await import('./buildUi.ts');

    const scene = new Phaser.Scene() as unknown as Phaser.Scene & {
      timerEvents: { callback: () => void; remove: ReturnType<typeof vi.fn>; removed: boolean }[];
      add: { container: (x: number, y: number) => MockContainer };
    };
    const parent = scene.add.container(0, 0);
    const eco: KingdomEconomyView = {
      updatedAt: Date.now(),
      stock: {
        food: { amount: 400, ratePerHour: 0, cap: 800 },
        wood: { amount: 400, ratePerHour: 0, cap: 800 },
        stone: { amount: 400, ratePerHour: 0, cap: 800 },
        iron: { amount: 400, ratePerHour: 0, cap: 800 },
        gold: { amount: 400, ratePerHour: 0, cap: 800 },
      },
      queue: [],
      lanes: {
        main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
        capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
      },
      upkeep: { food: 0, gold: 0 },
      training: [],
      moves: [],
    };
    const block = hudBlock(eco, vi.fn());
    if (block.k !== 'custom') throw new Error('expected custom');
    block.draw({
      scene,
      parent: parent as never,
      w: 390,
      lockScroll: vi.fn(),
      scrolled: () => false,
      toLocal: () => ({ x: 0, y: 0 }),
      tick: vi.fn(),
      latest: () => block,
    });

    // Initial tick drew 5 cell texts and 5 bars; clear mock counters on bars & texts
    const texts = collectTexts(parent);
    const setTextSpies = texts.map((t) => vi.spyOn(t, 'setText'));
    const barGfx = (parent.list as unknown[]).filter((o): o is MockGraphics => o instanceof MockGraphics);
    for (const g of barGfx) g.clear.mockClear();

    // Second tick with zero resource change must NOT call setKitText or bar.clear()
    expect(scene.timerEvents).toHaveLength(1);
    scene.timerEvents[0]?.callback();
    for (const spy of setTextSpies) expect(spy).not.toHaveBeenCalled();
    for (const g of barGfx) expect(g.clear).not.toHaveBeenCalled();

    // Pausing timers (mapCovered = true) tears down the 1 Hz TimerEvent cleanly; resuming restarts it
    setSeasonTimersPaused(true);
    expect(scene.timerEvents[0]?.removed).toBe(true);
    setSeasonTimersPaused(false);
    expect(scene.timerEvents).toHaveLength(2);
    expect(scene.timerEvents[1]?.removed).toBe(false);

    (parent as unknown as MockContainer).destroy();
    expect(scene.timerEvents[1]?.removed).toBe(true);
  });
});

describe('a scroll that starts on a row is not a tap', () => {
  const zonesOf = async (block: Block, scrolled: () => boolean) => {
    const Phaser = (await import('phaser')).default;
    if (block.k !== 'custom') throw new Error('expected custom');
    const scene = new Phaser.Scene() as unknown as Phaser.Scene;
    const parent = scene.add.container(0, 0);
    block.draw({
      scene,
      parent,
      w: 360,
      lockScroll: vi.fn(),
      scrolled,
      toLocal: () => ({ x: 0, y: 0 }),
      tick: vi.fn(),
      latest: () => block,
    });
    return collectZones(parent);
  };

  const cases: [string, (onTap: () => void) => Promise<Block>][] = [
    [
      'diwan row',
      async (onTap) => {
        const { diwanSheet } = await import('./diwanCard.ts');
        const model = diwanSheet({
          map: makeMap(makeRegion(), makeEconomy()),
          now: T0,
          inbox: null,
          journalRanking: null,
          onSelectKingdom: onTap,
          onClose: vi.fn(),
        } as unknown as Parameters<typeof DiwanMod.diwanSheet>[0]);
        const row = model.blocks.find((b) => b.k === 'custom' && b.sig?.startsWith('diwan:'));
        if (!row) throw new Error('no diwan row');
        return row;
      },
    ],
    [
      'report card',
      async (onTap) =>
        (await import('./inboxCard.ts')).resultCard(
          {
            id: 'i1',
            kind: 'warning',
            createdAt: T0,
            data: { regionName: 'القاهرة' },
          } as unknown as Parameters<typeof InboxMod.resultCard>[0],
          null,
          onTap,
        ),
    ],
    ['region arrows', async (onTap) => (await import('./buildTour.ts')).tourPager(['a', 'b'], 'a', onTap)],
  ];

  it.each(cases)('%s', async (_name, make) => {
    const onTap = vi.fn();
    let scrolled = true;
    const zones = await zonesOf(await make(onTap), () => scrolled);
    expect(zones.length).toBeGreaterThan(0);
    for (const z of zones) {
      z.emit('pointerdown');
      z.emit('pointerup');
    }
    expect(onTap).not.toHaveBeenCalled();
    scrolled = false;
    zones[0]?.emit('pointerdown');
    zones[0]?.emit('pointerup');
    expect(onTap).toHaveBeenCalledTimes(1);
  });
});
