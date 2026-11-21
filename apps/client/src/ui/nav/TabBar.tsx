/**
 * The bottom tab bar (design review A1): big seals for the five places a player goes five times a day, plus "more".
 * Drawn in its own small Phaser game under the stage, so the thumb reaches every screen without the gear menu.
 * The first tab is at the right (RTL). The armies tab carries the incoming-attack count and pulses while one is coming.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import Phaser from 'phaser';
import {
  COLORS,
  UI_GAME_CONFIG,
  glyphColor,
  kitText,
  paintGlyph,
  paintSeal,
  viewSize,
  type GlyphName,
} from '../kit/index.ts';
import type { HudView } from '../hud/HudCanvas.tsx';

export type TabId = 'map' | 'capital' | 'command' | 'politics' | 'journal' | 'more';
export type TabBarData = {
  view: HudView;
  /** Enemy armies on the way: shown on the armies tab. */
  incoming: number;
  /** Is the "more" panel open. */
  more: boolean;
};
export type TabBarActions = { onTab: (tab: TabId) => void };

export const TAB_H = 64;
const MAX_W = 430;
const TABS: { id: TabId; label: string; glyph: GlyphName }[] = [
  { id: 'map', label: 'الخريطة', glyph: 'map' },
  { id: 'capital', label: 'العاصمة', glyph: 'capital' },
  { id: 'command', label: 'الجيوش', glyph: 'armies' },
  { id: 'politics', label: 'العهود', glyph: 'pacts' },
  { id: 'journal', label: 'الجرنال', glyph: 'journal' },
  { id: 'more', label: 'المزيد', glyph: 'more' },
];

/** Which tab lights up for a screen. Alerts and account belong to "more". */
export function tabOf(view: HudView, more: boolean): TabId {
  if (more) return 'more';
  if (view === 'alerts' || view === 'profile') return 'more';
  return view;
}

class TabScene extends Phaser.Scene {
  private data0: TabBarData | null = null;
  private actions: TabBarActions | null = null;
  private live: Phaser.GameObjects.GameObject[] = [];
  private built = false;
  private key = '';
  private lastW = 0;
  private lastH = 0;

  constructor(private readonly zoom: number) {
    super('tabs');
  }

  create(): void {
    this.cameras.main.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0);
    this.built = true;
    this.rebuild();
  }

  set(data: TabBarData, actions: TabBarActions): void {
    this.data0 = data;
    this.actions = actions;
    if (!this.built) return;
    const key = `${tabOf(data.view, data.more)}|${data.incoming}`;
    const sized = this.scale.width !== this.lastW || this.scale.height !== this.lastH;
    if (sized || key !== this.key) this.rebuild();
  }

  private rebuild(): void {
    const d = this.data0;
    const a = this.actions;
    if (!this.built || !d || !a) return;
    this.tweens.killAll();
    for (const o of this.live) o.destroy();
    this.live = [];
    this.lastW = this.scale.width;
    this.lastH = this.scale.height;
    this.key = `${tabOf(d.view, d.more)}|${d.incoming}`;
    const { w } = viewSize(this);
    const lw = Math.min(w, MAX_W);
    const x0 = (w - lw) / 2;
    const slot = lw / TABS.length;
    const active = tabOf(d.view, d.more);
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.live.push(o);
      return o;
    };
    keep(this.add.rectangle(0, 0, w, TAB_H, 0x1b1410, 1).setOrigin(0, 0));
    keep(this.add.rectangle(0, 0, w, 3, 0xf2c14e, 1).setOrigin(0, 0));

    TABS.forEach((tab, i) => {
      const cx = x0 + lw - slot * (i + 0.5);
      const on = tab.id === active;
      const alarm = tab.id === 'command' && d.incoming > 0;
      const seal = keep(this.add.container(cx, 27));
      const state = on ? 'active' : alarm ? 'alarm' : 'idle';
      const base = this.add.graphics();
      paintSeal(base, 22, state);
      const pic = this.add.graphics();
      paintGlyph(pic, tab.glyph, glyphColor(state));
      pic.setScale(0.95);
      seal.add([base, pic]);
      if (alarm) this.tweens.add({ targets: seal, scale: 1.12, duration: 520, yoyo: true, repeat: -1 });
      keep(
        kitText(this, cx, 54, tab.label, {
          role: 'micro',
          color: on ? COLORS.gold : COLORS.cream,
          align: 'center',
        }),
      );
      if (tab.id === 'command' && d.incoming > 0) {
        const badge = keep(this.add.container(cx + 17, 10));
        badge.add(this.add.circle(0, 0, 10, 0xb8453b).setStrokeStyle(2, 0xf4ead2));
        badge.add(
          kitText(this, 0, 0, String(d.incoming), {
            role: 'caption',
            bold: true,
            color: COLORS.cream,
            align: 'center',
          }),
        );
        this.tweens.add({ targets: badge, scale: 1.15, duration: 520, yoyo: true, repeat: -1 });
      }
      // A flat hit rectangle for the whole slot (at least 44 px wide and 64 tall).
      const hit = keep(
        this.add
          .rectangle(cx - slot / 2, 0, slot, TAB_H, 0xffffff, 0.001)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true }),
      );
      const release = () => {
        paintSeal(base, 22, state);
        pic.y = 0;
      };
      hit.on('pointerdown', () => {
        if (!on && !alarm) paintSeal(base, 22, 'pressed');
        pic.y = 1;
      });
      hit.on('pointerout', release);
      hit.on('pointerupoutside', release);
      hit.on('pointerup', () => {
        release();
        this.actions?.onTab(tab.id);
      });
    });
    for (const [i, o] of this.live.entries())
      (o as Phaser.GameObjects.Image).setScrollFactor(0).setDepth(10 + i);
  }
}

export function TabBar({ data, actions }: { data: TabBarData; actions: TabBarActions }) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);
  const scene = useRef<TabScene | null>(null);
  const latest = useRef({ data, actions });
  latest.current = { data, actions };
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
    g.scale.refresh();
  };
  const push = () => scene.current?.set(latest.current.data, latest.current.actions);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stopped = false;
    const start = () => {
      if (game.current || stopped) return;
      const s = new TabScene(zoom);
      scene.current = s;
      game.current = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        transparent: true,
        audio: { noAudio: true },
        ...UI_GAME_CONFIG,
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, el.clientWidth) * zoom,
          height: Math.max(1, el.clientHeight) * zoom,
        },
      });
      fit();
      push();
    };
    void document.fonts.load('bold 18px Cairo', 'العاصمة').then(start, start);
    const t = window.setTimeout(start, 800);
    const ro = new ResizeObserver(() => {
      fit();
      push();
    });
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
    fit();
    push();
  });

  return <div ref={host} className="tab-host" dir="ltr" role="navigation" aria-label="التنقل" />;
}
