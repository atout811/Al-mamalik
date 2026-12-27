import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

type MockStyle = {
  fontSize: string;
  fontStyle: string;
  color: string;
  stroke: string;
  strokeThickness: number;
  align: string;
  wordWrapWidth: number;
  resolution: number;
};

type MockText = EventEmitter & {
  type: string;
  active: boolean;
  input: unknown;
  x: number;
  y: number;
  text: string;
  style: MockStyle;
  originX: number;
  originY: number;
  width: number;
  height: number;
  parentContainer: unknown;
  data: { destroy: ReturnType<typeof vi.fn> };
  setOrigin: (ox: number, oy?: number) => MockText;
  setPosition: (nx: number, ny: number) => MockText;
  setScale: ReturnType<typeof vi.fn>;
  setAngle: ReturnType<typeof vi.fn>;
  setAlpha: ReturnType<typeof vi.fn>;
  setVisible: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setScrollFactor: ReturnType<typeof vi.fn>;
  clearTint: ReturnType<typeof vi.fn>;
  setData: (k: string, v: unknown) => MockText;
  getData: (k: string) => unknown;
  setFontSize: ReturnType<typeof vi.fn>;
  setAlign: (a: string) => MockText;
  setWordWrapWidth: (w: number | null) => MockText;
  setText: (nt: string) => MockText;
  removeFromDisplayList: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
};

function makeMockText(
  scene: MockScene,
  x: number,
  y: number,
  text: string,
  style: Record<string, unknown>,
): MockText {
  const ee = new EventEmitter();
  const data = new Map<string, unknown>();
  const s: MockStyle = {
    fontSize: String(style['fontSize'] ?? '16px'),
    fontStyle: String(style['fontStyle'] ?? 'normal'),
    color: String(style['color'] ?? '#000'),
    stroke: String(style['stroke'] ?? ''),
    strokeThickness: Number(style['strokeThickness'] ?? 0),
    align: String(style['align'] ?? 'left'),
    wordWrapWidth: Number((style['wordWrap'] as { width?: number } | undefined)?.width ?? 0),
    resolution: Number(style['resolution'] ?? 1),
  };
  const lineHeight = () => parseInt(s.fontSize, 10) * 1.3;
  const calcHeight = (t: string) => Math.max(1, t.split('\n').length) * lineHeight();
  const obj: MockText = Object.assign(ee, {
    type: 'Text',
    active: true,
    input: null,
    x,
    y,
    text,
    style: s,
    originX: 0,
    originY: 0.5,
    width: text.length * 8,
    height: calcHeight(text),
    parentContainer: null as unknown,
    data: { destroy: vi.fn() },
    setOrigin(ox: number, oy?: number) {
      obj.originX = ox;
      if (oy !== undefined) obj.originY = oy;
      return obj;
    },
    setPosition(nx: number, ny: number) {
      obj.x = nx;
      obj.y = ny;
      return obj;
    },
    setScale: vi.fn().mockReturnThis(),
    setAngle: vi.fn().mockReturnThis(),
    setAlpha: vi.fn().mockReturnThis(),
    setVisible: vi.fn().mockReturnThis(),
    setDepth: vi.fn().mockReturnThis(),
    setScrollFactor: vi.fn().mockReturnThis(),
    clearTint: vi.fn().mockReturnThis(),
    setData(k: string, v: unknown) {
      data.set(k, v);
      return obj;
    },
    getData(k: string) {
      return data.get(k);
    },
    setFontSize: vi.fn((sz: number) => {
      s.fontSize = `${sz}px`;
      obj.height = calcHeight(obj.text);
      return obj;
    }),
    setAlign(a: string) {
      s.align = a;
      return obj;
    },
    setWordWrapWidth(w: number | null) {
      s.wordWrapWidth = w ?? 0;
      return obj;
    },
    setText(nt: string) {
      obj.text = nt;
      obj.height = calcHeight(nt);
      return obj;
    },
    removeFromDisplayList: vi.fn(),
    destroy: vi.fn(() => {
      obj.active = false;
      ee.emit('destroy');
    }),
  });
  scene.createdTexts.push(obj);
  return obj;
}

class MockContainer extends EventEmitter {
  type = 'Container';
  list: unknown[] = [];
  width = 0;
  height = 0;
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
      if (it && typeof it === 'object') {
        (it as { parentContainer?: unknown }).parentContainer = this;
        if ('on' in it && typeof (it as EventEmitter).on === 'function') {
          (it as EventEmitter).on('destroy', this.onChildDestroyed);
        }
      }
    }
    return this;
  }
  remove(item: unknown) {
    this.list = this.list.filter((c) => c !== item);
    if (item && typeof item === 'object') (item as { parentContainer?: unknown }).parentContainer = null;
    return this;
  }
  setSize(w: number, h: number) {
    this.width = w;
    this.height = h;
    return this;
  }
  setScale() {
    return this;
  }
  setVisible() {
    return this;
  }
  setAlpha() {
    return this;
  }
  setInteractive() {
    return this;
  }
  destroy() {
    this.emit('destroy');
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
}

class MockScene {
  events = new EventEmitter();
  cameras = { main: { zoom: 2 } };
  createdTexts: MockText[] = [];
  add = {
    text: (x: number, y: number, t: string, s: Record<string, unknown>) => makeMockText(this, x, y, t, s),
    existing: <T>(o: T) => o,
    image: () => ({
      setOrigin: vi.fn().mockReturnThis(),
      setPosition: vi.fn().mockReturnThis(),
      setDisplaySize: vi.fn().mockReturnThis(),
      setScale: vi.fn().mockReturnThis(),
    }),
    container: (x: number, y: number, children: unknown[] = []) => new MockContainer(x, y, children),
  };
}

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: MockContainer,
      Events: { DESTROY: 'destroy' },
    },
    Geom: {
      Rectangle: class {
        static Contains = vi.fn();
        constructor(
          public x: number,
          public y: number,
          public width: number,
          public height: number,
        ) {}
      },
    },
  },
}));

function installMockCanvas(charWidthRatio = 0.65) {
  let font = '16px sans-serif';
  const measureText = vi.fn((text: string) => {
    const match = /(\d+)px/.exec(font);
    const sz = match ? Number(match[1]) : 16;
    return { width: text.length * sz * charWidthRatio };
  });
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        set font(v: string) {
          font = v;
        },
        get font() {
          return font;
        },
        measureText,
      }),
    }),
  });
  return { measureText };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('kit/text & kit/parts M1 optimizations', () => {
  it('preserves wrapArabic directional embeddings (U+202B/U+202C) without Phaser rtl:true', async () => {
    installMockCanvas(0.5);
    const { kitText } = await import('./text.ts');
    const scene = new MockScene();
    const t = kitText(scene as never, 100, 20, 'ابني مملكتك الآن', { size: 16, width: 60 });
    const lines = t.text.split('\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.startsWith('\u202b')).toBe(true);
      expect(line.endsWith('\u202c')).toBe(true);
    }
    expect((t.style as unknown as { rtl?: boolean }).rtl).toBeUndefined();
  });

  it('fitTextSize computes fitted size via 2D measureText before creating any Phaser Text', async () => {
    const { measureText } = installMockCanvas(0.6);
    const { fitTextSize } = await import('./text.ts');
    // 10 chars * 26 * 0.6 = 156px > 120px -> shrinks until 10 * sz * 0.6 <= 120 (sz = 20)
    const sz = fitTextSize('1234567890', 120, 26, 18, { bold: true });
    expect(sz).toBe(20);
    expect(measureText).toHaveBeenCalled();

    // Multi-line text returns minSize immediately
    expect(fitTextSize('سطر\nتاني', 500, 26, 18)).toBe(18);
  });

  it('KitButton and kitRow allocate only ONE Phaser Text per label with zero iterative setFontSize', async () => {
    installMockCanvas(0.65);
    const { KitButton, kitRow } = await import('./parts.ts');
    const scene = new MockScene();

    const btn = new KitButton(scene as never, {
      x: 100,
      y: 50,
      w: 140,
      label: 'ابني ثكنة عسكرية هنا',
    });
    expect(scene.createdTexts).toHaveLength(1);
    const btnText = scene.createdTexts[0];
    if (!btnText) throw new Error('expected btnText');
    expect(btnText.setFontSize).not.toHaveBeenCalled();
    expect(Number.parseInt(btnText.style.fontSize, 10)).toBeLessThan(26);

    // setLabel re-fits and updates in place without allocating a second Text
    btn.setLabel('تم');
    expect(scene.createdTexts).toHaveLength(1);
    expect(Number.parseInt(btnText.style.fontSize, 10)).toBe(26);

    scene.createdTexts.length = 0;
    kitRow(scene as never, {
      x: 0,
      y: 0,
      w: 260,
      title: 'عنوان طويل جدا جدا جدا لا يكفي سطر واحد',
      subtitle: 'وصف فرعي طويل جدا لا يكفي سطر واحد على الشاشة',
      value: '١٢',
    });
    expect(scene.createdTexts).toHaveLength(3); // title + subtitle + value
    for (const t of scene.createdTexts) {
      expect(t.setFontSize).not.toHaveBeenCalled();
    }
    expect(Number.parseInt(scene.createdTexts[0]?.style.fontSize ?? '', 10)).toBeLessThan(18);
    expect(Number.parseInt(scene.createdTexts[1]?.style.fontSize ?? '', 10)).toBeLessThan(14);
  });

  it('kitRow expands height so wrapped title and subtitle never overlap or clip borders, and patchKitRow triggers rebuild on growth', async () => {
    installMockCanvas(0.65);
    const { kitRow, patchKitRow } = await import('./parts.ts');
    const scene = new MockScene();

    const row = kitRow(scene as never, {
      x: 0,
      y: 0,
      w: 320,
      h: 68,
      title: '١٠٠ جندي — ١٩ حاملين الترس · ١٢ هدّامين · ٣٣ صخور · ١٧ برق · ١٨ أوتار · ١١ شعل',
      subtitle: 'هجوم على نهر العنبر',
      value: '٢ س و ٣٦ د',
    });
    const title = scene.createdTexts[0];
    const sub = scene.createdTexts[1];
    if (!title || !sub) throw new Error('expected title and subtitle');

    expect(row.height).toBeGreaterThan(68);
    const titleTop = title.y - title.height / 2;
    const titleBottom = title.y + title.height / 2;
    const subTop = sub.y - sub.height / 2;
    const subBottom = sub.y + sub.height / 2;
    expect(titleTop).toBeGreaterThanOrEqual(9);
    expect(subTop).toBeGreaterThanOrEqual(titleBottom + 1);
    expect(subBottom).toBeLessThanOrEqual(row.height - 9);

    // Updating a short row with a much longer wrapped title asks PanelScene to rebuild.
    scene.createdTexts.length = 0;
    const shortRow = kitRow(scene as never, {
      x: 0,
      y: 0,
      w: 320,
      h: 68,
      title: 'برج القمر (١٠٠)',
      subtitle: '٣٣ أوتار · ٣٣ شعل',
      value: '١ د',
    });
    expect(shortRow.height).toBe(68);
    expect(
      patchKitRow(shortRow as never, {
        title: 'برج القمر (١٠٠)',
        subtitle: '٣٣ أوتار · ٣٣ شعل',
        value: '٢ د',
      }),
    ).toBe(true);
    // Title wrapping to more lines triggers rebuild so row height grows cleanly.
    expect(
      patchKitRow(shortRow as never, {
        title: '١٠٠ جندي — ١٩ حاملين الترس · ١٢ هدّامين · ٣٣ صخور · ١٧ برق · ١٨ أوتار · ١١ شعل',
        subtitle: '٣٣ أوتار · ٣٣ شعل',
        value: '٢ د',
      }),
    ).toBe(false);
    // Value widening past reserved width triggers rebuild so value never collides with title.
    scene.createdTexts.length = 0;
    const widenRow = kitRow(scene as never, {
      x: 0,
      y: 0,
      w: 320,
      h: 68,
      title: 'برج القمر (١٠٠)',
      subtitle: '٣٣ أوتار · ٣٣ شعل',
      value: '١ د',
    });
    expect(
      patchKitRow(widenRow as never, {
        title: 'برج القمر (١٠٠)',
        subtitle: '٣٣ أوتار · ٣٣ شعل',
        value: '٢ س و ٤٥ د',
      }),
    ).toBe(false);
  });

  it('onKitDestroy runs and clears callbacks when recycleKitTexts pools a Text object', async () => {
    installMockCanvas(0.5);
    const { kitText, onKitDestroy, poolKitTexts, recycleKitTexts } = await import('./text.ts');
    const scene = new MockScene();
    poolKitTexts(scene as never);

    const root = new MockContainer(0, 0);
    const t = kitText(scene as never, 10, 10, 'عداد ثابت', { size: 15 });
    root.add(t);

    const cleanup = vi.fn();
    onKitDestroy(t, cleanup);

    recycleKitTexts(scene as never, [root as never]);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(root.list).toHaveLength(0);
    expect(t.listeners('destroy')).toHaveLength(0);

    // Reusing the pooled Text must NOT re-invoke the cleared cleanup callback on later destroy/recycle.
    const reused = kitText(scene as never, 20, 20, 'عداد ثابت', { size: 15 });
    expect(reused).toBe(t);
    const secondCleanup = vi.fn();
    onKitDestroy(reused, secondCleanup);
    root.add(reused);
    recycleKitTexts(scene as never, [root as never]);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(secondCleanup).toHaveBeenCalledTimes(1);

    // External raw destroy listeners still prevent pooling (never silently dropped).
    const guarded = kitText(scene as never, 0, 0, 'غير قابل للتدوير', { size: 15 });
    guarded.once('destroy', vi.fn());
    root.add(guarded);
    recycleKitTexts(scene as never, [root as never]);
    expect(root.list).toContain(guarded);
  });
});
