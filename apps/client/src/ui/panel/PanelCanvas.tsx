/**
 * Thin React host for a `PanelScene`: starts the Phaser game, keeps the latest model flowing in, and lays the
 * native text inputs (the only DOM the browser must own) over the canvas where the scene says.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { UI_GAME_CONFIG } from '../kit/index.ts';
import { PIXEL_ART_CONFIG } from '../tsAssets.ts';
import type { InputRect, PanelMode, PanelModel } from './blocks.ts';
import { PanelScene } from './PanelScene.ts';

export function PanelCanvas({
  model,
  mode = 'page',
  label,
  className = '',
  mapToolSeals = false,
}: {
  model: PanelModel;
  mode?: PanelMode;
  label?: string;
  /** Extra class for placing a float host. */
  className?: string;
  /** Draw world map controls with the same vector seals as the navigation. */
  mapToolSeals?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);
  const scene = useRef<PanelScene | null>(null);
  const latest = useRef(model);
  latest.current = model;
  const [rects, setRects] = useState<InputRect[]>([]);
  const [height, setHeight] = useState<number | null>(null);
  const zoom = Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1)));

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
    const start = () => {
      if (game.current || stopped) return;
      const s = new PanelScene(zoom, mode, {
        onMeasure: (h) => setHeight((cur) => (cur === h ? cur : h)),
        onInputs: setRects,
        mapToolSeals,
      });
      scene.current = s;
      s.setModel(latest.current);
      game.current = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        transparent: mode !== 'page',
        audio: { noAudio: true },
        ...(mapToolSeals ? UI_GAME_CONFIG : PIXEL_ART_CONFIG),
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, el.clientWidth) * zoom,
          height: Math.max(1, el.clientHeight) * zoom,
        },
      });
      fit();
    };
    // Let Cairo and Lalezar load first so the first frame already has the right letters.
    const t = window.setTimeout(start, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'الممالك'),
      document.fonts.load('22px Lalezar', 'الممالك'),
    ]).then(() => {
      window.clearTimeout(t);
      start();
    }, start);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      stopped = true;
      window.clearTimeout(t);
      ro.disconnect();
      game.current?.destroy(true);
      game.current = null;
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    scene.current?.setModel(model);
  });

  const inputs = model.blocks.flatMap((b) => collectInputs(b));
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
            value={spec.value}
            style={{
              left: r.left,
              top: r.top,
              width: r.width,
              height: r.height,
              visibility: r.visible ? 'visible' : 'hidden',
            }}
            onFocus={() => scene.current?.setFocusedInput(r.id)}
            onBlur={() => scene.current?.setFocusedInput(null)}
            onChange={(e) => spec.onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') spec.onEnter?.();
            }}
          />
        );
      })}
    </div>
  );
}

type InputSpec = Extract<PanelModel['blocks'][number], { k: 'input' }>;
function collectInputs(b: PanelModel['blocks'][number]): InputSpec[] {
  if (b.k === 'input') return [b];
  if (b.k === 'card') return b.children.flatMap(collectInputs);
  return [];
}
