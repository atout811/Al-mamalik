/**
 * The HUD: a compact strip pinned above every screen, drawn in Phaser with the kit.
 * Row 1: back seal (or menu seal), kingdom name + score line, alerts bell. Row 2: the six resources.
 * The menu is a panel in the same scene; while it is open the canvas grows to fill the screen.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { ResourceId } from '@mamalik/shared';
import { ICON, PIXEL_ART_CONFIG, iconKey, loadTsAssets } from '../tsAssets.ts';
import {
  COLORS,
  kitModal,
  kitPanel,
  kitRow,
  kitText,
  kitToast,
  prepareKit,
  setKitText,
  viewSize,
} from '../kit/index.ts';
import { audioPreferences, onAudioChange, setAudioPreference } from '../sound.ts';

export type HudResource = { id: ResourceId; have: number; cap: number; label: string };
export type HudView = 'map' | 'capital' | 'journal' | 'alerts' | 'profile' | 'command' | 'politics';
export type HudData = {
  name: string;
  /** "المركز 2 من 5 · 180 نقطة · باقي 14 يوم", or empty while the map is not loaded. */
  scoreLine: string;
  errorToast?: string | null;
  population: string;
  /** Text of the how-points-are-earned modal. */
  scoreHelp: string;
  incoming: number;
  resources: HudResource[];
  /** Screen shown now. Anything but the map shows the back seal. */
  view: HudView;
};
export type HudActions = {
  onBack: () => void;
  onOpen: (view: HudView) => void;
  onMenu: (open: boolean) => void;
  onResource: (id: ResourceId) => void;
};

export const HUD_H = 82;
const MAX_W = 430;
const RES_ICON: Record<string, string> = {
  food: iconKey(ICON.meat),
  wood: iconKey(ICON.wood),
  gold: iconKey(ICON.gold),
  stone: 'ts:rock:1',
  iron: 'ts:tool:1',
  horses: 'ts:sheep:idle',
};
const RES_SCALE: Record<string, number> = {
  food: 0.3,
  wood: 0.3,
  gold: 0.3,
  stone: 0.32,
  iron: 0.34,
  horses: 0.17,
};

type Add = <T extends Phaser.GameObjects.GameObject>(o: T) => T;

class HudScene extends Phaser.Scene {
  private data0: HudData | null = null;
  private actions: HudActions | null = null;
  private menu = false;
  private live: Phaser.GameObjects.GameObject[] = [];
  private chips = new Map<string, Phaser.GameObjects.Text>();
  private audioText: Partial<Record<'muted' | 'music', Phaser.GameObjects.Text>> = {};
  private built = false;
  private lastError: string | null = null;
  private structureKey = '';
  private lastW = 0;
  private lastH = 0;

  constructor(private readonly zoom: number) {
    super('hud');
  }

  preload(): void {
    loadTsAssets(this, { groups: ['ui'] });
    const L = this.load;
    L.setPath('/assets/ts/');
    L.image('ts:rock:1', encodeURI('Terrain/Decorations/Rocks/Rock1.png'));
    L.image('ts:tool:1', encodeURI('Terrain/Resources/Tools/Tool_01.png'));
    L.spritesheet('ts:sheep:idle', encodeURI('Terrain/Resources/Meat/Sheep/Sheep_Idle.png'), {
      frameWidth: 128,
      frameHeight: 128,
    });
  }

  create(): void {
    this.cameras.main.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0);
    prepareKit(this);
    this.built = true;
    const unsub = onAudioChange(() => {
      for (const key of ['muted', 'music'] as const) {
        const text = this.audioText[key];
        if (text) setKitText(text, this.audioLabel(key));
      }
    });
    this.events.once('shutdown', unsub);
    this.rebuild();
    this.toastError();
  }

  private toastError() {
    const next = this.data0?.errorToast ?? null;
    if (next && this.lastError !== next) kitToast(this, next, 'bad', 3800, 52);
    this.lastError = next;
  }

  private audioLabel(key: 'muted' | 'music'): string {
    const { muted, music } = audioPreferences();
    return key === 'muted' ? (muted ? 'مكتوم' : 'شغال') : music ? 'شغالة' : 'مقفولة';
  }

  private keyOf(d: HudData): string {
    return [
      d.view,
      d.name,
      d.scoreLine,
      d.population,
      d.incoming,
      this.menu,
      d.resources.map((r) => r.id).join(),
    ].join('|');
  }

  set(data: HudData, actions: HudActions, menu: boolean): void {
    this.data0 = data;
    this.actions = actions;
    this.menu = menu;
    if (!this.built) return;
    const sizeChanged = this.scale.width !== this.lastW || this.scale.height !== this.lastH;
    if (sizeChanged || this.keyOf(data) !== this.structureKey) this.rebuild();
    else this.tick();
    this.toastError();
  }

  /** Redraw everything (cheap: about 40 objects). */
  private rebuild(): void {
    const d = this.data0;
    const a = this.actions;
    if (!this.built || !d || !a) return;
    for (const o of this.live) o.destroy();
    this.live = [];
    this.chips.clear();
    this.audioText = {};
    this.lastW = this.scale.width;
    this.lastH = this.scale.height;
    this.structureKey = this.keyOf(d);
    const { w } = viewSize(this);
    const lw = Math.min(w, MAX_W);
    const x0 = (w - lw) / 2;
    const add: Add = (o) => {
      this.live.push(o);
      return o;
    };

    // The strip's own background; with the menu open the canvas is full screen and the strip floats on top.
    add(this.add.rectangle(0, 0, w, HUD_H, 0x1b1410, 1).setOrigin(0, 0));
    add(this.add.rectangle(0, HUD_H - 3, w, 3, 0xf2c14e, 1).setOrigin(0, 0));

    // --- row 1
    const onMap = d.view === 'map';
    add(this.seal(x0 + lw - 24, 24, onMap ? 'menu' : 'back', () => (onMap ? a.onMenu(true) : a.onBack())));
    add(this.seal(x0 + 24, 24, 'bell', () => a.onOpen('alerts'), 'red'));
    if (d.incoming > 0) {
      add(this.add.circle(x0 + 40, 9, 8, 0xb8453b).setStrokeStyle(2, 0xf4ead2));
      add(
        kitText(this, x0 + 40, 9, String(d.incoming), {
          size: 11,
          bold: true,
          color: COLORS.cream,
          align: 'center',
        }),
      );
    }
    const nameX = x0 + lw - 54;
    add(
      kitText(this, nameX, 14, d.name, {
        size: 17,
        bold: true,
        color: COLORS.cream,
        font: 'display',
        width: lw - 150,
      }),
    );
    add(
      kitText(this, nameX, 33, d.scoreLine || d.population, {
        size: 11,
        color: COLORS.gold,
        width: lw - 110,
      }),
    );
    // Tap the name and score area for the points table.
    const hit = add(
      this.add
        .rectangle(x0 + 50, 0, lw - 108, 44, 0xffffff, 0)
        .setOrigin(0, 0)
        .setInteractive(),
    );
    hit.on('pointerup', () => {
      if (!this.menu)
        kitModal(this, {
          title: 'النقط',
          body: d.scoreHelp,
          buttons: [{ label: 'تمام' }],
          dismissable: true,
        });
    });

    // --- row 2: resources (first at the right, RTL)
    const n = Math.max(1, d.resources.length);
    const gap = 3;
    const cw = (lw - 8 - gap * (n - 1)) / n;
    d.resources.forEach((r, i) => {
      const cx = x0 + lw - 4 - cw - i * (cw + gap);
      const y = 47;
      const g = add(this.add.graphics());
      const full = r.cap > 0 && r.have >= r.cap;
      g.fillStyle(0x140c06, 0.85).fillRoundedRect(cx, y, cw, 29, 6);
      g.lineStyle(1.5, full ? 0xf2c14e : 0x6b5a45, 1).strokeRoundedRect(cx, y, cw, 29, 6);
      const f = r.cap > 0 ? Math.min(1, r.have / r.cap) : 0;
      g.fillStyle(full ? 0xf2c14e : 0x4d8f3c, 1).fillRect(cx + 4, y + 24.5, (cw - 8) * f, 2.5);
      const tex = RES_ICON[r.id];
      if (tex) {
        const img = add(this.add.image(cx + cw - 12, y + 12, tex, r.id === 'horses' ? 0 : undefined));
        img.setScale(RES_SCALE[r.id] ?? 0.3);
      }
      const t = add(
        kitText(this, cx + 4, y + 12, r.label, {
          size: 12,
          bold: true,
          color: full ? COLORS.gold : COLORS.cream,
        }),
      );
      t.setOrigin(0, 0.5).setAlign('left');
      this.chips.set(r.id, t);
      add(
        this.add
          .rectangle(cx, y - 3, cw, 35, 0, 0)
          .setOrigin(0, 0)
          .setInteractive(),
      ).on('pointerup', () => {
        if (this.menu) return;
        this.actions?.onResource(r.id);
      });
    });

    if (this.menu) this.drawMenu(add, a, d, w);
    for (const [i, o] of this.live.entries())
      (o as Phaser.GameObjects.Image).setScrollFactor(0).setDepth(100 + i);
  }

  /** Update only the numbers. */
  private tick(): void {
    for (const r of this.data0?.resources ?? []) {
      const t = this.chips.get(r.id);
      if (t && t.text !== r.label) t.setText(r.label);
    }
  }

  private seal(
    x: number,
    y: number,
    glyph: 'menu' | 'back' | 'bell',
    onTap: () => void,
    color: 'blue' | 'red' = 'blue',
  ): Phaser.GameObjects.Container {
    const col = color === 'red' ? 'Red' : 'Blue';
    const up = this.add.image(0, 0, `ts:ui:round${col}`).setScale(0.5);
    const down = this.add.image(0, 0, `ts:ui:round${col}Pressed`).setScale(0.5).setVisible(false);
    const parts: Phaser.GameObjects.GameObject[] = [up, down];
    if (glyph === 'back') parts.push(this.add.image(0, -2, iconKey(ICON.back)).setScale(0.5));
    else if (glyph === 'menu') parts.push(this.add.image(0, -2, iconKey(ICON.gear)).setScale(0.5));
    else parts.push(kitText(this, 0, -3, '🔔', { size: 17, align: 'center' }));
    const c = this.add.container(x, y, parts);
    c.setSize(44, 44).setInteractive({ useHandCursor: true });
    const set = (on: boolean) => {
      up.setVisible(!on);
      down.setVisible(on);
    };
    c.on('pointerdown', () => set(true));
    c.on('pointerout', () => set(false));
    c.on('pointerup', () => {
      if (!down.visible) return;
      set(false);
      onTap();
    });
    return c;
  }

  private drawMenu(add: Add, a: HudActions, d: HudData, w: number): void {
    const { h } = viewSize(this);
    // Dim sits under the strip (lower depth is set by order: it is added after, so push it back).
    const dim = this.add
      .rectangle(0, HUD_H, w, h - HUD_H, COLORS.shade, 0.75)
      .setOrigin(0, 0)
      .setInteractive();
    dim.on('pointerup', () => a.onMenu(false));
    this.live.unshift(dim);
    const pw = Math.min(w - 24, 360);
    const rows: { title: string; sub: string; icon: string; go: () => void }[] = [
      { title: 'العاصمة', sub: 'ابني وجنّد وحصّن', icon: iconKey(ICON.hammer), go: () => a.onOpen('capital') },
      {
        title: 'العهود والسوق',
        sub: 'اتفق وبادل الموارد',
        icon: iconKey(ICON.gold),
        go: () => a.onOpen('politics'),
      },
      {
        title: 'الجيوش والبناء والتقارير',
        sub: 'مركز القيادة',
        icon: iconKey(ICON.sword),
        go: () => a.onOpen('command'),
      },
      {
        title: 'الجرنال',
        sub: 'أخبار المملكة وانسخها للجروب',
        icon: iconKey(ICON.shield),
        go: () => a.onOpen('journal'),
      },
      {
        title: 'الإشعارات',
        sub: 'نبّهني لما حاجة تخلص',
        icon: iconKey(ICON.play),
        go: () => a.onOpen('alerts'),
      },
      {
        title: 'حسابي والمواسم',
        sub: 'الاسم والموسم',
        icon: iconKey(ICON.gold),
        go: () => a.onOpen('profile'),
      },
    ];
    const count = rows.length + 2;
    const rh = Math.min(56, Math.max(42, Math.floor((h - HUD_H - 110) / count) - 6));
    const ph = 64 + count * (rh + 6) + 30;
    const top = HUD_H + Math.max(8, (h - HUD_H - ph) / 2);
    const left = (w - pw) / 2;
    add(kitPanel(this, left, top, pw, ph, 'paper'));
    add(
      kitText(this, w / 2, top + 36, d.name, {
        size: 22,
        bold: true,
        font: 'display',
        align: 'center',
        width: pw - 60,
      }),
    );
    const press = (
      x: number,
      y: number,
      w: number,
      h: number,
      row: Phaser.GameObjects.Container,
      tap: () => void,
    ) => {
      // A flat hit rectangle over the row: container hit areas are unreliable inside the pinned HUD.
      const hit = add(this.add.rectangle(x, y, w, h, 0xffffff, 0.001).setOrigin(0, 0).setInteractive());
      let down = false;
      hit.on('pointerdown', () => {
        down = true;
        row.setAlpha(0.75);
      });
      hit.on('pointerout', () => {
        down = false;
        row.setAlpha(1);
      });
      hit.on('pointerup', () => {
        row.setAlpha(1);
        if (down) tap();
        down = false;
      });
    };
    rows.forEach((r, i) => {
      const y = top + 62 + i * (rh + 6);
      const row = add(
        kitRow(this, { x: left + 22, y, w: pw - 44, h: rh, title: r.title, subtitle: r.sub, icon: r.icon }),
      );
      press(left + 22, y, pw - 44, rh, row, () => {
        a.onMenu(false);
        r.go();
      });
    });
    const toggles = [
      { key: 'muted', title: 'الصوت' },
      { key: 'music', title: 'الموسيقى' },
    ] as const;
    toggles.forEach(({ key, title }, i) => {
      const y = top + 62 + (rows.length + i) * (rh + 6);
      const row = add(
        kitRow(this, {
          x: left + 22,
          y,
          w: pw - 44,
          h: rh,
          title,
          value: this.audioLabel(key),
        }),
      );
      press(left + 22, y, pw - 44, rh, row, () => setAudioPreference(key, !audioPreferences()[key]));
      const text = row.list.at(-1);
      if (text instanceof Phaser.GameObjects.Text) this.audioText[key] = text;
    });
  }
}

export function HudCanvas({ data, actions, menu }: { data: HudData; actions: HudActions; menu: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);
  const scene = useRef<HudScene | null>(null);
  const latest = useRef({ data, actions, menu });
  latest.current = { data, actions, menu };
  const zoom = Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));

  const fit = () => {
    const el = host.current;
    const g = game.current;
    if (!el || !g) return;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    if (g.scale.width !== w * zoom || g.scale.height !== h * zoom) g.scale.resize(w * zoom, h * zoom);
    g.canvas.style.width = `${w}px`;
    g.canvas.style.height = `${h}px`;
    // Phaser caches the canvas box for pointer maths; tell it the box changed.
    g.scale.refresh();
  };
  const push = () => {
    const c = latest.current;
    scene.current?.set(c.data, c.actions, c.menu);
  };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stopped = false;
    const start = () => {
      if (game.current || stopped) return;
      const s = new HudScene(zoom);
      scene.current = s;
      game.current = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        transparent: true,
        audio: { noAudio: true },
        ...PIXEL_ART_CONFIG,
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

  return (
    <div
      ref={host}
      className={`hud-host${menu ? ' open' : ''}`}
      dir="ltr"
      role="navigation"
      aria-label="القايمة"
    />
  );
}
