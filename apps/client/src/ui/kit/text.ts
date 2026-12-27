import type Phaser from 'phaser';
import { COLORS, FONTS, TYPE } from './theme.ts';

const ARABIC = new RegExp('[\\u0590-\\u08FF\\uFB1D-\\uFEFF]');
/** True when the string has Arabic (or Hebrew) letters, so it must be drawn right-to-left. */
export const isRtl = (s: string): boolean => ARABIC.test(s);

export type TextOpts = {
  role?: keyof typeof TYPE;
  /** Multiplies the type size and line spacing. Defaults to 1. */
  scale?: number;
  size?: number;
  color?: string;
  font?: keyof typeof FONTS;
  bold?: boolean;
  /** Where the text hangs from `x`: 'start' is the right edge for Arabic and the left edge for Latin. */
  align?: 'start' | 'center' | 'end';
  /** Wrap width in px. */
  width?: number;
  /** Outline colour, for text drawn over the world instead of over paper. */
  stroke?: string;
  lineSpacing?: number;
};

/** Logical (CSS px) size of the scene's view, ignoring the integer render zoom. */
export function viewSize(scene: Phaser.Scene): { w: number; h: number } {
  const z = scene.cameras.main.zoom;
  return { w: scene.scale.width / z, h: scene.scale.height / z };
}

/*
 * Why Arabic does not use Phaser's `rtl: true`: in Phaser 4.2.1 the rtl branch of Text.updateText places
 * each line at the canvas pixel width, but the context is already scaled by `resolution`, so at any
 * resolution above 1 (every zoom-2 / retina screen) the text is drawn outside the canvas and vanishes.
 * Instead we wrap Arabic lines ourselves and put each line inside a Unicode RTL embedding
 * (U+202B … U+202C). The browser's bidi engine then orders words and places "؟" and numbers correctly,
 * and the text object stays an ordinary left-to-right Text, so it is sharp at any resolution.
 */
const RLE = String.fromCharCode(0x202b);
const PDF = String.fromCharCode(0x202c);
let scratch: CanvasRenderingContext2D | null = null;

function measureCtx(): CanvasRenderingContext2D | null {
  if (!scratch && typeof document !== 'undefined') {
    scratch = document.createElement('canvas').getContext('2d');
  }
  return scratch;
}

function wrapArabic(text: string, width: number | undefined, font: string): string {
  const paragraphs = text.split('\n');
  const out: string[] = [];
  let ctx: CanvasRenderingContext2D | null = null;
  if (width) {
    ctx = measureCtx();
    if (ctx) ctx.font = font;
  }
  for (const p of paragraphs) {
    if (!ctx || !width) {
      out.push(p);
      continue;
    }
    let line = '';
    for (const word of p.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > (width ?? 0)) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out.map((l) => RLE + l + PDF).join('\n');
}

type Stored = Required<Pick<TextOpts, 'align'>> & TextOpts;

function prepare(text: string, o: Stored, fontCss: string): { text: string; rtl: boolean } {
  const rtl = isRtl(text);
  return { text: rtl ? wrapArabic(text, o.width, fontCss) : text, rtl };
}

const textSize = (o: TextOpts): number => Math.round((o.size ?? TYPE.headline.size) * (o.scale ?? 1));
const fontCss = (o: TextOpts): string =>
  `${o.bold ? 'bold ' : ''}${textSize(o)}px ${FONTS[o.font ?? 'body']}`;

/** Measure single-line text width in px via 2D canvas, or `null` when no canvas is available. */
export function measureTextWidth(text: string, o: Omit<TextOpts, 'width'> = {}): number | null {
  const ctx = measureCtx();
  if (!ctx) return null;
  const role = o.role ? TYPE[o.role] : undefined;
  const base: TextOpts = { ...role, ...o };
  ctx.font = fontCss(base);
  const strokePad = o.stroke ? Math.max(2, Math.round(textSize(base) / 6)) : 0;
  return ctx.measureText(text).width + strokePad;
}

/**
 * Compute the largest font size in `[minSize, maxSize]` so `text` fits on a single line within `maxW` px,
 * using 2D canvas `measureText` before any Phaser `Text` texture is created or uploaded.
 */
export function fitTextSize(
  text: string,
  maxW: number,
  maxSize: number,
  minSize: number,
  o: Omit<TextOpts, 'size' | 'width'> = {},
): number {
  if (maxSize <= minSize) return minSize;
  if (maxW <= 0 || text.includes('\n')) return minSize;
  const ctx = measureCtx();
  if (!ctx) return maxSize;
  const role = o.role ? TYPE[o.role] : undefined;
  const base: TextOpts = { ...role, ...o };
  for (let sz = maxSize; sz > minSize; sz -= 1) {
    ctx.font = fontCss({ ...base, size: sz });
    const strokePad = o.stroke ? Math.max(2, Math.round(sz / 6)) : 0;
    if (ctx.measureText(text).width + strokePad <= maxW) return sz;
  }
  return minSize;
}
const hangs = (align: 'start' | 'center' | 'end', rtl: boolean): 'left' | 'center' | 'right' =>
  align === 'center' ? 'center' : (align === 'start') === rtl ? 'right' : 'left';
const originOf = (a: 'left' | 'center' | 'right'): number => (a === 'center' ? 0.5 : a === 'right' ? 1 : 0);

/**
 * Kit text. Arabic is wrapped by us and drawn right-aligned from `x` when `align` is 'start'.
 * Rendered at the camera zoom so it stays sharp. Change it later with `setKitText`.
 */
export function kitText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  o: TextOpts = {},
): Phaser.GameObjects.Text {
  const role = o.role ? TYPE[o.role] : undefined;
  const opts: Stored = { ...role, ...o, align: o.align ?? 'start' };
  const size = textSize(opts);
  const p = prepare(text, opts, fontCss(opts));
  const side = hangs(opts.align, p.rtl);
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: FONTS[opts.font ?? 'body'],
    fontSize: `${size}px`,
    fontStyle: opts.bold ? 'bold' : 'normal',
    color: o.color ?? COLORS.ink,
    align: side,
    lineSpacing: o.lineSpacing ?? (role ? Math.round(size * (role.lineHeight - 1)) : 2),
    resolution: Math.max(1, scene.cameras.main.zoom),
    ...(o.width && !p.rtl ? { wordWrap: { width: o.width, useAdvancedWrap: true } } : {}),
    // Display letters (Lalezar) rise above the test glyphs Phaser measures: pad so they are never cut.
    ...(opts.font === 'display'
      ? { padding: { top: Math.round(size * 0.3), bottom: Math.round(size * 0.15) } }
      : {}),
    ...(o.stroke ? { stroke: o.stroke, strokeThickness: Math.max(2, Math.round(size / 6)) } : {}),
  };
  const pool = pools.get(scene);
  const key = pool ? `${p.text}\u0000${JSON.stringify(style)}` : '';
  const reused = pool?.take(key);
  if (reused) {
    scene.add.existing(reused);
    reused
      .setPosition(x, y)
      .setOrigin(originOf(side), 0.5)
      .setScale(1)
      .setAngle(0)
      .setAlpha(1)
      .setVisible(true)
      .setDepth(0)
      .setScrollFactor(1)
      .clearTint();
    reused.setData('opts', opts);
    return reused;
  }
  const t = scene.add.text(x, y, p.text, style);
  t.setOrigin(originOf(side), 0.5);
  t.setData('opts', opts);
  if (pool) t.setData(KEY, key).setData(PRINT, print(t));
  return t;
}

/*
 * Text reuse for scenes that rebuild their whole page often (sheets, menus, the HUD). Every Phaser Text is a
 * canvas: measured, drawn and uploaded to the GPU when made, which was most of the time a sheet took to open.
 * A scene that opts in hands its old texts back before a rebuild (`recycleKitTexts`), and `kitText` takes an
 * identical one (same words, same style) instead of making a new one.
 */
const KEY = 'kit:key';
const PRINT = 'kit:print';
/** Phaser's GameObjects.Events.DESTROY, spelled out so this module stays type-only on Phaser (tests run without a window). */
const DESTROY = 'destroy';
/** Spare texts kept per scene; the oldest go first. A text costs a canvas at the render resolution. */
const POOL_MAX = 160;
const print = (t: Phaser.GameObjects.Text): string => {
  const s = t.style;
  return `${t.text}|${s.fontSize}|${s.fontStyle}|${s.color}|${s.stroke}|${s.strokeThickness}|${s.align}|${s.wordWrapWidth}|${s.resolution}`;
};

class TextPool {
  private readonly spare = new Map<string, Phaser.GameObjects.Text[]>();
  private count = 0;

  take(key: string): Phaser.GameObjects.Text | undefined {
    const list = this.spare.get(key);
    const t = list?.pop();
    if (!t) return undefined;
    this.count--;
    if (list && list.length === 0) this.spare.delete(key);
    return t;
  }

  put(t: Phaser.GameObjects.Text): void {
    const key = t.getData(KEY) as string;
    const list = this.spare.get(key) ?? [];
    // Re-insert so the map keeps the most recently used keys last.
    this.spare.delete(key);
    this.spare.set(key, list);
    list.push(t);
    this.count++;
    for (const [k, l] of this.spare) {
      if (this.count <= POOL_MAX) break;
      while (l.length && this.count > POOL_MAX) {
        l.shift()?.destroy();
        this.count--;
      }
      if (!l.length) this.spare.delete(k);
    }
  }

  clear(): void {
    for (const l of this.spare.values()) for (const t of l) t.destroy();
    this.spare.clear();
    this.count = 0;
  }
}

const pools = new WeakMap<Phaser.Scene, TextPool>();
const destroyCallbacks = new WeakMap<Phaser.GameObjects.GameObject, (() => void)[]>();
const destroyListeners = new WeakMap<Phaser.GameObjects.GameObject, () => void>();

function runDestroyCallbacks(obj: Phaser.GameObjects.GameObject): void {
  const list = destroyCallbacks.get(obj);
  destroyCallbacks.delete(obj);
  destroyListeners.delete(obj);
  if (!list) return;
  for (const fn of list) fn();
}

/**
 * Register a cleanup callback that runs once when `obj` is destroyed OR when `recycleKitTexts` returns a
 * pooled `Text` object to `TextPool`, ensuring external timers/listeners never leak across pooled reuses.
 */
export function onKitDestroy(obj: Phaser.GameObjects.GameObject, fn: () => void): void {
  let list = destroyCallbacks.get(obj);
  if (!list) {
    list = [];
    destroyCallbacks.set(obj, list);
    const listener = () => runDestroyCallbacks(obj);
    destroyListeners.set(obj, listener);
    obj.once(DESTROY, listener);
  }
  list.push(fn);
}

/** Let this scene reuse kit texts across rebuilds (see `recycleKitTexts`). */
export function poolKitTexts(scene: Phaser.Scene): void {
  if (pools.has(scene)) return;
  const pool = new TextPool();
  pools.set(scene, pool);
  scene.events.once('destroy', () => pool.clear());
}

/**
 * Take back every unchanged kit text under these objects before they are destroyed. Texts that were changed
 * after they were made (new words, size or colour) or made to take input are left to be destroyed.
 */
export function recycleKitTexts(scene: Phaser.Scene, roots: readonly Phaser.GameObjects.GameObject[]): void {
  const pool = pools.get(scene);
  if (!pool) return;
  const walk = (o: Phaser.GameObjects.GameObject) => {
    if (o.type === 'Container') {
      for (const c of [...(o as Phaser.GameObjects.Container).list]) walk(c);
      return;
    }
    if (o.type !== 'Text' || !o.active || o.input) return;
    const t = o as Phaser.GameObjects.Text;
    if (t.getData(KEY) === undefined || t.getData(PRINT) !== print(t)) return;
    // Something besides its container, its data, or `onKitDestroy` is tied to this text's life: let it go.
    const parent = t.parentContainer as
      (Phaser.GameObjects.Container & { onChildDestroyed?: unknown }) | null;
    const kitListener = destroyListeners.get(t);
    const own = (fn: unknown) =>
      (!!parent && fn === parent.onChildDestroyed) ||
      fn === (t.data as { destroy?: unknown } | null)?.destroy ||
      (!!kitListener && fn === kitListener);
    if (!t.listeners(DESTROY).every(own)) return;
    if (kitListener) {
      t.off(DESTROY, kitListener);
      runDestroyCallbacks(t);
    }
    if (parent) {
      parent.remove(t);
      // Phaser's remove leaves the container's destroy listener on the child: drop it here.
      t.off(DESTROY, parent.onChildDestroyed as () => void, parent);
    }
    // A container hands a removed child back to the scene's display list: take it off that too.
    t.removeFromDisplayList();
    pool.put(t);
  };
  for (const r of roots) walk(r);
}

/** Change the text and re-pick the reading direction. */
export function setKitText(t: Phaser.GameObjects.Text, text: string): void {
  const opts = t.getData('opts') as Stored;
  const p = prepare(text, opts, fontCss(opts));
  const side = hangs(opts.align, p.rtl);
  t.setAlign(side);
  t.setOrigin(originOf(side), t.originY);
  t.setWordWrapWidth(opts.width && !p.rtl ? opts.width : null, true);
  t.setText(p.text);
}
