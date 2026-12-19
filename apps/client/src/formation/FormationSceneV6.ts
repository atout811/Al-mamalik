/**
 * Combat V6 formation editor scene (Phaser): the side's corner deploy zone of the diagonal field, up to 12 single
 * fighters (type glyph + kingdom level badge), the region reserve as a strip, and the buttons. Drawn with the shared
 * kit; the host (`FormationEditorV6.tsx`) keeps the draft, talks to the server and shows the template sheet.
 * All legality comes from `draftV6.ts` (which wraps `@mamalik/shared`). The V6 character art is not in the repo
 * yet, so fighters are drawn placeholders: a coloured disc with a drawn weapon glyph (visual-language kit style).
 * Touch targets are at least 44 px: fighters 15 px radius + a 24 px hit radius, reserve slots 44 px.
 */
import Phaser from 'phaser';
import { FORMATION_V6, V6_UNIT_NAMES, type CountsV6, type FormationKind, type V6Unit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  COLORS,
  KitButton,
  kitModal,
  kitText,
  kitToast,
  Patch,
  prepareKit,
  WORLD,
  type ToastKind,
} from '../ui/kit/index.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import { play } from '../ui/sound.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import { ICON, iconKey, loadTsAssets, registerTsAnimations } from '../ui/tsAssets.ts';
import {
  benchFighter,
  bringFromReserve,
  fighterAt,
  FIELD_V6,
  moveFighter,
  refusalText,
  reserveList,
  reserveOf,
  sameDraftV6,
  type DraftV6,
  type DropResult,
} from './draftV6.ts';

export const FV6_HEADER = 54;
export const FV6_BAR = 54;
export const FV6_STRIP = 74;
export const FV6_NOTE = 30;
export const FV6_FOOTER = 66;

const GOLD = 0xf2c14e;
const DRAG_PX = 8;
const HIT_R = 24;
const TOKEN_R = 15;
const SLOT = 44;
/** Room around the field so a fighter on the edge is not cut. */
const PAD = 16;

export type TerrainV6 = 'plain' | 'forest' | 'mountain' | 'river';
const TERRAIN_NAME: Record<TerrainV6, string> = {
  plain: 'سهل',
  forest: 'غابة',
  mountain: 'جبل',
  river: 'نهر',
};
const TERRAIN_GROUND: Record<TerrainV6, number> = {
  plain: 0x8fb54a,
  forest: 0x4f8a3e,
  mountain: 0x9a9384,
  river: 0xc9bd8c,
};
/** The terrain chip's two arrows (docs/characters/terrain.md): who gets stronger (up) and weaker (down). */
const TERRAIN_ARROWS: Record<TerrainV6, readonly { unit: V6Unit; up: boolean }[]> = {
  plain: [
    { unit: 'cavalry', up: true },
    { unit: 'hakim', up: true },
  ],
  forest: [
    { unit: 'swordsman', up: true },
    { unit: 'archer', up: false },
  ],
  mountain: [
    { unit: 'archer', up: true },
    { unit: 'swordsman', up: false },
  ],
  river: [
    { unit: 'halberdier', up: true },
    { unit: 'cavalry', up: false },
  ],
};

const UNIT_FILL: Record<V6Unit, number> = {
  shieldbearer: 0x5b7fa6,
  swordsman: 0xb5523f,
  halberdier: 0x6f8f4a,
  cavalry: 0x8a5a9c,
  archer: 0x3f8f8a,
  sapper: 0xd08a2e,
  hakim: 0xe8e0c8,
};

export interface FormationSceneV6Opts {
  readonly title: string;
  readonly kind: FormationKind;
  readonly terrain: () => TerrainV6;
  readonly tint: number;
  readonly color?: number | null;
  /** The roster that exists: the garrison or the army. Null until the server answered. */
  readonly roster: () => CountsV6 | null;
  readonly levels: () => Partial<Record<V6Unit, number>>;
  readonly templateLabel: () => string;
  readonly draft: () => DraftV6;
  readonly saved: () => DraftV6;
  readonly busy: () => boolean;
  /** One line under the board (preview result). */
  readonly note: () => string;
  readonly onChange: (d: DraftV6) => void;
  readonly onSave: () => void;
  readonly onSaveAndClose: () => void;
  readonly onAuto: () => void;
  readonly onTemplates: () => void;
  readonly onPreview: () => void;
  readonly onClose: () => void;
}

type Press =
  | { from: 'field'; index: number; unit: V6Unit; x: number; y: number; id: number }
  | { from: 'reserve'; unit: V6Unit; x: number; y: number; id: number };

/** Draws one fighter (placeholder art): disc in the type's colour, a weapon glyph, the level badge. */
export function drawFighterToken(
  scene: Phaser.Scene,
  unit: V6Unit,
  level: number,
  o: { r?: number; dim?: boolean; ring?: number | null; badge?: boolean } = {},
): Phaser.GameObjects.Container {
  const r = o.r ?? TOKEN_R;
  const g = scene.add.graphics();
  g.fillStyle(0x1b1410, 0.28).fillEllipse(0, r * 0.75, r * 2, r * 0.8);
  g.fillStyle(UNIT_FILL[unit], 1).lineStyle(2, WORLD.ink, 1);
  g.fillCircle(0, 0, r).strokeCircle(0, 0, r);
  if (o.ring != null) g.lineStyle(3, o.ring, 1).strokeCircle(0, 0, r + 3);
  const ink = unit === 'hakim' ? 0x3f8f5a : 0xfff3d6;
  g.lineStyle(2.2, ink, 1).fillStyle(ink, 1);
  const k = r / 15;
  switch (unit) {
    case 'shieldbearer':
      g.fillRoundedRect(-5 * k, -6 * k, 10 * k, 12 * k, 3 * k);
      break;
    case 'swordsman':
      g.lineBetween(-5 * k, 6 * k, 3 * k, -6 * k);
      g.fillTriangle(0, -7 * k, 7 * k, -4 * k, 2 * k, 1 * k);
      break;
    case 'halberdier':
      g.lineBetween(0, 7 * k, 0, -6 * k);
      g.fillTriangle(-3 * k, -3 * k, 3 * k, -3 * k, 0, -9 * k);
      break;
    case 'cavalry':
      g.fillTriangle(-6 * k, 5 * k, 7 * k, 5 * k, 5 * k, -6 * k);
      break;
    case 'archer':
      g.beginPath();
      g.arc(2 * k, 0, 7 * k, -1.2, 1.2, false);
      g.strokePath();
      g.lineBetween(-5 * k, 0, 8 * k, 0);
      break;
    case 'sapper':
      g.fillTriangle(0, -8 * k, -5 * k, 3 * k, 5 * k, 3 * k);
      g.fillCircle(0, 3 * k, 5 * k);
      break;
    case 'hakim':
      g.fillRect(-2 * k, -7 * k, 4 * k, 14 * k);
      g.fillRect(-7 * k, -2 * k, 14 * k, 4 * k);
      break;
  }
  if (o.badge === false) return scene.add.container(0, 0, [g]);
  const badge = scene.add.graphics();
  badge.fillStyle(GOLD, 1).lineStyle(1.5, WORLD.ink, 1);
  badge.fillCircle(r * 0.8, r * 0.8, r * 0.46).strokeCircle(r * 0.8, r * 0.8, r * 0.46);
  const lv = kitText(scene, r * 0.8, r * 0.8, arDigits(level), {
    size: Math.round(r * 0.7),
    bold: true,
    align: 'center',
  });
  const c = scene.add.container(0, 0, [g, badge, lv]);
  if (o.dim) c.setAlpha(0.62);
  return c;
}

export class FormationSceneV6 extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private s = 3; // px per field unit
  private bx = 0;
  private by = 0;
  private draft: DraftV6 = { fighters: [] };
  private ui: Phaser.GameObjects.GameObject[] = [];
  private staticNodes: Phaser.GameObjects.GameObject[] = [];
  private layer: Phaser.GameObjects.Container | undefined;
  private ghost: Phaser.GameObjects.Container | undefined;
  private overlay: Phaser.GameObjects.Graphics | undefined;
  private saveBtn: KitButton | undefined;
  private press: Press | null = null;
  private dragging = false;
  private selected: number | null = null;
  private modalOpen = false;
  private waiting = true;
  private stripRect = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private slotCentres: { x: number; y: number }[] = [];
  /** Test hook: what the last release did. */
  lastDrop: DropResult | null = null;

  constructor(
    private readonly opts: FormationSceneV6Opts,
    private readonly dpr: number,
  ) {
    super('formation-v6');
  }

  preload() {
    loadTsAssets(this, { groups: ['ui'], factions: ['blue'] });
  }

  isRenderBusy(): boolean {
    return !!this.sys?.isActive() && (this.tweens.getTweens().length > 0 || this.load.isLoading());
  }

  create() {
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x2b2118);
    drawOnTimers(this);
    prepareKit(this);
    registerTsAnimations(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.input.on('pointerupoutside', this.onUp, this);
    this.input.on('pointercancel', this.onCancel, this);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', this.onDown, this);
      this.input.off('pointermove', this.onMove, this);
      this.input.off('pointerup', this.onUp, this);
      this.input.off('pointerupoutside', this.onUp, this);
      this.input.off('pointercancel', this.onCancel, this);
      this.clearNodes();
    });
    this.waiting = !this.opts.roster();
    if (this.waiting) {
      markDirty(this.game);
      return;
    }
    this.build();
  }

  // ------------------------------------------------------------------ host API

  toast(text: string, kind: ToastKind = 'info') {
    if (!this.sys.isActive()) return;
    kitToast(this, text, kind, 2000, FV6_HEADER + 40);
    markDirty(this.game);
  }

  refresh() {
    if (!this.sys.isActive()) return;
    markDirty(this.game);
    if (this.waiting) {
      if (!this.opts.roster()) return;
      this.waiting = false;
      this.build();
      return;
    }
    this.draft = this.opts.draft();
    if (this.selected !== null && !this.draft.fighters[this.selected]) this.selected = null;
    this.render();
  }

  relayout() {
    if (!this.sys.isActive()) return;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    if (this.waiting || !this.opts.roster()) return;
    this.clearNodes();
    this.build();
    markDirty(this.game);
  }

  requestClose() {
    if (!this.sys.isActive() || this.modalOpen) return;
    if (!this.draft || sameDraftV6(this.draft, this.opts.saved())) {
      this.opts.onClose();
      return;
    }
    this.modalOpen = true;
    markDirty(this.game);
    kitModal(this, {
      title: 'فيه تعديل مش محفوظ',
      body: 'لو خرجت دلوقتي التشكيلة هترجع زي ما كانت.',
      buttons: [
        {
          label: 'احفظ',
          onTap: () => {
            this.modalOpen = false;
            this.opts.onSaveAndClose();
          },
        },
        {
          label: 'اخرج بدون حفظ',
          color: 'red',
          onTap: () => {
            this.modalOpen = false;
            this.opts.onClose();
          },
        },
      ],
    });
  }

  // ------------------------------------------------------------------ layout and static art

  private clearNodes() {
    for (const o of this.staticNodes) o.destroy();
    for (const o of this.ui) o.destroy();
    this.staticNodes = [];
    this.ui = [];
    this.layer?.destroy();
    this.ghost?.destroy();
    this.overlay?.destroy();
    this.layer = this.ghost = this.overlay = undefined;
    this.saveBtn = undefined;
  }

  private build() {
    this.draft = this.opts.draft();
    this.selected = null;
    const top = FV6_HEADER + FV6_BAR + 4;
    const bottom = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP - 4;
    const availH = Math.max(160, bottom - top);
    this.s = Math.min((this.w - 16 - 2 * PAD) / FIELD_V6.w, (availH - 2 * PAD) / FIELD_V6.zoneBottom);
    const bw = FIELD_V6.w * this.s;
    const bh = FIELD_V6.zoneBottom * this.s;
    this.bx = (this.w - bw) / 2;
    this.by = top + Math.max(PAD, (availH - bh) / 2);
    const before = this.children.list.length;
    this.paintBoard();
    this.paintChrome();
    this.overlay = this.add.graphics().setDepth(3000);
    this.staticNodes.push(...this.children.list.slice(before));
    this.render();
  }

  private fx = (x: number) => this.bx + x * this.s;
  private fy = (y: number) => this.by + y * this.s;

  private paintBoard() {
    const t = this.opts.terrain();
    const s = this.s;
    const g = this.add.graphics().setDepth(-5);
    const W = FIELD_V6.w;
    const H = FIELD_V6.zoneBottom;
    // Outside the deploy zone is dimmed; inside is lit. The zone edge is the line perpendicular to the diagonal.
    g.fillStyle(0x1b1410, 1).fillRect(
      this.bx - PAD - 3,
      this.by - PAD - 3,
      W * s + 2 * PAD + 6,
      H * s + 2 * PAD + 6,
    );
    g.fillStyle(TERRAIN_GROUND[t], 0.45).fillRect(
      this.bx - PAD,
      this.by - PAD,
      W * s + 2 * PAD,
      H * s + 2 * PAD,
    );
    const zone = this.zonePolygon();
    g.fillStyle(TERRAIN_GROUND[t], 1).fillPoints(zone, true);
    g.fillStyle(0xfff3c2, 0.14).fillPoints(zone, true);
    this.paintTerrainMarks(g, t);
    g.lineStyle(3, GOLD, 0.95);
    for (let i = 0; i < zone.length; i++) {
      const a = zone[i];
      const b = zone[(i + 1) % zone.length];
      if (i === 2 && a && b) this.dash(g, a.x, a.y, b.x, b.y);
    }
    // The red corner flag (the defender's corner; the attacker's frame is the same numbers turned round).
    g.fillStyle(0xb5523f, 1).lineStyle(2, WORLD.ink, 1);
    g.fillTriangle(this.fx(2), this.fy(2), this.fx(14), this.fy(5), this.fx(2), this.fy(9));
    g.lineBetween(this.fx(2), this.fy(2), this.fx(2), this.fy(16));
  }

  /** The legal deploy zone in screen px: a trapezoid cut by the line `depth <= zoneDepth`. */
  private zonePolygon(): Phaser.Math.Vector2[] {
    const dx = 100 / Math.hypot(100, 200);
    const dy = 200 / Math.hypot(100, 200);
    const zd = 95;
    const yAt = (x: number) => Math.min(FIELD_V6.zoneBottom, (zd - x * dx) / dy);
    const p = PAD / this.s;
    return [
      new Phaser.Math.Vector2(this.fx(-p), this.fy(-p)),
      new Phaser.Math.Vector2(this.fx(100 + p), this.fy(-p)),
      new Phaser.Math.Vector2(this.fx(100 + p), this.fy(yAt(100 + p))),
      new Phaser.Math.Vector2(this.fx(-p), this.fy(yAt(-p))),
    ];
  }

  private dash(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    for (let d = 0; d < len; d += 10) {
      const e = Math.min(len, d + 6);
      g.lineBetween(
        x1 + ((x2 - x1) * d) / len,
        y1 + ((y2 - y1) * d) / len,
        x1 + ((x2 - x1) * e) / len,
        y1 + ((y2 - y1) * e) / len,
      );
    }
  }

  /** A few drawn marks on the edges so the terrain is read at a glance (never in the middle: fighters need it). */
  private paintTerrainMarks(g: Phaser.GameObjects.Graphics, t: TerrainV6) {
    const edge: [number, number][] = [
      [93, 6],
      [96, 24],
      [91, 40],
      [4, 100],
      [8, 80],
    ];
    for (const [x, y] of edge) {
      const px = this.fx(x);
      const py = this.fy(y);
      if (t === 'forest') {
        g.fillStyle(0x2f6b34, 1).lineStyle(1.5, WORLD.ink, 1);
        g.fillTriangle(px, py - 15, px - 10, py + 6, px + 10, py + 6).strokeTriangle(
          px,
          py - 15,
          px - 10,
          py + 6,
          px + 10,
          py + 6,
        );
        g.fillStyle(0x7a4a2a, 1).fillRect(px - 2, py + 6, 4, 5);
      } else if (t === 'mountain') {
        g.fillStyle(0x7d7667, 1).lineStyle(1.5, WORLD.ink, 1);
        g.fillTriangle(px - 12, py + 8, px - 1, py - 13, px + 11, py + 8).strokeTriangle(
          px - 12,
          py + 8,
          px - 1,
          py - 13,
          px + 11,
          py + 8,
        );
      } else if (t === 'river') {
        g.lineStyle(3, 0x3b7fb0, 0.9);
        g.beginPath();
        g.moveTo(px - 12, py);
        for (let i = 1; i <= 4; i++) g.lineTo(px - 12 + i * 6, py + (i % 2 ? -3 : 0));
        g.strokePath();
      } else {
        g.fillStyle(0x6f9a38, 1)
          .fillCircle(px, py, 5)
          .fillCircle(px + 6, py + 2, 4);
      }
    }
  }

  private paintChrome() {
    this.add.existing(new Patch(this, 'table', -6, FV6_HEADER - 94, this.w + 12, 94, 0.5)).setDepth(5000);
    toolSeal(this, this.w - 30, FV6_HEADER / 2, undefined, iconKey(ICON.close), undefined, () =>
      this.requestClose(),
    ).setDepth(5001);
    const titleMax = this.w - 84 - 12;
    const title = kitText(this, this.w - 62, FV6_HEADER / 2, this.opts.title, {
      size: 17,
      bold: true,
      color: COLORS.cream,
      stroke: '#2b2118',
    }).setDepth(5001);
    if (title.width > titleMax) title.setScale(Math.max(0.7, titleMax / title.width));
    const tableTop = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    this.add
      .existing(new Patch(this, 'table', -6, tableTop, this.w + 12, this.h - tableTop + 10, 0.5))
      .setDepth(4000);
  }

  // ------------------------------------------------------------------ drawing

  private render() {
    for (const o of this.ui) o.destroy();
    this.ui = [];
    this.renderLayer();
    this.drawBar();
    this.drawStrip();
    this.drawNote();
    this.drawFooter();
    markDirty(this.game);
  }

  private renderLayer() {
    this.layer?.destroy();
    this.layer = this.add.container(0, 0).setDepth(10);
    const lv = this.opts.levels();
    this.draft.fighters.forEach((f, i) => {
      const tok = drawFighterToken(this, f.unit, lv[f.unit] ?? 1, {
        ring: i === this.selected ? GOLD : null,
      });
      tok.setPosition(this.fx(f.x), this.fy(f.y));
      this.layer?.add(tok);
    });
  }

  /** Terrain chip (small field picture + the two characters with arrows), template chip and the counter. */
  private drawBar() {
    const cy = FV6_HEADER + FV6_BAR / 2;
    const t = this.opts.terrain();
    const edited = !sameDraftV6(this.draft, this.opts.saved());
    const base = this.opts.templateLabel();
    const label = base ? `${base}${edited ? ' (متعدل)' : ''}` : 'قوالب';
    const tw = this.w - 12 - 8 - 150 - 12;
    this.ui.push(...this.chip(this.w - 12 - tw, cy, tw, `${label}  ▾`, false, () => this.opts.onTemplates()));
    // Terrain chip (left): name + two arrows with the type glyph.
    const c = this.add.container(12, cy).setDepth(4100);
    const g = this.add.graphics();
    g.fillStyle(WORLD.paper, 1).lineStyle(2, WORLD.ink, 1);
    g.fillRoundedRect(0, -22, 150, 44, 12).strokeRoundedRect(0, -22, 150, 44, 12);
    g.fillStyle(TERRAIN_GROUND[t], 1)
      .fillRoundedRect(119, -17, 26, 34, 8)
      .strokeRoundedRect(119, -17, 26, 34, 8);
    c.add(g);
    c.add(kitText(this, 112, 0, TERRAIN_NAME[t], { size: 14, bold: true }));
    TERRAIN_ARROWS[t].forEach((a, i) => {
      const ax = 24 + i * 28;
      const tok = drawFighterToken(this, a.unit, 1, { r: 9, badge: false });
      tok.setPosition(ax, 2);
      const ar = this.add.graphics();
      ar.fillStyle(a.up ? 0x4d8f3c : 0xb8453b, 1).lineStyle(1, WORLD.ink, 1);
      if (a.up) ar.fillTriangle(ax - 5, -9, ax + 5, -9, ax, -18);
      else ar.fillTriangle(ax - 5, 13, ax + 5, 13, ax, 22);
      c.add([tok, ar]);
    });
    this.ui.push(c);
    this.drawCounter();
  }

  /** "7 / 12" on the strip's label row (not on the board: a fighter may stand anywhere on it). */
  private drawCounter() {
    const n = this.draft.fighters.length;
    const y0 = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    const t = kitText(this, 52, y0 + 12, `${arDigits(n)} / ${arDigits(FORMATION_V6.maxFighters)} في الساحة`, {
      size: 13,
      bold: true,
      align: 'center',
      color: COLORS.gold,
      stroke: '#2b2118',
    }).setDepth(4100);
    this.ui.push(t);
  }

  private chip(
    x: number,
    cy: number,
    w: number,
    text: string,
    on: boolean,
    onTap: () => void,
  ): Phaser.GameObjects.GameObject[] {
    const c = this.add.container(x, cy);
    const g = this.add.graphics();
    g.fillStyle(on ? GOLD : WORLD.paper, 1).lineStyle(2, WORLD.ink, 1);
    g.fillRoundedRect(0, -22, w, 44, 12).strokeRoundedRect(0, -22, w, 44, 12);
    const tx = kitText(this, w / 2, 0, text, { size: 14, bold: true, align: 'center' });
    if (tx.width > w - 12) tx.setScale((w - 12) / tx.width);
    c.add([g, tx]).setDepth(4100);
    const zone = this.add
      .zone(x + w / 2, cy, w, 44)
      .setInteractive({ useHandCursor: true })
      .setDepth(4101);
    zone.on('pointerdown', () => c.setScale(0.97));
    zone.on('pointerout', () => c.setScale(1));
    zone.on('pointerup', () => {
      c.setScale(1);
      if (this.dragging || this.modalOpen) return;
      play('tap');
      onTap();
    });
    return [c, zone];
  }

  /** The reserve strip: up to 6 slots, marked as not fighting. */
  private drawStrip() {
    const roster = this.opts.roster() ?? {};
    const reserve = reserveOf(this.draft, roster);
    const list = reserveList(reserve);
    const y0 = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    const slots = FORMATION_V6.reserveMax;
    const gap = 8;
    const inner = this.w - 16;
    const sw = Math.min(SLOT + 6, (inner - gap * (slots - 1)) / slots);
    const rowW = sw * slots + gap * (slots - 1);
    const x0 = (this.w - rowW) / 2;
    const cy = y0 + 46;
    this.stripRect.setTo(0, y0, this.w, FV6_STRIP);
    const label = kitText(
      this,
      this.w - 12,
      y0 + 12,
      this.opts.kind === 'attack'
        ? `زيادة عن ${arDigits(FORMATION_V6.maxFighters)}: مش داخلة المعركة`
        : 'الاحتياط (مش بيحارب)',
      { size: 13, bold: true, color: COLORS.cream, stroke: '#2b2118' },
    ).setDepth(4100);
    this.ui.push(label);
    const g = this.add.graphics().setDepth(4050);
    this.slotCentres = [];
    for (let i = 0; i < slots; i++) {
      const x = x0 + i * (sw + gap);
      this.slotCentres.push({ x: x + sw / 2, y: cy });
      g.fillStyle(0x1b1410, 0.35).lineStyle(2, 0xf4ead2, 0.55);
      g.fillRoundedRect(x, cy - 22, sw, 44, 10).strokeRoundedRect(x, cy - 22, sw, 44, 10);
    }
    this.ui.push(g);
    const lv = this.opts.levels();
    list.slice(0, slots).forEach((u, i) => {
      const tok = drawFighterToken(this, u, lv[u] ?? 1, { r: 14, dim: true });
      const c = this.slotCentres[i];
      if (c) tok.setPosition(c.x, c.y).setDepth(4060);
      this.ui.push(tok);
    });
    if (list.length > slots) {
      const more = kitText(this, x0 - 2, cy, `+${arDigits(list.length - slots)}`, {
        size: 13,
        bold: true,
        color: COLORS.cream,
      }).setDepth(4100);
      this.ui.push(more);
    }
  }

  private drawNote() {
    const text = this.opts.note() || this.selectedLine();
    if (!text) return;
    const y = this.h - FV6_FOOTER - FV6_NOTE / 2;
    const tx = kitText(this, this.w / 2, y, text, {
      size: 14,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#2b2118',
    }).setDepth(4100);
    if (tx.width > this.w - 20) tx.setScale((this.w - 20) / tx.width);
    this.ui.push(tx);
  }

  private selectedLine(): string {
    const f = this.selected !== null ? this.draft.fighters[this.selected] : undefined;
    if (!f) return 'اسحب الجندي عشان تحركه';
    return `${V6_UNIT_NAMES[f.unit].nameAr} · مستوى ${arDigits(this.opts.levels()[f.unit] ?? 1)}`;
  }

  private drawFooter() {
    const y = this.h - FV6_FOOTER;
    const gap = 6;
    const bw = (this.w - 16 - gap * 2) / 3;
    const k = 0.62;
    const mk = (i: number, label: string, color: 'blue' | 'grey', onTap: () => void) =>
      new KitButton(this, {
        x: this.w - 8 - bw / 2 - i * (bw + gap),
        y: y + FV6_FOOTER / 2 - 2,
        w: bw / k,
        h: 86,
        label,
        color,
        onTap,
      })
        .setScale(k)
        .setDepth(4100);
    this.saveBtn = mk(0, 'احفظ', 'blue', () => this.opts.onSave());
    const auto = mk(1, 'تلقائي', 'grey', () => this.opts.onAuto());
    const prev = mk(2, 'جرّب', 'grey', () => this.opts.onPreview());
    this.ui.push(this.saveBtn, auto, prev);
    this.refreshSave();
  }

  refreshSave() {
    if (!this.saveBtn?.active) return;
    const dirty = !sameDraftV6(this.draft, this.opts.saved());
    const busy = this.opts.busy();
    this.saveBtn.setLabel(busy ? 'بنحفظ…' : dirty ? 'احفظ' : 'محفوظة ✓').setEnabled(dirty && !busy);
  }

  // ------------------------------------------------------------------ touch

  private world(p: Phaser.Input.Pointer) {
    return { x: p.x / this.dpr, y: p.y / this.dpr };
  }

  private toField(px: number, py: number) {
    return { x: (px - this.bx) / this.s, y: (py - this.by) / this.s };
  }

  private slotAt(px: number, py: number): number {
    let best = -1;
    let bd = SLOT / 2 + 4;
    this.slotCentres.forEach((c, i) => {
      const d = Math.hypot(c.x - px, c.y - py);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private onDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    markDirty(this.game);
    if (this.modalOpen || over.length || this.press || this.waiting) return;
    const { x, y } = this.world(p);
    // Reserve slot first (it sits below the board).
    const slot = this.slotAt(x, y);
    if (slot >= 0) {
      const list = reserveList(reserveOf(this.draft, this.opts.roster() ?? {}));
      const unit = list[slot];
      if (unit) this.press = { from: 'reserve', unit, x, y, id: p.id };
      return;
    }
    const f = this.toField(x, y);
    const i = fighterAt(this.draft.fighters, f.x, f.y, HIT_R / this.s);
    if (i < 0) {
      if (this.selected !== null) {
        this.selected = null;
        this.render();
      }
      return;
    }
    const hit = this.draft.fighters[i];
    if (hit) this.press = { from: 'field', index: i, unit: hit.unit, x, y, id: p.id };
    this.dragging = false;
  }

  private onMove(p: Phaser.Input.Pointer) {
    const pr = this.press;
    if (!pr || p.id !== pr.id || !p.isDown) return;
    const { x, y } = this.world(p);
    if (!this.dragging) {
      if (Math.hypot(x - pr.x, y - pr.y) < DRAG_PX) return;
      this.dragging = true;
      this.startGhost(pr);
    }
    // The token rides a little above the finger so it stays visible.
    const gx = x;
    const gy = y - 14;
    this.ghost?.setPosition(gx, gy);
    this.paintTarget(gx, gy, pr);
    markDirty(this.game);
  }

  private startGhost(pr: Press) {
    this.ghost?.destroy();
    this.ghost = drawFighterToken(this, pr.unit, this.opts.levels()[pr.unit] ?? 1, { r: 18 }).setDepth(6000);
    this.ghost.setPosition(pr.x, pr.y - 14);
  }

  /** A live preview of what the drop would do: green ring if legal, red if not. */
  private paintTarget(px: number, py: number, pr: Press) {
    const o = this.overlay;
    if (!o) return;
    o.clear();
    const res = this.resolveDrop(px, py, pr);
    if (res === 'strip') {
      o.lineStyle(3, GOLD, 1).strokeRoundedRect(4, this.stripRect.y + 2, this.w - 8, FV6_STRIP - 4, 10);
      return;
    }
    o.lineStyle(3, res.ok ? 0x4d8f3c : 0xb8453b, 1).strokeCircle(px, py, 22);
  }

  /** What dropping at screen point (px, py) would do. */
  private resolveDrop(px: number, py: number, pr: Press): DropResult | 'strip' {
    if (py >= this.stripRect.y && this.stripRect.width > 0) {
      if (pr.from === 'reserve') return { ok: false, reason: 'none', draft: this.draft };
      const r = benchFighter(this.draft, pr.index, this.opts.kind);
      return r.ok ? 'strip' : r;
    }
    const f = this.toField(px, py);
    return pr.from === 'field'
      ? moveFighter(this.draft, pr.index, f.x, f.y)
      : bringFromReserve(this.draft, pr.unit, reserveOf(this.draft, this.opts.roster() ?? {}), f.x, f.y);
  }

  private onUp(p: Phaser.Input.Pointer) {
    const pr = this.press;
    if (!pr || p.id !== pr.id) return;
    this.press = null;
    this.overlay?.clear();
    this.ghost?.destroy();
    this.ghost = undefined;
    const { x, y } = this.world(p);
    if (!this.dragging) {
      this.dragging = false;
      if (pr.from === 'field') {
        this.selected = this.selected === pr.index ? null : pr.index;
        play('tap');
        this.render();
      }
      return;
    }
    this.dragging = false;
    const res = this.resolveDrop(x, y - 14, pr);
    if (res === 'strip') {
      const r = benchFighter(this.draft, (pr as Extract<Press, { from: 'field' }>).index, this.opts.kind);
      this.lastDrop = r;
      if (r.ok) this.commit(r.draft, null);
      return;
    }
    this.lastDrop = res;
    if (res.ok) {
      play('tap');
      this.commit(res.draft, res.swapped ?? null);
    } else {
      this.snapBack(res.reason, pr);
    }
  }

  private onCancel() {
    this.press = null;
    this.dragging = false;
    this.overlay?.clear();
    this.ghost?.destroy();
    this.ghost = undefined;
    markDirty(this.game);
  }

  private commit(d: DraftV6, swapped: V6Unit | null) {
    this.draft = d;
    this.selected = null;
    this.opts.onChange(d);
    this.render();
    if (swapped) this.toast(`${V6_UNIT_NAMES[swapped].nameAr} راح للاحتياط`, 'info');
  }

  /** Refused drop: the fighter stays where it was, the target flashes red, one short reason. */
  private snapBack(reason: Parameters<typeof refusalText>[0], pr: Press) {
    const o = this.overlay;
    if (o && pr.from === 'field') {
      const f = this.draft.fighters[pr.index];
      if (f) {
        o.lineStyle(4, 0xb8453b, 1).strokeCircle(this.fx(f.x), this.fy(f.y), 22);
        this.time.delayedCall(350, () => o.clear());
      }
    }
    this.toast(refusalText(reason), 'bad');
    markDirty(this.game);
  }

  // test/automation hooks (no effect in play)
  fighterScreenPos(i: number) {
    const f = this.draft.fighters[i];
    return f ? { x: this.fx(f.x) * this.dpr, y: this.fy(f.y) * this.dpr } : null;
  }
  reserveScreenPos(i: number) {
    const c = this.slotCentres[i];
    return c ? { x: c.x * this.dpr, y: c.y * this.dpr } : null;
  }
}
