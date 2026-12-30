/**
 * Thin React host for a `PanelScene`: starts the Phaser game, keeps the latest model flowing in, and lays the
 * native text inputs (the only DOM the browser must own) over the canvas where the scene says.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { UI_GAME_CONFIG } from '../kit/index.ts';
import { PAINTED_ART_CONFIG } from '../gameArt.ts';
import { arDigits } from '../../digits.ts';
import { destroyGame, ignoreTouchMouse, renderOnDemand, sleepGame, wakeGame } from '../gameLife.ts';
import type { InputRect, PanelMode, PanelModel } from './blocks.ts';
import { PanelScene, type PanelHost } from './PanelScene.ts';

export type PanelCanvasProps = {
  model: PanelModel;
  mode?: PanelMode;
  label?: string;
  /** Extra class for placing a float host. */
  className?: string;
  /** Draw world map controls with the same vector seals as the navigation. */
  mapToolSeals?: boolean;
};

export function PanelCanvas({
  model,
  mode = 'page',
  label,
  className = '',
  mapToolSeals = false,
}: PanelCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);
  const scene = useRef<PanelScene | null>(null);
  const latest = useRef(model);
  latest.current = model;
  const sentModel = useRef<PanelModel | null>(null);
  const [rects, setRects] = useState<InputRect[]>([]);
  const [height, setHeight] = useState<number | null>(null);
  const zoom = panelZoom();
  /**
   * Every Phaser game also listens on the window, so a tap on a native input would press whatever a game under
   * this panel has at that spot. A press that starts on the input stays there; a drag that only ends on it does not.
   */
  const pressedInput = useRef(false);

  const fit = () => {
    const el = host.current;
    const g = game.current;
    if (!el || !g) return;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    if (g.scale.width !== w * zoom || g.scale.height !== h * zoom) g.scale.resize(w * zoom, h * zoom);
    g.canvas.style.width = `${w}px`;
    g.canvas.style.height = `${h}px`;
    // Input coordinates must use the CSS box after sizing the high-DPI canvas.
    g.scale.refresh();
  };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stopped = false;
    const panelHost: PanelHost = {
      onMeasure: (h) => setHeight((cur) => (cur === h ? cur : h)),
      // Called on every scroll step: only a real change re-renders the host.
      onInputs: (next) => setRects((cur) => (sameRects(cur, next) ? cur : next)),
      mapToolSeals,
    };
    let pooled: Pooled | null = null;
    const start = () => {
      if (game.current || stopped) return;
      const initialModel = latest.current;
      sentModel.current = initialModel;
      pooled = takePooled(poolKey(mode, mapToolSeals, zoom));
      if (pooled) {
        // A finished sheet's game: same WebGL context and textures, no boot, no loading.
        game.current = pooled.game;
        scene.current = pooled.scene;
        el.appendChild(pooled.game.canvas);
        pooled.game.scale.parent = el;
        fit();
        pooled.scene.attach(panelHost, initialModel);
        wakeGame(pooled.game);
        return;
      }
      const made = makePanelGame(el, zoom, mode, mapToolSeals, panelHost, initialModel);
      pooled = made;
      game.current = made.game;
      scene.current = made.scene;
      fit();
    };
    // Let Cairo and Lalezar load first so the first frame already has the right letters.
    const fontsReady = fontsLoaded();
    const t = fontsReady ? 0 : window.setTimeout(start, 600);
    if (fontsReady) start();
    else
      void waitForFonts().then(() => {
        window.clearTimeout(t);
        start();
      }, start);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      stopped = true;
      window.clearTimeout(t);
      ro.disconnect();
      if (pooled) releasePooled(pooled, panelHost);
      game.current = null;
      scene.current = null;
      sentModel.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!scene.current || sentModel.current === model) return;
    sentModel.current = model;
    scene.current.setModel(model);
  }, [model]);

  const inputs = [...model.blocks, ...(model.bottomBar ?? [])].flatMap((b) => collectInputs(b));
  const docked = mode === 'sheet' && !model.onClose;
  return (
    <div
      ref={host}
      className={`panel-host panel-${docked ? 'docked' : mode} ${className}`}
      style={(docked || mode === 'float') && height ? { height } : undefined}
      dir="ltr"
      role={mode === 'page' ? 'main' : 'dialog'}
      aria-label={label ?? model.title}
    >
      {rects.map((r) => {
        const spec = inputs.find((i) => i.id === r.id);
        if (!spec) return null;
        return (
          <input
            key={r.id}
            className="native-input"
            type={spec.type ?? 'text'}
            dir={spec.ltr ? 'ltr' : 'rtl'}
            autoComplete={spec.type === 'email' ? 'email' : 'off'}
            maxLength={spec.maxLength}
            aria-label={spec.label}
            placeholder={spec.action ? spec.label : undefined}
            enterKeyHint={spec.action ? 'send' : undefined}
            value={spec.value}
            style={{
              left: r.left,
              top: r.top,
              width: r.width,
              height: r.height,
              visibility: r.visible ? 'visible' : 'hidden',
            }}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              pressedInput.current = true;
              e.stopPropagation();
            }}
            onMouseUp={(e) => {
              if (pressedInput.current) e.stopPropagation();
              pressedInput.current = false;
            }}
            onFocus={() => scene.current?.setFocusedInput(r.id)}
            onBlur={() => scene.current?.setFocusedInput(null)}
            onChange={(e) => spec.onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) spec.onEnter?.();
            }}
          />
        );
      })}
    </div>
  );
}

function sameRects(a: readonly InputRect[], b: readonly InputRect[]): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => {
      const q = b[i];
      return (
        !!q &&
        r.id === q.id &&
        r.left === q.left &&
        r.top === q.top &&
        r.width === q.width &&
        r.height === q.height &&
        r.visible === q.visible
      );
    })
  );
}

/* --------------------------------------------------------------- game pool */

/*
 * Every sheet, menu and chip used to start its own Phaser game when it opened and destroy it when it closed:
 * a new WebGL context, a boot, and ~40 textures decoded and uploaded each time (slow to open), and the old
 * context was never released, so the browser eventually dropped the oldest one, the map. Now a closed panel's
 * game goes to sleep in a small pool and the next panel of the same kind takes it over.
 */
type Pooled = { game: Phaser.Game; scene: PanelScene; key: string; mode: PanelMode };
const pool: Pooled[] = [];
/** Idle games kept per key for modals/pages/sheets (`1` bounds WebGL contexts); float hosts preserve `2` so map toggles stay warm. */
export const POOL_PER_KEY = 1;
const FLOAT_POOL_PER_KEY = 2;

export function poolLimitForMode(mode: PanelMode): number {
  return mode === 'float' ? FLOAT_POOL_PER_KEY : POOL_PER_KEY;
}

const poolKey = (mode: PanelMode, seals: boolean, zoom: number) => `${mode}|${seals ? 1 : 0}|${zoom}`;

function takePooled(key: string): Pooled | null {
  const i = pool.findIndex((p) => p.key === key);
  if (i < 0) return null;
  return pool.splice(i, 1)[0] ?? null;
}

/** A sleeping game keeps its art but not a screen-sized drawing buffer; `fit` sizes it again on reuse. */
function shrinkCanvas(game: Phaser.Game): void {
  if (game.isBooted) game.scale.resize(1, 1);
}

/** Destroy the sleeping games of a mode the player will not need for a while. */
export function dropPooled(mode: PanelMode): void {
  for (let i = pool.length - 1; i >= 0; i--)
    if (pool[i]?.mode === mode) for (const p of pool.splice(i, 1)) destroyGame(p.game);
}

function releasePooled(p: Pooled, host: PanelHost): void {
  p.scene.detach(host);
  sleepGame(p.game);
  p.game.canvas?.remove();
  shrinkCanvas(p.game);
  if (pool.filter((q) => q.key === p.key).length >= poolLimitForMode(p.mode)) destroyGame(p.game);
  else pool.push(p);
}

function makePanelGame(
  el: HTMLElement,
  zoom: number,
  mode: PanelMode,
  mapToolSeals: boolean,
  host: PanelHost,
  model: PanelModel | null,
  warm?: PanelModel,
): Pooled {
  const scene = new PanelScene(zoom, mode, host);
  // No model: a warm spare that only loads the common art and waits in the pool.
  if (model) scene.setModel(model);
  else if (warm) scene.prewarm(warm);
  else scene.detach(host);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: el,
    scene,
    banner: false,
    transparent: mode !== 'page',
    audio: { noAudio: true },
    ...(mapToolSeals ? UI_GAME_CONFIG : PAINTED_ART_CONFIG),
    scale: {
      mode: Phaser.Scale.NONE,
      width: Math.max(1, el.clientWidth) * zoom,
      height: Math.max(1, el.clientHeight) * zoom,
    },
  });
  renderOnDemand(game, { heartbeatMs: Infinity });
  if (game.isBooted) ignoreTouchMouse(game.canvas);
  else game.events.once(Phaser.Core.Events.BOOT, () => ignoreTouchMouse(game.canvas));
  return { game, scene, key: poolKey(mode, mapToolSeals, zoom), mode };
}

/**
 * Boot one sheet game ahead of time (off screen) so the first menu of a visit opens at once. Given a page (the
 * sheet the player most likely opens first) it also draws that page once off screen: its art is loaded, the GPU
 * programs compiled and its texts kept for reuse. A page without blocks only names the art; a stand-in is drawn.
 */
export function warmPanelPool(mode: PanelMode = 'modal', page?: PanelModel): void {
  const zoom = panelZoom();
  const key = poolKey(mode, false, zoom);
  if (pool.some((p) => p.key === key)) return;
  const go = () => {
    if (pool.some((p) => p.key === key)) return;
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:640px;visibility:hidden';
    document.body.appendChild(el);
    const noop: PanelHost = { onMeasure: () => undefined, onInputs: () => undefined, mapToolSeals: false };
    const warm = page ? (page.blocks.length ? page : { ...page, ...WARM_PAGE }) : undefined;
    const made = makePanelGame(el, zoom, mode, false, noop, null, warm);
    const done = () => {
      // Booted, art decoded and uploaded: asleep off screen until a sheet takes it.
      if (pool.includes(made)) {
        made.scene.detach(noop);
        sleepGame(made.game);
        made.game.canvas.remove();
        shrinkCanvas(made.game);
      }
      el.remove();
    };
    // A warm page waits for its first frame (that frame compiles the GPU programs), then goes to sleep.
    made.scene.whenCreated(() =>
      warm ? made.game.events.once(Phaser.Core.Events.POST_RENDER, done) : done(),
    );
    pool.push(made);
  };
  if (fontsLoaded()) go();
  else void waitForFonts().then(go, go);
}

/** One of each common block, so the warm-up draw touches the same code, fonts and GPU programs as a card. */
const WARM_PAGE: Pick<PanelModel, 'title' | 'blocks'> = {
  title: 'الإقليم',
  blocks: [
    { k: 'title', text: 'الإقليم' },
    { k: 'chips', items: [{ label: 'سهل' }, { label: 'أرض عادية', on: true }] },
    {
      k: 'card',
      title: 'المواقع',
      children: [
        { k: 'heading', text: 'خانات البنا' },
        { k: 'row', title: 'المخزون', subtitle: 'الموارد، الإنتاج والأكل', value: '‹' },
        { k: 'text', text: `منجم دهب مستوى ${arDigits(1)}، +${arDigits(140)} دهب في الساعة`, tone: 'good' },
        { k: 'steps', label: 'الطابور', total: 3, filled: 1 },
        { k: 'bar', fill: 0.5, label: arDigits(123) },
      ],
    },
    { k: 'buttons', items: [{ label: 'بناء' }, { label: 'تدريب' }, { label: 'هجوم', color: 'red' }] },
    { k: 'button', label: 'تمام', color: 'grey' },
  ],
};

export function panelZoom(): number {
  return Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));
}

let fontsDone = false;
const fontsLoaded = () => fontsDone;
function waitForFonts(): Promise<unknown> {
  return Promise.all([
    document.fonts.load('bold 18px Cairo', 'الممالك'),
    document.fonts.load('22px Lalezar', 'الممالك'),
  ]).then((r) => {
    fontsDone = true;
    return r;
  });
}

type InputSpec = Extract<PanelModel['blocks'][number], { k: 'input' }>;
function collectInputs(b: PanelModel['blocks'][number]): InputSpec[] {
  if (b.k === 'input') return [b];
  if (b.k === 'card') return b.children.flatMap(collectInputs);
  return [];
}
