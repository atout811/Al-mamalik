/* eslint-disable @typescript-eslint/no-non-null-assertion -- cell tables have fixed length 3 */
/**
 * `?demo&kit` — one scrollable Phaser scene that shows every UI-kit part, every unit animation, the
 * buildings in each faction colour and the terrain/fx sheets. Add `&z=1` or `&z=2` to force the render zoom
 * (default: device pixel ratio, rounded, 1–2). Dev-only: it is only reachable when `DEMO` is true.
 */
import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { destroyGame } from '../gameLife.ts';
import {
  BUILDING_SIZE,
  FACTIONS,
  FACTION_HEX,
  FX_SHEETS,
  PIXEL_ART_CONFIG,
  TS_BUILDINGS,
  TS_UNITS,
  UNIT_DEFS,
  arrowTexture,
  buildingTexture,
  factionForKingdom,
  fxKey,
  iconKey,
  loadTsAssets,
  registerTsAnimations,
  tilesetTexture,
  unitTexture,
  type Faction,
} from '../tsAssets.ts';
import {
  COLORS,
  kitBanner,
  kitBar,
  kitButton,
  kitChip,
  kitIconButton,
  kitModal,
  kitPanel,
  kitRow,
  kitText,
  kitToast,
  prepareKit,
  type BannerColor,
} from './index.ts';

const W = 390;

class KitScene extends Phaser.Scene {
  private y = 24;
  private faction: Faction = 'blue';
  private unitLayer: Phaser.GameObjects.GameObject[] = [];
  private unitTop = 0;
  private contentH = 0;

  constructor(private readonly zoom: number) {
    super('kit');
  }

  preload(): void {
    loadTsAssets(this);
  }

  create(): void {
    this.cameras.main.setZoom(this.zoom).setOrigin(0, 0).setBackgroundColor('#6b9a5a');
    // Camera zoom pivots around its centre; shift so logical (0,0) is the top-left of the canvas.
    this.cameras.main.setScroll(0, 0);
    prepareKit(this);
    registerTsAnimations(this);
    this.build();
    this.setupScroll();
    (window as unknown as { __kit: unknown }).__kit = { scene: this, contentH: this.contentH };
  }

  private heading(text: string): void {
    this.y += 18;
    this.add.rectangle(W / 2, this.y + 14, W - 32, 28, 0x000000, 0.28);
    kitText(this, W / 2, this.y + 14, text, { size: 16, bold: true, color: COLORS.cream, align: 'center' });
    this.y += 44;
  }

  private build(): void {
    kitText(this, W / 2, this.y + 10, 'Al-Mamalik UI kit · Tiny Swords', {
      size: 20,
      bold: true,
      color: COLORS.cream,
      stroke: '#1d2733',
      align: 'center',
    });
    this.y += 40;

    // ---- banners
    this.heading('Banner title · 5 colours');
    const colors: BannerColor[] = ['blue', 'red', 'yellow', 'purple', 'black'];
    colors.forEach((c, i) => {
      kitBanner(
        this,
        W / 2,
        this.y + 52,
        300,
        ['الممالك', 'مملكة النيل', 'Season 3', 'بلاد الواحات', 'Bandits'][i]!,
        c,
      );
      this.y += 82;
    });
    this.y += 24;

    // ---- panels
    this.heading('Panels · paper, paper2, scroll, wood table');
    const panels = [
      ['paper', 'ورقة'],
      ['paper2', 'ورقة خاصة'],
      ['banner', 'لفافة'],
      ['table', 'طاولة'],
    ] as const;
    for (const [v, label] of panels) {
      const p = kitPanel(this, 40, this.y, W - 80, 150, v);
      kitText(this, p.x + p.outW / 2, p.y + p.outH / 2, `${label} (${v})`, {
        size: 20,
        bold: true,
        align: 'center',
        color: v === 'paper2' || v === 'table' ? COLORS.cream : COLORS.ink,
        ...(v === 'paper2' || v === 'table' ? { stroke: '#1d2733' } : {}),
      });
      this.y += 164;
    }

    // ---- buttons
    this.heading('Buttons · tap to see pressed state');
    kitButton(this, {
      x: W / 2 - 100,
      y: this.y + 48,
      w: 170,
      label: 'ابني',
      onTap: () => kitToast(this, 'بدأ البناء', 'good'),
    });
    kitButton(this, {
      x: W / 2 + 100,
      y: this.y + 48,
      w: 170,
      label: 'اهجم',
      color: 'red',
      onTap: () => kitToast(this, 'الجيش اتحرك', 'bad'),
    });
    this.y += 108;
    kitButton(this, { x: W / 2, y: this.y + 48, w: 240, label: 'مش متاح', disabled: true });
    this.y += 108;
    const icons = [1, 2, 3, 4, 5, 6];
    icons.forEach((n, i) =>
      kitIconButton(this, 56 + i * 56, this.y + 32, iconKey(n), undefined, {
        shape: i % 2 ? 'round' : 'square',
        color: i > 2 ? 'red' : 'blue',
      }),
    );
    this.y += 84;

    // ---- chips, rows, bars
    this.heading('Resource chips · all 12 pack icons');
    for (let n = 1; n <= 12; n++) {
      const col = (n - 1) % 3;
      const row = Math.floor((n - 1) / 3);
      kitChip(this, 16 + col * 122, this.y + row * 58, iconKey(n), `${n}  ${(n * 1234) % 9999}`, 116);
    }
    this.y += 4 * 58 + 12;

    this.heading('List rows');
    kitRow(this, {
      x: 20,
      y: this.y,
      w: W - 40,
      title: 'مزرعة',
      subtitle: 'مستوى 2 · +80 أكل/ساعة',
      value: '+120',
      icon: iconKey(1),
      onTap: () => kitToast(this, 'مزرعة'),
    });
    this.y += 64;
    kitRow(this, {
      x: 20,
      y: this.y,
      w: W - 40,
      title: 'Barracks',
      subtitle: 'Level 1',
      value: '3h',
      icon: iconKey(2),
      onTap: () => kitToast(this, 'Barracks'),
    });
    this.y += 64;
    kitRow(this, { x: 20, y: this.y, w: W - 40, title: 'قلعة' });
    this.y += 72;

    this.heading('Bars');
    kitBar(this, 40, this.y, W - 80, 0.65);
    this.y += 58;
    kitBar(this, 40, this.y, W - 80, 0.15);
    this.y += 64;

    // ---- toast and modal
    this.heading('Toast and modal');
    kitButton(this, {
      x: W / 2 - 90,
      y: this.y + 48,
      w: 150,
      label: 'Toast',
      onTap: () => kitToast(this, 'المزرعة خلصت', 'good'),
    });
    kitButton(this, {
      x: W / 2 + 90,
      y: this.y + 48,
      w: 150,
      label: 'Modal',
      color: 'red',
      onTap: () =>
        kitModal(this, {
          title: 'تأكيد',
          body: 'عايز تبعت الجيش؟ هيوصل بعد 3 ساعات ومش هتقدر ترجعه.',
          buttons: [{ label: 'أيوه' }, { label: 'لا', color: 'red' }],
        }),
    });
    this.y += 120;

    // ---- rtl
    this.heading('RTL text helper');
    const p = kitPanel(this, 20, this.y, W - 40, 190, 'paper');
    kitText(this, W - 50, p.y + 62, 'الممالك: ابني مملكتك واعقد أحلافك', {
      size: 18,
      bold: true,
      width: W - 110,
    });
    kitText(this, W - 50, p.y + 116, 'قوة الدفاع 300 جندي، وكل مستوى للسور بيزودها.', {
      size: 16,
      width: W - 110,
    });
    kitText(this, 50, p.y + 160, 'Latin text hangs from the left', { size: 16, color: COLORS.inkSoft });
    this.y += 210;

    // ---- factions
    this.heading('Faction colours · kingdom index → colour');
    for (let k = -1; k < 6; k++) {
      const f = factionForKingdom(k < 0 ? null : k);
      const cx = 30 + (k + 1) * 50;
      this.add.rectangle(cx, this.y + 20, 40, 40, FACTION_HEX[f]).setStrokeStyle(2, 0x1b1410);
      kitText(this, cx, this.y + 54, k < 0 ? 'none' : String(k), {
        size: 13,
        color: COLORS.cream,
        align: 'center',
        stroke: '#1d2733',
      });
    }
    this.y += 84;

    // ---- units
    this.heading('Units · every animation (tap a colour)');
    FACTIONS.forEach((f, i) => {
      const b = this.add
        .rectangle(46 + i * 74, this.y + 18, 64, 32, FACTION_HEX[f])
        .setStrokeStyle(2, 0x1b1410)
        .setInteractive({ useHandCursor: true });
      kitText(this, 46 + i * 74, this.y + 18, f, {
        size: 13,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#1d2733',
      });
      b.on('pointerup', () => {
        if (this.dragged) return;
        this.faction = f;
        this.drawUnits();
      });
    });
    this.y += 52;
    this.unitTop = this.y;
    this.drawUnits();
    this.y = this.unitTop + this.unitsHeight;

    // ---- buildings
    this.heading('Buildings · 8 kinds in blue, castles in all colours');
    let x = 8;
    let rowH = 0;
    for (const b of TS_BUILDINGS) {
      const s = BUILDING_SIZE[b];
      const sc = 0.5;
      if (x + s.w * sc > W) {
        x = 8;
        this.y += rowH + 12;
        rowH = 0;
      }
      this.add
        .image(x + (s.w * sc) / 2, this.y + s.h * sc, buildingTexture('blue', b))
        .setOrigin(0.5, 1)
        .setScale(sc);
      x += s.w * sc + 8;
      rowH = Math.max(rowH, s.h * sc);
    }
    this.y += rowH + 24;
    FACTIONS.forEach((f, i) => {
      this.add
        .image(40 + i * 68, this.y + 128, buildingTexture(f, 'tower'))
        .setOrigin(0.5, 1)
        .setScale(0.5);
    });
    this.y += 150;
    this.add.image(W / 2, this.y + 128, buildingTexture('red', 'castle')).setOrigin(0.5, 1);
    this.y += 150;

    // ---- terrain + fx
    this.heading('Terrain and fx');
    const t = this.add.image(8, this.y, tilesetTexture(1), 0).setOrigin(0, 0);
    for (let c = 0; c < 5; c++) this.add.image(8 + c * 64, this.y, tilesetTexture(1), c).setOrigin(0, 0);
    this.add.image(8 + 5 * 64, this.y, tilesetTexture(2), 10).setOrigin(0, 0);
    t.destroy();
    this.y += 76;
    const sprites: [string, number][] = [
      ['ts:foam', 0.5],
      ['ts:tree:1', 0.5],
      ['ts:tree:3', 0.5],
      ['ts:bush:1', 0.5],
      ['ts:waterrock:1', 1],
      ['ts:goldglow', 0.5],
      ['ts:sheep:graze', 0.5],
      ['ts:sheep:move', 0.5],
    ];
    sprites.forEach(([k, s], i) => {
      const sp = this.add
        .sprite(8 + (i % 4) * 96 + 48, this.y + Math.floor(i / 4) * 110 + 80, k)
        .setOrigin(0.5, 1)
        .setScale(s);
      sp.play(k);
    });
    this.y += 230;
    FX_SHEETS.forEach((f, i) => {
      const sc = f.size === 192 ? 0.5 : 1;
      const sp = this.add
        .sprite(8 + (i % 4) * 96 + 48, this.y + Math.floor(i / 4) * 110 + 60, fxKey(f.name))
        .setScale(sc);
      const loop = (): void => {
        sp.play(fxKey(f.name));
      };
      loop();
      if (!f.loop) sp.on('animationcomplete', () => this.time.delayedCall(500, loop));
      kitText(this, 8 + (i % 4) * 96 + 48, this.y + Math.floor(i / 4) * 110 + 104, f.name, {
        size: 12,
        color: COLORS.cream,
        align: 'center',
        stroke: '#1d2733',
      });
    });
    this.y += 240;
    this.add.image(W / 2, this.y, arrowTexture('blue')).setOrigin(0.5);
    this.y += 60;
    this.contentH = this.y;
  }

  private unitsHeight = 0;
  private dragged = false;

  private drawUnits(): void {
    for (const o of this.unitLayer) o.destroy();
    this.unitLayer = [];
    const cellW = W / 3;
    let i = 0;
    for (const u of TS_UNITS) {
      for (const [anim, a] of Object.entries(UNIT_DEFS[u].anims)) {
        const key = unitTexture(this.faction, u, anim as never);
        const cx = (i % 3) * cellW + cellW / 2;
        const cy = this.unitTop + Math.floor(i / 3) * 130 + 70;
        const sp = this.add.sprite(cx, cy, key).setScale(u === 'lancer' ? 0.5 : 0.7);
        const play = (): void => {
          sp.play(key);
        };
        play();
        if (!a.loop) sp.on('animationcomplete', () => this.time.delayedCall(450, play));
        const lbl = kitText(this, cx, cy + 52, `${u}:${anim}`, {
          size: 12,
          color: COLORS.cream,
          align: 'center',
          stroke: '#1d2733',
        });
        this.unitLayer.push(sp, lbl);
        i++;
      }
    }
    this.unitsHeight = Math.ceil(i / 3) * 130 + 20;
  }

  private setupScroll(): void {
    const cam = this.cameras.main;
    const view = (): number => this.scale.height / this.zoom;
    const maxScroll = (): number => Math.max(0, this.contentH - view());
    const apply = (y: number): void => {
      cam.scrollY = Phaser.Math.Clamp(y, 0, maxScroll());
    };
    // The camera origin is (0,0), so zoom pivots on the top-left and scroll maps one to one.
    let start = 0;
    let from = 0;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      start = p.y;
      from = cam.scrollY;
      this.dragged = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      const d = (start - p.y) / this.zoom;
      if (Math.abs(d) > 6) this.dragged = true;
      if (this.dragged) apply(from + d);
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) =>
      apply(cam.scrollY + dy / this.zoom),
    );
    (window as unknown as { __kitScroll: (y: number) => void }).__kitScroll = apply;
  }
}

export function KitDemo() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const q = new URLSearchParams(location.search);
    const zoom =
      Number(q.get('z')) === 1
        ? 1
        : Number(q.get('z')) === 2
          ? 2
          : Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: new KitScene(zoom),
        banner: false,
        audio: { noAudio: true },
        ...PIXEL_ART_CONFIG,
        scale: { mode: Phaser.Scale.NONE, width: W * zoom, height: 844 * zoom },
      });
      const canvas = game.canvas;
      canvas.style.width = `${W}px`;
      canvas.style.height = '844px';
    };
    void document.fonts.load('bold 18px Cairo', 'العاصمة').then(start, start);
    const t = window.setTimeout(start, 800);
    return () => {
      stopped = true;
      window.clearTimeout(t);
      destroyGame(game);
    };
  }, []);
  return <div ref={host} dir="ltr" style={{ width: W, margin: '0 auto', background: '#000' }} />;
}
