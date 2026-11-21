/**
 * The HUD: a slim strip pinned above every screen, drawn in Phaser with the kit.
 * One row of 56 px: alerts bell (left), a pull-down handle, the three main resources, and the back seal off the map.
 * The pull-down (name, score, the other resources) and the "more" menu are panels in the same scene; while one is
 * open the canvas grows to fill the screen. Navigation lives in the bottom tab bar (`ui/nav/TabBar.tsx`).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { ResourceId } from '@mamalik/shared';
import { ICON, PIXEL_ART_CONFIG, iconKey, loadTsAssets } from '../tsAssets.ts';
import {
  COLORS,
  KitButton,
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
  /** The pull-down under the strip (kingdom name, score, the other resources). */
  onPull: (open: boolean) => void;
  onResource: (id: ResourceId) => void;
};

/** Slim strip (design review A4): one row of 44 px chips. */
export const HUD_H = 56;
const MAX_W = 430;
const CHIP_H = 44;
/** The three resources worth a permanent chip; the rest wait in the pull-down. */
const MAIN_RESOURCES: readonly string[] = ['food', 'wood', 'gold'];
const RES_ICON: Record<string, string> = {
  food: iconKey(ICON.meat),
  wood: iconKey(ICON.wood),
  gold: iconKey(ICON.gold),
  stone: 'ts:rock:1',
  iron: 'ts:tool:1',
  horses: 'ts:sheep:idle',
};
const RES_SCALE: Record<string, number> = {
  food: 0.34,
  wood: 0.34,
  gold: 0.34,
  stone: 0.36,
  iron: 0.38,
  horses: 0.19,
};

type Add = <T extends Phaser.GameObjects.GameObject>(o: T) => T;

class HudScene extends Phaser.Scene {
  private data0: HudData | null = null;
  private actions: HudActions | null = null;
  private menu = false;
  private pull = false;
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
    if (next && this.lastError !== next) kitToast(this, next, 'bad', 3800, HUD_H + 8);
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
      this.pull,
      d.resources.map((r) => r.id).join(),
    ].join('|');
  }

  set(data: HudData, actions: HudActions, menu: boolean, pull: boolean): void {
    this.data0 = data;
    this.actions = actions;
    this.menu = menu;
    this.pull = pull;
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
    this.tweens.killAll();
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
    const open = this.menu || this.pull;

    // The strip's own background; with a panel open the canvas is full screen and the strip floats on top.
    add(this.add.rectangle(0, 0, w, HUD_H, 0x1b1410, 1).setOrigin(0, 0));
    add(this.add.rectangle(0, HUD_H - 3, w, 3, 0xf2c14e, 1).setOrigin(0, 0));

    // --- alerts at the left: a drawn bell, red with a count while an attack is coming (it pulses)
    const attack = d.incoming > 0;
    const bell = add(this.seal(x0 + 26, 28, 'bell', () => a.onOpen(attack ? 'command' : 'alerts'), attack));
    if (attack) {
      const badge = add(this.add.container(x0 + 42, 12));
      badge.add(this.add.circle(0, 0, 10, 0xb8453b).setStrokeStyle(2, 0xf4ead2));
      badge.add(
        kitText(this, 0, 0, String(d.incoming), {
          size: 14,
          bold: true,
          color: COLORS.cream,
          align: 'center',
        }),
      );
      this.tweens.add({ targets: [bell, badge], scale: 1.14, duration: 520, yoyo: true, repeat: -1 });
    }
    // --- the back seal at the right, off the map
    let right = x0 + lw - 4;
    if (d.view !== 'map') {
      add(this.seal(right - 22, 28, 'back', () => a.onBack()));
      right -= 50;
    }
    // --- the pull-down handle, then the three main resources (first at the right, RTL)
    const caretW = 30;
    const caretX = x0 + 4 + 44 + 6;
    const g = add(this.add.graphics());
    g.fillStyle(0x140c06, 0.85).fillRoundedRect(caretX, 6, caretW, CHIP_H, 6);
    g.lineStyle(1.5, this.pull ? 0xf2c14e : 0x6b5a45, 1).strokeRoundedRect(caretX, 6, caretW, CHIP_H, 6);
    g.fillStyle(0xf4ead2, 1);
    const cy = 6 + CHIP_H / 2;
    if (this.pull) g.fillTriangle(caretX + 8, cy + 4, caretX + 22, cy + 4, caretX + 15, cy - 5);
    else g.fillTriangle(caretX + 8, cy - 4, caretX + 22, cy - 4, caretX + 15, cy + 5);
    add(this.hit(caretX - 2, 2, caretW + 4, 52)).on('pointerup', () => a.onPull(!this.pull));

    const main = d.resources.filter((r) => MAIN_RESOURCES.includes(r.id));
    const left = caretX + caretW + 5;
    const gap = 4;
    const cw = (right - left - gap * (main.length - 1)) / Math.max(1, main.length);
    main.forEach((r, i) => this.chip(add, r, right - cw - i * (cw + gap), 6, cw, !open));

    if (this.pull) this.drawPull(add, a, d, w, lw, x0);
    if (this.menu) this.drawMenu(add, a, w);
    for (const [i, o] of this.live.entries())
      (o as Phaser.GameObjects.Image).setScrollFactor(0).setDepth(100 + i);
  }

  private hit(x: number, y: number, w: number, h: number): Phaser.GameObjects.Rectangle {
    return this.add.rectangle(x, y, w, h, 0xffffff, 0.001).setOrigin(0, 0).setInteractive();
  }

  /** One resource chip: 44 px tall, 14 px bold number, a fill bar for the storage. Tap shows where it comes from. */
  private chip(add: Add, r: HudResource, cx: number, y: number, cw: number, tappable: boolean): void {
    const g = add(this.add.graphics());
    const full = r.cap > 0 && r.have >= r.cap;
    g.fillStyle(0x140c06, 0.85).fillRoundedRect(cx, y, cw, CHIP_H, 6);
    g.lineStyle(1.5, full ? 0xf2c14e : 0x6b5a45, 1).strokeRoundedRect(cx, y, cw, CHIP_H, 6);
    const f = r.cap > 0 ? Math.min(1, r.have / r.cap) : 0;
    g.fillStyle(full ? 0xf2c14e : 0x4d8f3c, 1).fillRect(cx + 5, y + CHIP_H - 8, (cw - 10) * f, 3);
    const tex = RES_ICON[r.id];
    if (tex) {
      const img = add(this.add.image(cx + cw - 17, y + 19, tex, r.id === 'horses' ? 0 : undefined));
      img.setScale(RES_SCALE[r.id] ?? 0.34);
    }
    const t = add(
      kitText(this, cx + 7, y + 19, r.label, {
        size: 14,
        bold: true,
        color: full ? COLORS.gold : COLORS.cream,
      }),
    );
    t.setOrigin(0, 0.5).setAlign('left');
    this.chips.set(r.id, t);
    if (tappable)
      add(this.hit(cx, y - 4, cw, CHIP_H + 8)).on('pointerup', () => {
        this.actions?.onResource(r.id);
      });
  }

  /** Update only the numbers. */
  private tick(): void {
    for (const r of this.data0?.resources ?? []) {
      const t = this.chips.get(r.id);
      if (t && t.text !== r.label) t.setText(r.label);
    }
  }

  /** A round seal: a drawn bell or the back arrow. */
  private seal(
    x: number,
    y: number,
    glyph: 'back' | 'bell',
    onTap: () => void,
    red = false,
  ): Phaser.GameObjects.Container {
    const col = red ? 'Red' : 'Blue';
    const up = this.add.image(0, 0, `ts:ui:round${col}`).setScale(0.5);
    const down = this.add.image(0, 0, `ts:ui:round${col}Pressed`).setScale(0.5).setVisible(false);
    const parts: Phaser.GameObjects.GameObject[] = [up, down];
    if (glyph === 'back') parts.push(this.add.image(0, -2, iconKey(ICON.back)).setScale(0.5));
    else {
      const b = this.add.graphics();
      b.fillStyle(0xf4ead2, 1);
      b.fillPoints(
        [
          new Phaser.Math.Vector2(-3, -12),
          new Phaser.Math.Vector2(3, -12),
          new Phaser.Math.Vector2(7, -6),
          new Phaser.Math.Vector2(8, 2),
          new Phaser.Math.Vector2(11, 5),
          new Phaser.Math.Vector2(-11, 5),
          new Phaser.Math.Vector2(-8, 2),
          new Phaser.Math.Vector2(-7, -6),
        ],
        true,
      );
      b.fillCircle(0, 8, 2.6);
      b.y = -2;
      parts.push(b);
    }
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

  /** The pull-down: kingdom name, score line, population, the three other resources, the points table. */
  private drawPull(add: Add, a: HudActions, d: HudData, w: number, lw: number, x0: number): void {
    const { h } = viewSize(this);
    const dim = this.add
      .rectangle(0, HUD_H, w, h - HUD_H, COLORS.shade, 0.6)
      .setOrigin(0, 0)
      .setInteractive();
    dim.on('pointerup', () => a.onPull(false));
    this.live.unshift(dim);
    const pw = lw - 16;
    const left = x0 + 8;
    const top = HUD_H + 6;
    const ph = 270;
    add(kitPanel(this, left, top, pw, ph, 'paper'));
    const cx = left + pw / 2;
    add(
      kitText(this, cx, top + 40, d.name, {
        size: 22,
        bold: true,
        font: 'display',
        align: 'center',
        width: pw - 60,
      }),
    );
    add(
      kitText(this, cx, top + 74, d.scoreLine || d.population, {
        size: 14,
        color: COLORS.inkSoft,
        align: 'center',
        width: pw - 60,
      }),
    );
    if (d.scoreLine)
      add(kitText(this, cx, top + 100, d.population, { size: 14, color: COLORS.inkSoft, align: 'center' }));
    const rest = d.resources.filter((r) => !MAIN_RESOURCES.includes(r.id));
    const gap = 6;
    const cw = (pw - 2 * 24 - gap * (rest.length - 1)) / Math.max(1, rest.length);
    rest.forEach((r, i) => this.chip(add, r, left + pw - 24 - cw - i * (cw + gap), top + 122, cw, true));
    add(
      new KitButton(this, {
        x: cx,
        y: top + ph - 50,
        w: 220,
        h: 72,
        label: 'جدول النقط',
        onTap: () =>
          kitModal(this, {
            title: 'النقط',
            body: d.scoreHelp,
            buttons: [{ label: 'تمام' }],
            dismissable: true,
          }),
      }),
    );
  }

  /** "More": what the tab bar has no seal for (alerts, account, sound). */
  private drawMenu(add: Add, a: HudActions, w: number): void {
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
    const rh = 56;
    const ph = 64 + count * (rh + 6) + 30;
    const top = HUD_H + Math.max(8, (h - HUD_H - ph) / 2);
    const left = (w - pw) / 2;
    add(kitPanel(this, left, top, pw, ph, 'paper'));
    add(
      kitText(this, w / 2, top + 36, 'المزيد', {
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

export function HudCanvas({
  data,
  actions,
  menu,
  pull,
}: {
  data: HudData;
  actions: HudActions;
  menu: boolean;
  pull: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Phaser.Game | null>(null);
  const scene = useRef<HudScene | null>(null);
  const latest = useRef({ data, actions, menu, pull });
  latest.current = { data, actions, menu, pull };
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
    scene.current?.set(c.data, c.actions, c.menu, c.pull);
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
      className={`hud-host${menu || pull ? ' open' : ''}`}
      dir="ltr"
      role="navigation"
      aria-label="الموارد"
    />
  );
}
