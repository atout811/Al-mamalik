import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sceneMocks = vi.hoisted(() => ({
  kitTextCalls: 0,
  recycleCalls: 0,
  patchBarCalls: 0,
  patchRowCalls: 0,
}));

class MockContainer extends EventEmitter {
  type = 'Container';
  list: unknown[] = [];
  width = 0;
  height = 0;
  alpha = 1;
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
      for (const c of this.list) {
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
  setScale() {
    return this;
  }
  setY(y: number) {
    this.y = y;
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

class MockGraphics {
  clear = vi.fn().mockReturnThis();
  fillStyle = vi.fn().mockReturnThis();
  fillRoundedRect = vi.fn().mockReturnThis();
  lineStyle = vi.fn().mockReturnThis();
  strokeRoundedRect = vi.fn().mockReturnThis();
  lineBetween = vi.fn().mockReturnThis();
  fillCircle = vi.fn().mockReturnThis();
  strokeCircle = vi.fn().mockReturnThis();
  destroy = vi.fn();
}

function makeText(x: number, y: number, text: string) {
  const t = {
    type: 'Text',
    x,
    y,
    text,
    originX: 1,
    originY: 0.5,
    width: text.length * 8,
    height: 22,
    color: '#2b2118',
    visible: true,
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
      return t;
    },
    setScale: vi.fn().mockReturnThis(),
    setVisible(v: boolean) {
      t.visible = v;
      return t;
    },
    setText(nt: string) {
      t.text = nt;
      return t;
    },
    destroy: vi.fn(),
  };
  return t;
}

class MockCamera {
  zoom = 2;
  scrollY = 0;
  viewport = { x: 0, y: 0, w: 0, h: 0 };
  ignored: unknown[] = [];
  setZoom = vi.fn().mockReturnThis();
  setOrigin = vi.fn().mockReturnThis();
  setScroll = vi.fn((_x: number, y: number) => {
    this.scrollY = y;
    return this;
  });
  setBackgroundColor = vi.fn().mockReturnThis();
  setViewport = vi.fn((x: number, y: number, w: number, h: number) => {
    this.viewport = { x, y, w, h };
    return this;
  });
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
    scale = { width: 780, height: 1280, on: vi.fn() };
    cameras = {
      main: new MockCamera(),
      add: () => new MockCamera(),
    };
    input = Object.assign(new EventEmitter(), { activePointer: { isDown: false } });
    load = Object.assign(new EventEmitter(), {
      list: { size: 0 },
      start: vi.fn(),
      isLoading: vi.fn(() => false),
    });
    time = { addEvent: vi.fn((c) => c), delayedCall: vi.fn((_ms, fn: () => void) => fn()) };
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
      rectangle: (x: number, y: number, w: number, h: number) => ({
        x,
        y,
        w,
        h,
        setOrigin: vi.fn().mockReturnThis(),
        setY: vi.fn().mockReturnThis(),
        setAlpha: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      }),
    };
  }
  return {
    default: {
      Scene,
      Core: {
        Events: {
          PRE_STEP: 'prestep',
          STEP: 'step',
          POST_STEP: 'poststep',
          PRE_RENDER: 'prerender',
          POST_RENDER: 'postrender',
          BOOT: 'boot',
          DESTROY: 'destroy',
          READY: 'ready',
        },
      },
      Loader: { Events: { COMPLETE: 'complete' } },
      Scale: { NONE: 0, Events: { RESIZE: 'resize' } },
      AUTO: 0,
      Geom: { Rectangle },
      Math: {
        Clamp: (n: number, min: number, max: number) => Math.max(min, Math.min(max, n)),
      },
    },
  };
});

vi.mock('../gameArt.ts', () => ({
  ICON: { close: 1 },
  iconKey: (n: number) => `icon:${n}`,
  loadGameArt: vi.fn(),
  PAINTED_ART_CONFIG: {},
  RESOURCE_ICONS: { stone: 'stone', iron: 'iron', horses: 'horses' },
}));

vi.mock('../../season/siteArt.ts', () => ({
  SITE_TEXTURES: [],
}));

vi.mock('../sound.ts', () => ({
  play: vi.fn(),
}));

vi.mock('../kit/toolSeal.ts', () => ({
  TOOL_D: 48,
  TOOL_GAP: 10,
  toolSeal: vi.fn(),
}));

vi.mock('../kit/index.ts', () => {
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
      shade: 0x1b1410,
    },
    FONTS: { body: 'Cairo', display: 'Lalezar' },
    PANEL_PAD: 24,
    TYPE: { display: { size: 30 }, body: { size: 16 } },
    KitButton,
    Patch,
    UI_GAME_CONFIG: {},
    glyphSeal: vi.fn(),
    isRtl: (s: string) => /[\u0590-\u08FF]/.test(s),
    kitBanner: vi.fn((_s, x: number, y: number) => new MockContainer(x, y)),
    kitBar: vi.fn((_s, x: number, y: number, w: number) => new MockContainer(x, y).setSize(w, 51)),
    kitIconButton: vi.fn((_s, x: number, y: number) => new MockContainer(x, y)),
    kitPanel: vi.fn((_s, x: number, y: number, w: number, h: number) => new Patch(_s, 'paper', x, y, w, h)),
    kitRow: vi.fn((_s, o: { x: number; y: number; w: number; h: number }) =>
      new MockContainer(o.x, o.y).setSize(o.w, o.h),
    ),
    kitText: vi.fn((_s, x: number, y: number, text: string) => {
      sceneMocks.kitTextCalls++;
      return makeText(x, y, text);
    }),
    kitToast: vi.fn(() => new MockContainer(0, 0)),
    poolKitTexts: vi.fn(),
    prepareKit: vi.fn(),
    recycleKitTexts: vi.fn(() => {
      sceneMocks.recycleCalls++;
    }),
    setKitText: vi.fn((t: ReturnType<typeof makeText>, txt: string) => {
      t.setText(txt);
    }),
    viewSize: () => ({ w: 390, h: 640 }),
  };
});

vi.mock('../kit/parts.ts', () => ({
  patchKitBar: vi.fn(() => {
    sceneMocks.patchBarCalls++;
    return true;
  }),
  patchKitRow: vi.fn(() => {
    sceneMocks.patchRowCalls++;
    return true;
  }),
}));

afterEach(() => {
  sceneMocks.kitTextCalls = 0;
  sceneMocks.recycleCalls = 0;
  sceneMocks.patchBarCalls = 0;
  sceneMocks.patchRowCalls = 0;
  vi.unstubAllGlobals();
});

describe('PanelScene, PanelCanvas & gameLife M1 optimizations', () => {
  it('caps panelZoom at 2 and preserves float pooling while modal pool limit is 1', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 3 });
    const { panelZoom, POOL_PER_KEY, poolLimitForMode } = await import('./PanelCanvas.tsx');
    expect(panelZoom()).toBe(2);

    vi.stubGlobal('window', { devicePixelRatio: 1 });
    expect(panelZoom()).toBe(1);

    vi.stubGlobal('window', { devicePixelRatio: 2.2 });
    expect(panelZoom()).toBe(2);

    expect(POOL_PER_KEY).toBe(1);
    expect(poolLimitForMode('modal')).toBe(1);
    expect(poolLimitForMode('float')).toBe(2);
  });

  it('renderOnDemand supports heartbeatMs: Infinity and custom isBusy without breaking 1-arg default', async () => {
    const { markDirty, renderOnDemand, sleepGame } = await import('../gameLife.ts');
    const makeGame = () => {
      const renderFn = vi.fn();
      const sleepFn = vi.fn();
      const g = {
        pendingDestroy: false,
        isPaused: false,
        isBooted: false,
        events: new EventEmitter(),
        scene: {
          getScenes: () => [],
          update: vi.fn(),
          render: renderFn,
        },
        renderer: { preRender: vi.fn(), postRender: vi.fn() },
        canvas: { addEventListener: vi.fn() },
        scale: { on: vi.fn() },
        loop: { sleep: sleepFn, wake: vi.fn() },
        step: vi.fn(),
      };
      return { g, renderFn, sleepFn };
    };

    // Static PanelCanvas mode: heartbeatMs: Infinity settles to 0 renders
    const a = makeGame();
    renderOnDemand(a.g as never, { heartbeatMs: Infinity });
    a.g.step(16, 16);
    a.g.step(32, 16);
    expect(a.renderFn).toHaveBeenCalledTimes(2); // AFTER = 2
    a.g.step(10_000, 16);
    a.g.step(20_000, 16);
    expect(a.renderFn).toHaveBeenCalledTimes(2); // Still 2!

    markDirty(a.g as never);
    a.g.step(20_016, 16);
    expect(a.renderFn).toHaveBeenCalledTimes(3);

    // Default 1-arg signature preserves 500ms heartbeat
    const b = makeGame();
    renderOnDemand(b.g as never);
    b.g.step(16, 16);
    b.g.step(32, 16);
    expect(b.renderFn).toHaveBeenCalledTimes(2);
    b.g.step(600, 16);
    expect(b.renderFn).toHaveBeenCalledTimes(3);

    // Custom isBusy override + sleepGame keeps pooled game at 0 FPS
    const c = makeGame();
    let busy = false;
    renderOnDemand(c.g as never, { heartbeatMs: Infinity, isBusy: () => busy });
    c.g.step(16, 16);
    c.g.step(32, 16);
    c.g.step(48, 16);
    expect(c.renderFn).toHaveBeenCalledTimes(2);
    busy = true;
    c.g.step(64, 16);
    expect(c.renderFn).toHaveBeenCalledTimes(3);
    sleepGame(c.g as never);
    c.g.step(80, 16);
    expect(c.sleepFn).toHaveBeenCalled();
    expect(c.renderFn).toHaveBeenCalledTimes(3);
  });

  it('buildSheet renders topBar only once without throwaway probe and preserves z-order & inputs isolation', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('./PanelScene.ts');
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);
    const topDraw = vi.fn();
    scene.setModel({
      title: 'أرض',
      onClose: vi.fn(),
      topBar: [{ k: 'custom', h: 46, sig: 'tabs:1', draw: topDraw }],
      blocks: [
        { k: 'text', text: 'محتوى' },
        { k: 'input', id: 'armyName', label: 'الاسم', value: '', onChange: vi.fn() },
      ],
    });
    scene.create();

    expect(topDraw).toHaveBeenCalledTimes(1);
    const fixed = (scene as unknown as { fixed: MockContainer }).fixed;
    // Order in fixed: dim (0), frame (1), title (2), topBar container (3), handle (4), close (5)
    expect(fixed.list.length).toBeGreaterThanOrEqual(5);
    const barContainer = fixed.list[3] as MockContainer;
    expect(barContainer.y).toBeGreaterThan(0);
    // Only body input was pushed, topBar did not leak into host inputs
    expect(host.onInputs).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'armyName' })]);
  });

  it('patches standard blocks and custom blocks with fresh ctx.latest() without full rebuild()', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('./PanelScene.ts');
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);

    const customDraw = vi.fn();
    const customPatch = vi.fn(() => true);
    const capturedCtx: { current: { latest: () => { data?: unknown } } | null } = { current: null };

    scene.setModel({
      title: 'تدريب',
      onClose: vi.fn(),
      blocks: [
        { k: 'stepper', liveKey: 'cnt', label: 'الجنود', value: 1, min: 1, max: 10, onChange: vi.fn() },
        { k: 'bar', liveKey: 'prog', fill: 0.2, label: '٢٠٪' },
        {
          k: 'chips',
          liveKey: 'ter',
          items: [
            { label: 'سهل', on: true, onTap: vi.fn() },
            { label: 'غابة', on: false, onTap: vi.fn() },
          ],
        },
        { k: 'row', liveKey: 'enemy', title: 'جيش ١', subtitle: 'سهل', value: '١٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:1',
          data: { n: 1 },
          draw: (ctx) => {
            capturedCtx.current = ctx;
            customDraw(ctx);
          },
          patch: customPatch,
        },
      ],
    });
    scene.create();

    const rebuildsAfterBoot = sceneMocks.recycleCalls;
    expect(customDraw).toHaveBeenCalledTimes(1);

    // Update stepper, bar, chips, row, and custom block in place
    scene.setModel({
      title: 'تدريب',
      onClose: vi.fn(),
      blocks: [
        { k: 'stepper', liveKey: 'cnt', label: 'الجنود', value: 5, min: 1, max: 10, onChange: vi.fn() },
        { k: 'bar', liveKey: 'prog', fill: 0.8, label: '٨٠٪' },
        {
          k: 'chips',
          liveKey: 'ter',
          items: [
            { label: 'سهل', on: false, onTap: vi.fn() },
            { label: 'غابة', on: true, onTap: vi.fn() },
          ],
        },
        { k: 'row', liveKey: 'enemy', title: 'بنجهّز…', subtitle: 'سهل', value: '١٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:5',
          data: { n: 5 },
          draw: customDraw,
          patch: customPatch,
        },
      ],
    });

    // Zero full rebuilds!
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot);
    expect(customDraw).toHaveBeenCalledTimes(1);
    expect(customPatch).toHaveBeenCalledTimes(1);
    expect(sceneMocks.patchBarCalls).toBe(1);
    expect(sceneMocks.patchRowCalls).toBe(1);
    // Live accessor returns the latest block & data (no stale closures)
    expect(capturedCtx.current?.latest().data).toEqual({ n: 5 });

    // Fallback: when custom patch returns false, PanelScene performs a clean rebuild
    customPatch.mockReturnValueOnce(false);
    scene.setModel({
      title: 'تدريب',
      onClose: vi.fn(),
      blocks: [
        { k: 'stepper', liveKey: 'cnt', label: 'الجنود', value: 5, min: 1, max: 10, onChange: vi.fn() },
        { k: 'bar', liveKey: 'prog', fill: 0.8, label: '٨٠٪' },
        {
          k: 'chips',
          liveKey: 'ter',
          items: [
            { label: 'سهل', on: false, onTap: vi.fn() },
            { label: 'غابة', on: true, onTap: vi.fn() },
          ],
        },
        { k: 'row', liveKey: 'enemy', title: 'بنجهّز…', subtitle: 'سهل', value: '١٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:6',
          data: { n: 6 },
          draw: customDraw,
          patch: customPatch,
        },
      ],
    });
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot + 1);
    expect(customDraw).toHaveBeenCalledTimes(2);
  });

  it('resets drag, dismissGesture, and pending on pointercancel', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('./PanelScene.ts');
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);
    scene.setModel({
      title: 'أرض',
      onClose: vi.fn(),
      blocks: [{ k: 'gap', h: 1200 }],
    });
    scene.create();

    const s = scene as unknown as {
      drag: unknown;
      dismissGesture: unknown;
      pending: boolean;
      fixed: MockContainer;
      input: EventEmitter & { activePointer: { isDown: boolean } };
    };
    s.drag = { y: 100, s: 0 };
    s.dismissGesture = { id: 1, x: 195, y: 100, handle: true };
    s.fixed.y = 40;
    s.pending = true;

    s.input.emit('pointercancel', { id: 1 });
    expect(s.drag).toBeNull();
    expect(s.dismissGesture).toBeNull();
    expect(s.pending).toBe(false);
    expect(s.fixed.y).toBe(0);
  });

  it('throttles pushInputs when fling scroll delta < 1px and flushes on settle', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('./PanelScene.ts');
    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'page', host);
    scene.setModel({
      blocks: [
        { k: 'input', id: 'f1', label: 'الاسم', value: '', onChange: vi.fn() },
        { k: 'gap', h: 1200 },
      ],
    });
    scene.create();
    host.onInputs.mockClear();

    const s = scene as unknown as { fling: number };
    // Tiny fling step (< 1px delta) skips intermediate pushInputs while still scrolling, then flushes when settling
    s.fling = 0.022; // 0.022 * 16ms = 0.352px (< 1px), decays to 0.0209 > FLING_STOP (0.02)
    scene.update(16, 16);
    expect(host.onInputs).not.toHaveBeenCalled();

    // Next frame (dt clamped to 40ms) crosses below FLING_STOP (0.02) and settles: final pushInputs MUST run
    scene.update(56, 40);
    expect(s.fling).toBe(0);
    expect(host.onInputs).toHaveBeenCalledTimes(1);
  });

  it('defers setModel while activePointer is down and applies patch, custom data, and rebuild on pointerup/pointercancel', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { PanelScene } = await import('./PanelScene.ts');
    const { kitToast } = await import('../kit/index.ts');
    vi.mocked(kitToast).mockClear();

    const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
    const scene = new PanelScene(2, 'modal', host);

    const customDraw = vi.fn();
    const customPatch = vi.fn(() => true);
    const capturedCtx: { current: { latest: () => { data?: unknown } } | null } = { current: null };

    scene.setModel({
      title: 'تدريب',
      onClose: vi.fn(),
      blocks: [
        { k: 'bar', liveKey: 'prog', fill: 0.2, label: '٢٠٪' },
        { k: 'row', liveKey: 'enemy', title: 'جيش ١', subtitle: 'سهل', value: '١٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:1',
          data: { n: 1 },
          draw: (ctx) => {
            capturedCtx.current = ctx;
            customDraw(ctx);
          },
          patch: customPatch,
        },
      ],
    });
    scene.create();

    const s = scene as unknown as {
      pending: boolean;
      input: EventEmitter & { activePointer: { isDown: boolean } };
    };
    const rebuildsAfterBoot = sceneMocks.recycleCalls;
    expect(customDraw).toHaveBeenCalledTimes(1);

    // 1. Standard block patch + custom sig/data + toast while pointer is down -> deferred without teardown
    s.input.activePointer.isDown = true;
    scene.setModel({
      title: 'تدريب',
      toast: { id: 7, text: 'تم التحديث', kind: 'good' },
      onClose: vi.fn(),
      blocks: [
        { k: 'bar', liveKey: 'prog', fill: 0.8, label: '٨٠٪' },
        { k: 'row', liveKey: 'enemy', title: 'جيش ٢', subtitle: 'سهل', value: '٢٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:2',
          data: { n: 2 },
          draw: customDraw,
          patch: customPatch,
        },
      ],
    });

    expect(s.pending).toBe(true);
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot);
    expect(sceneMocks.patchBarCalls).toBe(0);
    expect(sceneMocks.patchRowCalls).toBe(0);
    expect(customPatch).not.toHaveBeenCalled();
    expect(kitToast).toHaveBeenCalledTimes(1);

    // Releasing the pointer flushes the deferred patch against the rendered model (not a no-op)
    s.input.activePointer.isDown = false;
    s.input.emit('pointerup', { id: 1, x: 10, y: 10, wasCanceled: false });

    expect(s.pending).toBe(false);
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot);
    expect(sceneMocks.patchBarCalls).toBe(1);
    expect(sceneMocks.patchRowCalls).toBe(1);
    expect(customPatch).toHaveBeenCalledTimes(1);
    expect(customPatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ prev: expect.objectContaining({ data: { n: 1 } }) }),
    );
    expect(capturedCtx.current?.latest().data).toEqual({ n: 2 });
    expect(kitToast).toHaveBeenCalledTimes(1);

    // 2. Custom data-only update (samePanelModel === true) while pointer is down -> patched on pointerup
    s.input.activePointer.isDown = true;
    scene.setModel({
      title: 'تدريب',
      toast: { id: 7, text: 'تم التحديث', kind: 'good' },
      onClose: vi.fn(),
      blocks: [
        { k: 'bar', liveKey: 'prog', fill: 0.8, label: '٨٠٪' },
        { k: 'row', liveKey: 'enemy', title: 'جيش ٢', subtitle: 'سهل', value: '٢٠', onTap: vi.fn() },
        {
          k: 'custom',
          liveKey: 'order',
          h: 100,
          sig: 'order:2',
          data: { n: 3 },
          draw: customDraw,
          patch: customPatch,
        },
      ],
    });

    expect(s.pending).toBe(true);
    expect(customPatch).toHaveBeenCalledTimes(1);

    s.input.activePointer.isDown = false;
    s.input.emit('pointerup', { id: 1, x: 10, y: 10, wasCanceled: false });

    expect(s.pending).toBe(false);
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot);
    expect(customPatch).toHaveBeenCalledTimes(2);
    expect(customPatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ prev: expect.objectContaining({ data: { n: 2 } }) }),
    );
    expect(capturedCtx.current?.latest().data).toEqual({ n: 3 });

    // 3. Structural change while pointer is down -> deferred until pointercancel, then rebuilds
    s.input.activePointer.isDown = true;
    scene.setModel({
      title: 'تدريب',
      onClose: vi.fn(),
      blocks: [{ k: 'text', text: 'إعادة بناء' }],
    });

    expect(s.pending).toBe(true);
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot);

    s.input.activePointer.isDown = false;
    s.input.emit('pointercancel', { id: 1 });

    expect(s.pending).toBe(false);
    expect(sceneMocks.recycleCalls).toBe(rebuildsAfterBoot + 1);
  });
});

it('waits for art an earlier host asked for that is still loading', async () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const { PanelScene } = await import('./PanelScene.ts');
  const host = () => ({ onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false });
  const scene = new PanelScene(1, 'modal', host());
  scene.create();
  const load = (scene as unknown as { load: EventEmitter & { isLoading: () => boolean; start: () => void } })
    .load;
  load.isLoading = () => true;
  const rebuild = vi.spyOn(scene as unknown as { rebuild: () => void }, 'rebuild').mockReturnValue(undefined);
  scene.attach(host(), { blocks: [] });
  expect(rebuild).not.toHaveBeenCalled();
  load.emit('complete');
  expect(rebuild).toHaveBeenCalledTimes(1);
  expect(load.start).not.toHaveBeenCalled();
});

it('re-enables stepper buttons in place when max changes without value changing', async () => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const { PanelScene } = await import('./PanelScene.ts');
  const host = { onMeasure: vi.fn(), onInputs: vi.fn(), mapToolSeals: false };
  const scene = new PanelScene(1, 'modal', host);
  const onChange = vi.fn();

  // Starts capped at max === value (like marchSheet pre-filled to 100): '+' button starts disabled.
  scene.setModel({
    title: 'هجوم',
    onClose: vi.fn(),
    blocks: [
      { k: 'stepper', liveKey: 'step-a', label: 'سند', value: 25, min: 0, max: 25, step: 5, onChange },
    ],
  });
  scene.create();

  type StepHandle = {
    k: string;
    buttons: { delta: number; c: { alpha: number; input: { enabled: boolean } } }[];
  };
  const handles = () => (scene as unknown as { bodyHandles: StepHandle[] }).bodyHandles;
  const plusBtn = () => handles()[0]?.buttons.find((b) => b.delta > 0);
  expect(plusBtn()?.c.alpha).toBe(0.4);
  expect(plusBtn()?.c.input.enabled).toBe(false);

  const rebuildsBefore = sceneMocks.recycleCalls;

  // Another unit decreases, raising this stepper's max from 25 -> 44 while its value stays 25.
  scene.setModel({
    title: 'هجوم',
    onClose: vi.fn(),
    blocks: [
      { k: 'stepper', liveKey: 'step-a', label: 'سند', value: 25, min: 0, max: 44, step: 5, onChange },
    ],
  });

  // Patched in place (no full rebuild) AND '+' button immediately re-enabled!
  expect(sceneMocks.recycleCalls).toBe(rebuildsBefore);
  expect(plusBtn()?.c.alpha).toBe(1);
  expect(plusBtn()?.c.input.enabled).toBe(true);
});
